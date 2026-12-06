import type { Prisma } from "@prisma/client";

/**
 * Revokes every other live session of a user, keeping the one that performed
 * the change. Used whenever the account's credentials change (two-factor
 * turned on or off) so a session opened before the change cannot outlive it.
 */
export function revokeOtherSessions(
  client: Prisma.TransactionClient,
  userId: string,
  keepSessionId: string,
): Promise<{ count: number }> {
  return client.session.updateMany({
    where: { userId, id: { not: keepSessionId }, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

/** Sensitive actions require a session that was established this recently. */
export const RECENT_AUTHENTICATION_SECONDS = 15 * 60;
