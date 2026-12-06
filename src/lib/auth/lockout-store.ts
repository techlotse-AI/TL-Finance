import { writeAuditEvent } from "@/lib/audit/write";
import { hashDeviceToken } from "@/lib/auth/devices";
import {
  FAILED_ATTEMPT_DECAY_MINUTES,
  lockoutPolicyFromEnv,
  registerFailedAttempt,
  type LockState,
} from "@/lib/auth/lockout";
import { prisma } from "@/lib/db/prisma";

/**
 * Persists one failed credential attempt. The counter is incremented by the
 * database (`failedLoginCount = failedLoginCount + 1`), never read and written
 * back, so concurrent wrong guesses each count: the row lock taken by the
 * increment serializes them and the lock decision is made on the value the
 * database returns. A parallel burst therefore cannot buy extra guesses.
 */
export async function recordFailedAttempt(input: {
  userId: string;
  now: Date;
  ipAddress: string | null | undefined;
  action: string;
  resourceType: "Session" | "User";
}): Promise<LockState & { newlyLocked: boolean }> {
  const policy = lockoutPolicyFromEnv();
  const decayCutoff = new Date(input.now.getTime() - FAILED_ATTEMPT_DECAY_MINUTES * 60_000);

  return prisma.$transaction(async (transaction) => {
    // Stale failures no longer count, unless a lock is still running.
    await transaction.user.updateMany({
      where: {
        id: input.userId,
        failedLoginCount: { gt: 0 },
        lastFailedLoginAt: { lt: decayCutoff },
        OR: [{ lockedUntil: null }, { lockedUntil: { lte: input.now } }],
      },
      data: { failedLoginCount: 0, lockedUntil: null },
    });
    const updated = await transaction.user.update({
      where: { id: input.userId },
      data: { failedLoginCount: { increment: 1 }, lastFailedLoginAt: input.now },
      select: { failedLoginCount: true },
    });
    const next = registerFailedAttempt(updated.failedLoginCount - 1, input.now, policy);
    if (next.lockedUntil) {
      await transaction.user.update({
        where: { id: input.userId },
        data: { lockedUntil: next.lockedUntil },
      });
    }
    await writeAuditEvent(transaction, {
      userId: input.userId,
      action: input.action,
      resourceType: input.resourceType,
      resourceId: input.resourceType === "User" ? input.userId : undefined,
      metadata: { failedLoginCount: next.failedLoginCount },
      ipAddress: input.ipAddress,
    });
    if (next.newlyLocked) {
      await writeAuditEvent(transaction, {
        userId: input.userId,
        action: "auth.account.locked",
        resourceType: "User",
        resourceId: input.userId,
        metadata: { lockedUntil: next.lockedUntil?.toISOString() ?? null },
        ipAddress: input.ipAddress,
      });
    }
    return next;
  });
}

/**
 * Whether the request comes from a browser that has completed a sign-in to
 * this account before (its device cookie matches a KnownDevice row). A lock
 * triggered by someone else's wrong guesses does not apply to such a device,
 * so an attacker who only knows the email address cannot lock the owner out.
 * The device still faces the IP and per-device rate limits.
 */
export async function isKnownDeviceForUser(userId: string, deviceToken: string | null | undefined): Promise<boolean> {
  if (!deviceToken) return false;
  const device = await prisma.knownDevice.findUnique({
    where: { userId_deviceHash: { userId, deviceHash: hashDeviceToken(deviceToken) } },
    select: { id: true },
  });
  return device !== null;
}
