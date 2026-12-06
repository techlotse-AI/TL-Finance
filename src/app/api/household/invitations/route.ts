import { json, routeError } from "@/lib/api/route";
import { requireAuthenticatedSession } from "@/lib/auth/context";
import { prisma } from "@/lib/db/prisma";
import { pendingInvitationsForUser } from "@/lib/households/invitations";

/** Invitations addressed to the signed-in user. */
export async function GET() {
  try {
    const session = await requireAuthenticatedSession();
    const invitations = await pendingInvitationsForUser(prisma, session.userId);
    return json(invitations.map((invitation) => ({
      id: invitation.id,
      role: invitation.role,
      expiresAt: invitation.expiresAt,
      household: invitation.household,
      invitedBy: invitation.invitedBy.displayName ?? invitation.invitedBy.email,
    })));
  } catch (error) { return routeError(error); }
}
