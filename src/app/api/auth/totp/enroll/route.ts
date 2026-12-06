import { ApiError } from "@/lib/api/errors";
import { json, readJson, routeError } from "@/lib/api/route";
import { writeAuditEvent } from "@/lib/audit/write";
import { requireAuthenticatedSession } from "@/lib/auth/context";
import { verifyPassword } from "@/lib/auth/password";
import { enforceRateLimit } from "@/lib/auth/rate-limit";
import { requestIp } from "@/lib/auth/request";
import { totpEnrollSchema } from "@/lib/auth/schemas";
import { encryptSecret, secretCipherConfigured } from "@/lib/auth/secret-cipher";
import { generateTotpSecret, otpauthUri } from "@/lib/auth/totp";
import { prisma } from "@/lib/db/prisma";

/**
 * Starts TOTP enrollment: generates a secret, stores it encrypted with
 * activation pending, and returns the secret + otpauth URI exactly once for
 * the authenticator app. Nothing is enforced until /activate proves the user
 * actually captured the secret. Re-posting replaces a pending secret;
 * an already-active credential must be disabled first.
 *
 * Requires the account password: a hijacked session alone must not be able
 * to bind the account to an attacker's authenticator and lock the owner out.
 */
export async function POST(request: Request) {
  try {
    const session = await requireAuthenticatedSession();
    const input = await readJson(request, totpEnrollSchema);
    await enforceRateLimit(`totp-manage:${session.userId}`, 10, 15 * 60 * 1000, session.userId);

    if (!secretCipherConfigured()) {
      throw new ApiError(
        503,
        "totp_not_configured",
        "Two-factor authentication is not configured on this server (TOTP_ENCRYPTION_KEY).",
      );
    }

    const user = await prisma.user.findUniqueOrThrow({
      where: { id: session.userId },
      select: { id: true, email: true, passwordHash: true, totpActivatedAt: true },
    });
    if (!(await verifyPassword(input.password, user.passwordHash))) {
      await writeAuditEvent(prisma, {
        userId: user.id,
        action: "auth.totp.enroll_failed",
        resourceType: "User",
        resourceId: user.id,
        ipAddress: requestIp(request),
      });
      throw new ApiError(401, "invalid_credentials", "Password is incorrect.");
    }
    if (user.totpActivatedAt) {
      throw new ApiError(409, "totp_already_enabled", "Two-factor authentication is already enabled. Disable it before re-enrolling.");
    }

    const secret = generateTotpSecret();
    await prisma.$transaction(async (transaction) => {
      await transaction.user.update({
        where: { id: user.id },
        data: {
          totpSecretCiphertext: encryptSecret(secret, user.id),
          totpActivatedAt: null,
          totpLastUsedStep: null,
        },
      });
      await writeAuditEvent(transaction, {
        userId: user.id,
        action: "auth.totp.enroll_started",
        resourceType: "User",
        resourceId: user.id,
        ipAddress: requestIp(request),
      });
    });

    return json({ secret, otpauthUri: otpauthUri(secret, user.email) });
  } catch (error) {
    return routeError(error);
  }
}
