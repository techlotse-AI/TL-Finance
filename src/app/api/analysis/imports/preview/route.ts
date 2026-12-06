import { ApiError } from "@/lib/api/errors";
import type { Prisma } from "@prisma/client";
import { json, readJson, routeError } from "@/lib/api/route";
import { writeAuditEvent } from "@/lib/audit/write";
import { requireAuthenticatedContext } from "@/lib/auth/context";
import { requestIp } from "@/lib/auth/request";
import { statementPreviewSchema } from "@/lib/analysis/schemas";
import { buildAccountSuggestion } from "@/lib/analysis/account-suggestion";
import { prisma } from "@/lib/db/prisma";
import { UnsupportedStatementError, unsupportedStatementMessage } from "@/lib/statements/errors";
import { previewStatement, StatementTooLargeError } from "@/lib/statements/preview";
import { enforceRateLimit } from "@/lib/auth/rate-limit";

/** JSON envelope around a base64 statement of at most MAX_STATEMENT_BYTES. */
const STATEMENT_UPLOAD_MAX_BYTES = 9 * 1024 * 1024;

export async function POST(request: Request) {
  try {
    const context = await requireAuthenticatedContext("analysis.write");
    await enforceRateLimit(`statement-import:${context.userId}`, 60, 60 * 60 * 1000, context.userId);
    const input = await readJson(request, statementPreviewSchema, { maxBytes: STATEMENT_UPLOAD_MAX_BYTES });
    let preview;
    try {
      preview = await previewStatement({
        filename: input.filename,
        content: Uint8Array.from(Buffer.from(input.contentBase64, "base64")),
        contentType: input.contentType,
      });
    } catch (error) {
      if (error instanceof StatementTooLargeError) {
        throw new ApiError(413, "statement_too_large", error.message);
      }
      if (error instanceof UnsupportedStatementError) {
        throw new ApiError(422, "unsupported_statement", unsupportedStatementMessage(error));
      }
      throw new ApiError(422, "unsupported_statement", "No production-ready parser recognized this statement.");
    }
    const matchingAccounts = preview.accountMatchReference
      ? await prisma.account.findMany({
          where: {
            householdId: context.householdId,
            active: true,
            deletedAt: null,
            maskedReference: preview.accountMatchReference,
          },
          select: {
            id: true,
            name: true,
            maskedReference: true,
            pockets: {
              where: { active: true, deletedAt: null },
              select: { id: true, currency: true },
            },
          },
          take: 2,
        })
      : [];
    const accountSuggestion = buildAccountSuggestion(
      matchingAccounts,
      preview.rows.map((row) => row.currency),
    );
    const statementImport = await prisma.$transaction(async (transaction) => {
      const warnings = JSON.parse(JSON.stringify(preview.warnings)) as Prisma.InputJsonValue;
      const record = await transaction.statementImport.upsert({
        where: { householdId_contentHash: { householdId: context.householdId, contentHash: preview.contentHash } },
        create: {
          householdId: context.householdId, originalFilename: input.filename, contentHash: preview.contentHash,
          parserKey: preview.parserKey, parserVersion: preview.parserVersion, institution: preview.institution,
          status: "PREVIEWED", rowCount: preview.rows.length, warningCount: preview.warnings.length, warnings,
        },
        update: {
          originalFilename: input.filename, parserKey: preview.parserKey, parserVersion: preview.parserVersion,
          institution: preview.institution, status: "PREVIEWED", rowCount: preview.rows.length,
          warningCount: preview.warnings.length, warnings,
        },
      });
      await writeAuditEvent(transaction, {
        householdId: context.householdId, userId: context.userId, action: "statement_import.preview",
        resourceType: "StatementImport", resourceId: record.id, metadata: { rowCount: preview.rows.length },
        ipAddress: requestIp(request),
      });
      return record;
    });
    return json({ statementImport, preview, accountSuggestion });
  } catch (error) { return routeError(error); }
}
