import type { Prisma } from "@prisma/client";

/** Collections in a platform backup, in an order the restore can insert them. */
export const PLATFORM_BACKUP_COLLECTIONS = [
  "users",
  "households",
  "memberships",
  "invitations",
  "entitlements",
  "totpRecoveryCodes",
  "knownDevices",
  "categoryGroups",
  "categories",
  "accounts",
  "accountPockets",
  "incomeSources",
  "incomeAllocations",
  "plannedTransfers",
  "budgetItems",
  "exchangeRates",
  "statementImports",
  "actualTransactions",
  "actualAllocations",
  "allocationRules",
  "transferMatches",
  "holdings",
  "holdingLots",
  "pensionVehicles",
  "scenarioComparisons",
  "financialGoals",
  "wealthPlans",
  "auditEvents",
] as const;

export const PLATFORM_BACKUP_FORMAT = "tl-finance-platform-backup";
export const PLATFORM_BACKUP_VERSION = 2;

/**
 * Full platform snapshot. Version 2 covers every persistent table: the
 * Optimize data (holdings, pensions, scenarios, goals, wealth plans) and the
 * second-factor state (encrypted TOTP secret, activation, recovery-code
 * hashes, known devices) that version 1 silently dropped — a restore used to
 * leave every account password-only.
 *
 * Deliberately excluded: sessions, one-time tokens, TOTP challenges, rate
 * limit buckets and lockout counters. They are short-lived, and a restore
 * must sign everyone out anyway.
 *
 * The snapshot contains password hashes and encrypted TOTP secrets, so it is
 * only ever stored sealed (see `sealPlatformBackup`). Restoring TOTP secrets
 * requires the same TOTP_ENCRYPTION_KEY the backup was taken with.
 */
export async function exportPlatformBackup(client: Prisma.TransactionClient) {
  const users = await client.user.findMany({
    select: {
      id: true,
      email: true,
      passwordHash: true,
      displayName: true,
      instanceAdmin: true,
      emailVerifiedAt: true,
      active: true,
      totpSecretCiphertext: true,
      totpActivatedAt: true,
      totpLastUsedStep: true,
      createdAt: true,
      updatedAt: true,
    },
  });

  return {
    format: PLATFORM_BACKUP_FORMAT,
    version: PLATFORM_BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    excludes: ["sessions", "emailVerificationTokens", "passwordResetTokens", "totpChallenges", "rateLimitBuckets"],
    // BigInt has no JSON form; the replay step travels as a decimal string.
    users: users.map((user) => ({ ...user, totpLastUsedStep: user.totpLastUsedStep?.toString() ?? null })),
    households: await client.household.findMany(),
    memberships: await client.householdMember.findMany(),
    invitations: await client.householdInvitation.findMany(),
    entitlements: await client.tierEntitlement.findMany(),
    totpRecoveryCodes: await client.totpRecoveryCode.findMany(),
    knownDevices: await client.knownDevice.findMany(),
    categoryGroups: await client.categoryGroup.findMany(),
    categories: await client.category.findMany(),
    accounts: await client.account.findMany(),
    accountPockets: await client.accountPocket.findMany(),
    incomeSources: await client.incomeSource.findMany(),
    incomeAllocations: await client.incomeAllocation.findMany(),
    plannedTransfers: await client.plannedAccountTransfer.findMany(),
    budgetItems: await client.budgetItem.findMany(),
    exchangeRates: await client.exchangeRate.findMany(),
    statementImports: await client.statementImport.findMany(),
    actualTransactions: await client.actualTransaction.findMany(),
    actualAllocations: await client.actualTransactionAllocation.findMany(),
    allocationRules: await client.transactionAllocationRule.findMany(),
    transferMatches: await client.transactionTransferMatch.findMany(),
    holdings: await client.holding.findMany(),
    holdingLots: await client.holdingLot.findMany(),
    pensionVehicles: await client.pensionVehicle.findMany(),
    scenarioComparisons: await client.scenarioComparison.findMany(),
    financialGoals: await client.financialGoal.findMany(),
    wealthPlans: await client.wealthPlan.findMany(),
    auditEvents: await client.auditEvent.findMany({ orderBy: { createdAt: "asc" } }),
  };
}
