import { cookies } from "next/headers";

import { ApiError } from "@/lib/api/errors";
import { readJson, routeError } from "@/lib/api/route";
import { writeAuditEvent } from "@/lib/audit/write";
import { DEVICE_COOKIE_NAME, deviceCookieOptions } from "@/lib/auth/devices";
import { establishSession } from "@/lib/auth/establish-session";
import { isLocked } from "@/lib/auth/lockout";
import { isKnownDeviceForUser, recordFailedAttempt } from "@/lib/auth/lockout-store";
import { enforceRateLimit } from "@/lib/auth/rate-limit";
import { hashRecoveryCode, looksLikeRecoveryCode } from "@/lib/auth/recovery-codes";
import { requestIp } from "@/lib/auth/request";
import { decryptSecret } from "@/lib/auth/secret-cipher";
import { totpChallengeSchema } from "@/lib/auth/schemas";
import { SESSION_COOKIE_NAME, sessionCookieOptions } from "@/lib/auth/session-token";
import { hashOneTimeToken } from "@/lib/auth/tokens";
import { verifyTotp } from "@/lib/auth/totp";
import { prisma } from "@/lib/db/prisma";

/**
 * Second-factor step: exchanges a valid signin-issued challenge plus a TOTP
 * code (or a one-time recovery code) for a session. Failed codes feed the
 * same escalating account lockout as failed passwords, and accepted TOTP
 * steps are persisted so a captured code can never be replayed.
 */
export async function POST(request: Request) {
  try {
    const ipAddress = requestIp(request);
    await enforceRateLimit(`totp:${ipAddress ?? "unknown"}`, 10, 15 * 60 * 1000);
    const input = await readJson(request, totpChallengeSchema);
    const now = new Date();
    const cookieStore = await cookies();
    const deviceToken = cookieStore.get(DEVICE_COOKIE_NAME)?.value ?? null;

    const challenge = await prisma.totpChallenge.findUnique({
      where: { tokenHash: hashOneTimeToken(input.challenge) },
      select: {
        id: true,
        expiresAt: true,
        consumedAt: true,
        user: {
          select: {
            id: true,
            email: true,
            displayName: true,
            active: true,
            failedLoginCount: true,
            lockedUntil: true,
            totpSecretCiphertext: true,
            totpActivatedAt: true,
            totpLastUsedStep: true,
          },
        },
      },
    });

    const expired = new ApiError(401, "totp_challenge_invalid", "The sign-in expired. Enter your password again.");
    if (!challenge || challenge.consumedAt || challenge.expiresAt < now) throw expired;

    const user = challenge.user;
    if (!user.active || !user.totpActivatedAt || !user.totpSecretCiphertext) throw expired;

    // Per-account budget on top of the IP limit: rotating addresses does not
    // buy more guesses against one account's second factor.
    await enforceRateLimit(`totp-account:${user.id}`, 10, 15 * 60 * 1000, user.id);

    if (isLocked(user, now) && !(await isKnownDeviceForUser(user.id, deviceToken))) {
      await writeAuditEvent(prisma, {
        userId: user.id,
        action: "auth.signin.locked",
        resourceType: "Session",
        ipAddress,
      });
      throw expired;
    }

    // Recovery-code path (10-char code) or TOTP path (6 digits).
    let recoveryCodeId: string | null = null;
    let matchedStep: bigint | null = null;
    if (looksLikeRecoveryCode(input.code)) {
      const recovery = await prisma.totpRecoveryCode.findUnique({
        where: { userId_codeHash: { userId: user.id, codeHash: hashRecoveryCode(input.code) } },
        select: { id: true, usedAt: true },
      });
      if (recovery && !recovery.usedAt) recoveryCodeId = recovery.id;
    } else {
      matchedStep = verifyTotp(decryptSecret(user.totpSecretCiphertext, user.id), input.code, {
        now: Math.floor(now.getTime() / 1000),
        notBeforeStep: user.totpLastUsedStep,
      });
    }

    if (recoveryCodeId === null && matchedStep === null) {
      // Wrong second factor: escalate the same lockout as a wrong password.
      await recordFailedAttempt({
        userId: user.id,
        now,
        ipAddress,
        action: "auth.totp.failed",
        resourceType: "User",
      });
      throw new ApiError(401, "totp_code_invalid", "That code is not valid.");
    }

    // Every single-use value is claimed with a conditional write, so two
    // concurrent requests cannot both spend the same challenge, TOTP step or
    // recovery code: the loser matches zero rows and the transaction aborts.
    await prisma.$transaction(async (transaction) => {
      const claimed = await transaction.totpChallenge.updateMany({
        where: { id: challenge.id, consumedAt: null },
        data: { consumedAt: now },
      });
      if (claimed.count !== 1) throw expired;
      if (matchedStep !== null) {
        const stepped = await transaction.user.updateMany({
          where: {
            id: user.id,
            OR: [{ totpLastUsedStep: null }, { totpLastUsedStep: { lt: matchedStep } }],
          },
          data: { totpLastUsedStep: matchedStep },
        });
        if (stepped.count !== 1) throw new ApiError(401, "totp_code_invalid", "That code is not valid.");
      }
      if (recoveryCodeId !== null) {
        const spent = await transaction.totpRecoveryCode.updateMany({
          where: { id: recoveryCodeId, usedAt: null },
          data: { usedAt: now },
        });
        if (spent.count !== 1) throw new ApiError(401, "totp_code_invalid", "That code is not valid.");
        await writeAuditEvent(transaction, {
          userId: user.id,
          action: "auth.totp.recovery_used",
          resourceType: "User",
          resourceId: user.id,
          ipAddress,
        });
      }
    });

    const { sessionToken, device } = await establishSession({
      user,
      ipAddress,
      deviceToken,
      userAgent: request.headers.get("user-agent"),
      totpUsed: true,
    });
    cookieStore.set(SESSION_COOKIE_NAME, sessionToken, sessionCookieOptions);
    cookieStore.set(DEVICE_COOKIE_NAME, device.deviceToken, deviceCookieOptions);
    return Response.json({ user: { id: user.id, email: user.email, displayName: user.displayName } });
  } catch (error) {
    return routeError(error);
  }
}
