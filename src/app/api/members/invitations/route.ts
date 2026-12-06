import { json, routeError } from "@/lib/api/route";
import { assertRole } from "@/lib/auth/authorize";
import { requireAuthenticatedContext } from "@/lib/auth/context";
import { prisma } from "@/lib/db/prisma";

/** Pending invitations issued by the active household. Household admin and owner only. */
export async function GET() {
  try {
    const context = await requireAuthenticatedContext("budget.read");
    assertRole(context.role, "admin");
    return json(await prisma.householdInvitation.findMany({
      where: { householdId: context.householdId, expiresAt: { gt: new Date() } },
      select: { id: true, email: true, role: true, expiresAt: true, createdAt: true },
      orderBy: { createdAt: "asc" },
      take: 200,
    }));
  } catch (error) { return routeError(error); }
}
