import { cookies } from "next/headers";

import { apiErrorResponse, ApiError } from "@/lib/api/errors";
import { writeAuditEvent } from "@/lib/audit/write";
import { parseJsonBody } from "@/lib/api/route";
import { DEVICE_COOKIE_NAME, deviceCookieOptions, hashDeviceToken } from "@/lib/auth/devices";
import { establishSession } from "@/lib/auth/establish-session";
import { isLocked } from "@/lib/auth/lockout";
import { isKnownDeviceForUser, recordFailedAttempt } from "@/lib/auth/lockout-store";
import { assertTrustedOrigin } from "@/lib/auth/origin";
import { verifyPasswordConstantWork } from "@/lib/auth/password";
import { enforceRateLimit } from "@/lib/auth/rate-limit";
import { requestIp } from "@/lib/auth/request";
import { signInSchema } from "@/lib/auth/schemas";
import { SESSION_COOKIE_NAME, sessionCookieOptions } from "@/lib/auth/session-token";
import { createOneTimeToken, hashOneTimeToken, TOTP_CHALLENGE_TTL_SECONDS } from "@/lib/auth/tokens";
import { prisma } from "@/lib/db/prisma";

// One generic error for every credential/lockout failure so that a locked
// account is indistinguishable from a wrong password (no account enumeration).
function invalidCredentials(): ApiError {
  return new ApiError(401, "invalid_credentials", "Email or password is incorrect.");
}

export async function POST(request: Request) {
  try {
    assertTrustedOrigin(request);
    const ipAddress = requestIp(request);
    await enforceRateLimit(`signin:${ipAddress ?? "unknown"}`, 10, 15 * 60 * 1000);
    const input = await parseJsonBody(request, signInSchema);
    const cookieStore = await cookies();
    const deviceToken = cookieStore.get(DEVICE_COOKIE_NAME)?.value ?? null;
    const user = await prisma.user.findUnique({
      where: { email: input.email },
      select: {
        id: true,
        email: true,
        displayName: true,
        passwordHash: true,
        active: true,
        emailVerifiedAt: true,
        failedLoginCount: true,
        lockedUntil: true,
        totpActivatedAt: true,
      },
    });
    const now = new Date();

    // Locked account: never check the real password; audit and return the
    // generic error. The exception is a browser that has signed in to this
    // account before — a lock caused by someone else's guesses must not shut
    // the owner out — and that path has its own per-device budget.
    if (user?.active && isLocked(user, now)) {
      const knownDevice = await isKnownDeviceForUser(user.id, deviceToken);
      if (!knownDevice) {
        await writeAuditEvent(prisma, {
          userId: user.id,
          action: "auth.signin.locked",
          resourceType: "Session",
          ipAddress,
        });
        // Same bcrypt work as a real attempt, so a lock is not visible in timing.
        await verifyPasswordConstantWork(input.password, null);
        throw invalidCredentials();
      }
      await enforceRateLimit(`signin-device:${hashDeviceToken(deviceToken as string)}`, 10, 15 * 60 * 1000, user.id);
    }

    // Unknown and deactivated accounts burn the same bcrypt work as a real one.
    const passwordValid = await verifyPasswordConstantWork(
      input.password,
      user?.active ? user.passwordHash : null,
    );

    if (!user?.active || !passwordValid) {
      // Track failed attempts only for an existing active account so the lockout
      // cannot be used to probe which emails exist.
      if (user?.active) {
        await recordFailedAttempt({
          userId: user.id,
          now,
          ipAddress,
          action: "auth.signin.failed",
          resourceType: "Session",
        });
      }
      throw invalidCredentials();
    }

    if (process.env.EMAIL_VERIFICATION_REQUIRED === "true" && !user.emailVerifiedAt) {
      throw new ApiError(403, "email_verification_required", "Verify your email address before signing in.");
    }

    // Second factor: a correct password is not a session when TOTP is active.
    // Issue a short-lived challenge instead; the /api/auth/totp/challenge
    // route completes the sign-in. Lockout state is intentionally NOT cleared
    // here — only a fully completed sign-in clears it.
    if (user.totpActivatedAt) {
      const challengeToken = createOneTimeToken();
      // One live challenge per account: a new password step retires older ones.
      await prisma.totpChallenge.deleteMany({ where: { userId: user.id } });
      await prisma.totpChallenge.create({
        data: {
          userId: user.id,
          tokenHash: hashOneTimeToken(challengeToken),
          expiresAt: new Date(Date.now() + TOTP_CHALLENGE_TTL_SECONDS * 1000),
        },
      });
      return Response.json({ totpRequired: true, challenge: challengeToken });
    }

    const { sessionToken, device } = await establishSession({
      user,
      ipAddress,
      deviceToken,
      userAgent: request.headers.get("user-agent"),
      totpUsed: false,
    });
    cookieStore.set(SESSION_COOKIE_NAME, sessionToken, sessionCookieOptions);
    cookieStore.set(DEVICE_COOKIE_NAME, device.deviceToken, deviceCookieOptions);
    return Response.json({ user: { id: user.id, email: user.email, displayName: user.displayName } });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
