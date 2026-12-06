import type { Prisma } from "@prisma/client";

/** How long an invitation can be accepted before it lapses. */
export const INVITATION_TTL_DAYS = 14;

export function invitationExpiry(now: Date = new Date()): Date {
  return new Date(now.getTime() + INVITATION_TTL_DAYS * 24 * 60 * 60 * 1000);
}

/**
 * Invitations the given user may act on: addressed to their account email,
 * unexpired, for an active household. An unverified email cannot claim an
 * invitation — otherwise registering someone else's address would be enough
 * to collect the invitations meant for them.
 */
export async function pendingInvitationsForUser(client: Prisma.TransactionClient, userId: string) {
  const user = await client.user.findUnique({
    where: { id: userId },
    select: { email: true, emailVerifiedAt: true },
  });
  if (!user?.emailVerifiedAt) return [];
  return client.householdInvitation.findMany({
    where: { email: user.email, expiresAt: { gt: new Date() }, household: { active: true } },
    select: {
      id: true,
      role: true,
      expiresAt: true,
      createdAt: true,
      household: { select: { id: true, name: true } },
      invitedBy: { select: { displayName: true, email: true } },
    },
    orderBy: { createdAt: "asc" },
  });
}
