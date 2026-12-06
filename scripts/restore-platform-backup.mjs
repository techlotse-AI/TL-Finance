import { readFile } from "node:fs/promises";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";

import { openPlatformBackup } from "./lib/platform-backup-envelope.mjs";

/**
 * Offline, destructive restore of an encrypted platform backup (format
 * version 2). The file is authenticated and decrypted before anything is
 * read from it, then validated, and only then is the database replaced in a
 * single transaction — a wrong key, a modified file or a malformed snapshot
 * leaves the database untouched.
 */

const [backupPath] = process.argv.slice(2);
if (!backupPath || process.env.TL_FINANCE_RESTORE_CONFIRMATION !== "RESTORE PLATFORM DATABASE") {
  console.error("Usage: set TL_FINANCE_RESTORE_CONFIRMATION='RESTORE PLATFORM DATABASE' and PLATFORM_BACKUP_ENCRYPTION_KEY, then run npm run platform:restore -- <backup.json.enc>");
  process.exit(1);
}
const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is required.");
if (!process.env.PLATFORM_BACKUP_ENCRYPTION_KEY) {
  throw new Error("PLATFORM_BACKUP_ENCRYPTION_KEY is required: it is the key the backup was sealed with.");
}

const backup = openPlatformBackup(await readFile(backupPath, "utf8"), process.env.PLATFORM_BACKUP_ENCRYPTION_KEY);
if (backup?.format !== "tl-finance-platform-backup" || backup?.version !== 2) {
  throw new Error("Unsupported TL Finance platform-backup format (this release restores version 2 backups).");
}

// Insert order respects foreign keys; delete order is the reverse.
const collections = [
  ["users", "user"],
  ["households", "household"],
  ["memberships", "householdMember"],
  ["invitations", "householdInvitation"],
  ["entitlements", "tierEntitlement"],
  ["totpRecoveryCodes", "totpRecoveryCode"],
  ["knownDevices", "knownDevice"],
  ["categoryGroups", "categoryGroup"],
  ["categories", "category"],
  ["accounts", "account"],
  ["accountPockets", "accountPocket"],
  ["incomeSources", "incomeSource"],
  ["incomeAllocations", "incomeAllocation"],
  ["plannedTransfers", "plannedAccountTransfer"],
  ["budgetItems", "budgetItem"],
  ["exchangeRates", "exchangeRate"],
  ["statementImports", "statementImport"],
  ["actualTransactions", "actualTransaction"],
  ["actualAllocations", "actualTransactionAllocation"],
  ["allocationRules", "transactionAllocationRule"],
  ["transferMatches", "transactionTransferMatch"],
  ["holdings", "holding"],
  ["holdingLots", "holdingLot"],
  ["pensionVehicles", "pensionVehicle"],
  ["scenarioComparisons", "scenarioComparison"],
  ["financialGoals", "financialGoal"],
  ["wealthPlans", "wealthPlan"],
  ["auditEvents", "auditEvent"],
];
for (const [key] of collections) {
  if (!Array.isArray(backup[key])) throw new Error(`Backup field ${key} is missing.`);
  for (const row of backup[key]) {
    if (!row || typeof row !== "object" || Array.isArray(row)) throw new Error(`Backup field ${key} contains a malformed row.`);
  }
}
const userIds = new Set();
for (const user of backup.users) {
  if (typeof user.id !== "string" || typeof user.email !== "string" || typeof user.passwordHash !== "string") {
    throw new Error("Backup contains a malformed user row.");
  }
  if (userIds.has(user.id)) throw new Error("Backup contains duplicate users.");
  userIds.add(user.id);
}
if (!backup.users.some((user) => user.instanceAdmin === true && user.active === true)) {
  throw new Error("Backup has no active platform administrator; refusing to restore an unmanageable instance.");
}

const dateFields = new Set([
  "acquiredAt", "asOf", "bookingDate", "committedAt", "confirmedAt", "createdAt", "deletedAt",
  "emailVerifiedAt", "endDate", "expiresAt", "lastSeenAt", "priceAsOf", "staleAfter", "startDate",
  "targetDate", "totpActivatedAt", "updatedAt", "usedAt", "valueDate",
]);
/**
 * JSON has no dates or bigints, and Prisma rejects a literal `null` for
 * nullable JSON columns, so: dates are revived by field name, the TOTP replay
 * step becomes a BigInt again, and null values are omitted (the column then
 * takes its NULL default).
 */
const revive = (rows) => rows.map((row) => Object.fromEntries(
  Object.entries(row)
    .filter(([, value]) => value !== null && value !== undefined)
    .map(([key, value]) => {
      if (dateFields.has(key)) return [key, new Date(value)];
      if (key === "totpLastUsedStep") return [key, BigInt(value)];
      return [key, value];
    }),
));

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
try {
  await prisma.$transaction(async (tx) => {
    await tx.rateLimitBucket.deleteMany();
    await tx.session.deleteMany();
    await tx.totpChallenge.deleteMany();
    await tx.emailVerificationToken.deleteMany();
    await tx.passwordResetToken.deleteMany();
    for (const [, model] of [...collections].reverse()) await tx[model].deleteMany();

    for (const [key, model] of collections) {
      const rows = revive(backup[key]);
      for (let offset = 0; offset < rows.length; offset += 1000) {
        await tx[model].createMany({ data: rows.slice(offset, offset + 1000) });
      }
    }
  }, { timeout: 300_000 });
} finally {
  await prisma.$disconnect();
}

console.log(`Restored TL Finance backup from ${backupPath}. All previous sessions were revoked.`);
