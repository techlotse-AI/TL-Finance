import { ApiError } from "@/lib/api/errors";
import { json, readJson, routeError } from "@/lib/api/route";
import { writeAuditEvent } from "@/lib/audit/write";
import { assertRole } from "@/lib/auth/authorize";
import { requireAuthenticatedContext } from "@/lib/auth/context";
import { enforceRateLimit } from "@/lib/auth/rate-limit";
import { requestIp } from "@/lib/auth/request";
import { prisma } from "@/lib/db/prisma";
import { invitationExpiry } from "@/lib/households/invitations";
import { addMemberSchema } from "@/lib/households/schemas";

export async function GET() {
  try {
    const context = await requireAuthenticatedContext("budget.read");
    return json(await prisma.householdMember.findMany({
      where: { householdId: context.householdId },
      select: {
        id: true, role: true, active: true, createdAt: true,
        user: { select: { id: true, email: true, displayName: true } },
      },
      orderBy: { createdAt: "asc" },
    }));
  } catch (error) { return routeError(error); }
}

/**
 * Invites an email address to the household. Nobody is added directly: the
 * invited person must accept from their own account, and until then they have
 * no access and their data is untouched.
 *
 * The response is the same whether or not the address has an account, so the
 * route cannot be used to test which emails are registered. An existing
 * membership row is never modified here — changing a member's role or
 * reactivating a removed member stays an owner-only action on
 * `/api/members/[id]`, and the owner's own row cannot be reached at all.
 */
export async function POST(request: Request) {
  try {
    const context = await requireAuthenticatedContext("budget.write");
    assertRole(context.role, "admin");
    const input = await readJson(request, addMemberSchema);
    // Granting the admin role is role management, which is owner-only.
    if (input.role === "admin") assertRole(context.role, "owner");
    await enforceRateLimit(`member-invite:${context.userId}`, 20, 60 * 60 * 1000, context.userId);

    const invitation = await prisma.$transaction(async (transaction) => {
      const existing = await transaction.householdMember.findFirst({
        where: { householdId: context.householdId, user: { email: input.email } },
        select: { active: true },
      });
      if (existing) {
        throw new ApiError(
          409,
          "already_member",
          existing.active
            ? "This person is already a member of the household."
            : "This person was removed from the household. The owner can reactivate them from the member list.",
        );
      }
      const saved = await transaction.householdInvitation.upsert({
        where: { householdId_email: { householdId: context.householdId, email: input.email } },
        create: {
          householdId: context.householdId,
          email: input.email,
          role: input.role.toUpperCase() as "ADMIN" | "MEMBER",
          invitedById: context.userId,
          expiresAt: invitationExpiry(),
        },
        update: {
          role: input.role.toUpperCase() as "ADMIN" | "MEMBER",
          invitedById: context.userId,
          expiresAt: invitationExpiry(),
        },
        select: { id: true, email: true, role: true, expiresAt: true },
      });
      await writeAuditEvent(transaction, {
        householdId: context.householdId, userId: context.userId, action: "member.invite",
        resourceType: "HouseholdInvitation", resourceId: saved.id, metadata: { role: input.role },
        ipAddress: requestIp(request),
      });
      return saved;
    });
    return json({ invitation }, { status: 201 });
  } catch (error) { return routeError(error); }
}
