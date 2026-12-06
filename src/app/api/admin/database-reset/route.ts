import { ApiError } from "@/lib/api/errors";
import { json, readJson, routeError } from "@/lib/api/route";
import { writeAuditEvent } from "@/lib/audit/write";
import { requireInstanceAdminSession } from "@/lib/auth/context";
import { verifyPassword } from "@/lib/auth/password";
import { enforceRateLimit } from "@/lib/auth/rate-limit";
import { requestIp } from "@/lib/auth/request";
import { prisma } from "@/lib/db/prisma";
import { databaseResetSchema } from "@/lib/platform/schemas";

export async function POST(request: Request) {
  try {
    const session = await requireInstanceAdminSession({ recentAuthentication: true });
    const input = await readJson(request, databaseResetSchema);
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: session.userId },
      select: { passwordHash: true },
    });
    await enforceRateLimit(`admin-reset:${session.userId}`, 5, 15 * 60 * 1000, session.userId);
    if (!(await verifyPassword(input.password, user.passwordHash))) {
      throw new ApiError(401, "invalid_credentials", "Password confirmation failed.");
    }
    await prisma.$transaction(async (transaction) => {
      await transaction.session.updateMany({ data: { activeHouseholdId: null } });
      // Optimize data first: it is Restrict-linked to households and accounts.
      await transaction.wealthPlan.deleteMany();
      await transaction.financialGoal.deleteMany();
      await transaction.scenarioComparison.deleteMany();
      await transaction.pensionVehicle.deleteMany();
      await transaction.holdingLot.deleteMany();
      await transaction.holding.deleteMany();
      await transaction.transactionTransferMatch.deleteMany();
      await transaction.actualTransactionAllocation.deleteMany();
      await transaction.transactionAllocationRule.deleteMany();
      await transaction.actualTransaction.deleteMany();
      await transaction.statementImport.deleteMany();
      await transaction.budgetItem.deleteMany();
      await transaction.plannedAccountTransfer.deleteMany();
      await transaction.incomeAllocation.deleteMany();
      await transaction.incomeSource.deleteMany();
      await transaction.exchangeRate.deleteMany();
      await transaction.accountPocket.deleteMany();
      await transaction.account.deleteMany();
      await transaction.category.deleteMany();
      await transaction.categoryGroup.deleteMany();
      await transaction.tierEntitlement.deleteMany();
      await transaction.householdInvitation.deleteMany();
      await transaction.householdMember.deleteMany();
      await transaction.household.deleteMany();
      await transaction.emailVerificationToken.deleteMany();
      await transaction.passwordResetToken.deleteMany();
      await transaction.totpChallenge.deleteMany();
      await transaction.rateLimitBucket.deleteMany();
      await transaction.session.deleteMany({ where: { id: { not: session.sessionId } } });
      await transaction.user.deleteMany({ where: { id: { not: session.userId } } });
      await writeAuditEvent(transaction, {
        userId: session.userId,
        action: "platform.database.reset",
        resourceType: "Platform",
        metadata: { preservedAdministratorUserId: session.userId },
        ipAddress: requestIp(request),
      });
    }, { timeout: 120_000 });
    return json({ reset: true });
  } catch (error) {
    return routeError(error);
  }
}
