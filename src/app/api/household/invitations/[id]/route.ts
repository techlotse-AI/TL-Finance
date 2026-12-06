import { ApiError } from "@/lib/api/errors";
import { json, readJson, routeError } from "@/lib/api/route";
import { writeAuditEvent } from "@/lib/audit/write";
import { requireAuthenticatedSession } from "@/lib/auth/context";
import { requestIp } from "@/lib/auth/request";
import { prisma } from "@/lib/db/prisma";
import { invitationResponseSchema } from "@/lib/households/schemas";

/**
 * The invited user accepts or declines. Only the account whose verified email
 * matches the invitation can respond; accepting is the single way an
 * invitation becomes a membership.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireAuthenticatedSession();
    const input = await readJson(request, invitationResponseSchema);
    const { id } = await params;
    const notFound = () => new ApiError(404, "not_found", "Invitation was not found or has expired.");

    const result = await prisma.$transaction(async (transaction) => {
      const user = await transaction.user.findUniqueOrThrow({
        where: { id: session.userId },
        select: { email: true, emailVerifiedAt: true },
      });
      if (!user.emailVerifiedAt) {
        throw new ApiError(403, "email_verification_required", "Verify your email address before responding to invitations.");
      }
      const invitation = await transaction.householdInvitation.findFirst({
        where: { id, email: user.email, expiresAt: { gt: new Date() }, household: { active: true } },
        select: { id: true, householdId: true, role: true },
      });
      if (!invitation) throw notFound();
      // Claim the invitation first: a concurrent second response finds nothing.
      const claimed = await transaction.householdInvitation.deleteMany({ where: { id: invitation.id } });
      if (claimed.count !== 1) throw notFound();

      if (input.action === "decline") {
        await writeAuditEvent(transaction, {
          householdId: invitation.householdId, userId: session.userId, action: "member.invite.decline",
          resourceType: "HouseholdInvitation", resourceId: invitation.id, ipAddress: requestIp(request),
        });
        return { accepted: false, householdId: null };
      }

      const existing = await transaction.householdMember.findUnique({
        where: { householdId_userId: { householdId: invitation.householdId, userId: session.userId } },
        select: { id: true, role: true },
      });
      let memberId: string;
      if (!existing) {
        const created = await transaction.householdMember.create({
          data: { householdId: invitation.householdId, userId: session.userId, role: invitation.role },
          select: { id: true },
        });
        memberId = created.id;
      } else {
        // An owner row is never rewritten by an invitation.
        if (existing.role !== "OWNER") {
          await transaction.householdMember.update({
            where: { id: existing.id },
            data: { active: true, role: invitation.role },
          });
        }
        memberId = existing.id;
      }
      await transaction.session.update({
        where: { id: session.sessionId },
        data: { activeHouseholdId: invitation.householdId },
      });
      await writeAuditEvent(transaction, {
        householdId: invitation.householdId, userId: session.userId, action: "member.invite.accept",
        resourceType: "HouseholdMember", resourceId: memberId,
        metadata: { role: invitation.role.toLowerCase() }, ipAddress: requestIp(request),
      });
      return { accepted: true, householdId: invitation.householdId };
    });
    return json(result);
  } catch (error) { return routeError(error); }
}
