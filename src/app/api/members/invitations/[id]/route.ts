import { ApiError } from "@/lib/api/errors";
import { json, routeError } from "@/lib/api/route";
import { writeAuditEvent } from "@/lib/audit/write";
import { assertRole } from "@/lib/auth/authorize";
import { requireAuthenticatedContext } from "@/lib/auth/context";
import { assertTrustedOrigin } from "@/lib/auth/origin";
import { requestIp } from "@/lib/auth/request";
import { prisma } from "@/lib/db/prisma";

/** Withdraws a pending invitation issued by the active household. */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertTrustedOrigin(request);
    const context = await requireAuthenticatedContext("budget.write");
    assertRole(context.role, "admin");
    const { id } = await params;
    await prisma.$transaction(async (transaction) => {
      const removed = await transaction.householdInvitation.deleteMany({
        where: { id, householdId: context.householdId },
      });
      if (removed.count !== 1) throw new ApiError(404, "not_found", "Invitation was not found.");
      await writeAuditEvent(transaction, {
        householdId: context.householdId, userId: context.userId, action: "member.invite.revoke",
        resourceType: "HouseholdInvitation", resourceId: id, ipAddress: requestIp(request),
      });
    });
    return json({ revoked: true });
  } catch (error) { return routeError(error); }
}
