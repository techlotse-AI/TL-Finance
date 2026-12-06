import { UnsupportedStatementError } from "@/lib/statements/errors";
import { ensureParsersRegistered } from "@/lib/statements/parsers";
import { detectStatementParser, detectStatementParserAttempts } from "@/lib/statements/registry";
import { statementContentHash, transactionDedupeHash } from "@/lib/statements/dedupe";
import type { StatementInput } from "@/lib/statements/types";

/** Hard bounds on one uploaded statement, enforced before and after parsing. */
export const MAX_STATEMENT_BYTES = 6 * 1024 * 1024;
export const MAX_STATEMENT_ROWS = 20_000;

export class StatementTooLargeError extends Error {}

export async function previewStatement(input: StatementInput) {
  if (input.content.byteLength > MAX_STATEMENT_BYTES) {
    throw new StatementTooLargeError("Statement files are limited to 6 MB.");
  }
  ensureParsersRegistered();
  const parser = detectStatementParser(input);
  if (!parser) throw new UnsupportedStatementError(detectStatementParserAttempts(input));
  const statement = await parser.parse(input);
  if (statement.rows.length > MAX_STATEMENT_ROWS) {
    throw new StatementTooLargeError(`Statements are limited to ${MAX_STATEMENT_ROWS} rows per file. Split the export into shorter periods.`);
  }
  return {
    contentHash: statementContentHash(input.content),
    parserKey: parser.key,
    parserVersion: parser.version,
    institution: parser.institution,
    accountIdentity: statement.accountIdentity,
    accountMatchReference: statement.accountMatchReference,
    openingBalance: statement.openingBalance,
    closingBalance: statement.closingBalance,
    warnings: statement.warnings,
    rows: statement.rows.map((row) => ({
      ...row,
      dedupeHash: transactionDedupeHash(parser.institution, statement.accountIdentity, row),
    })),
  };
}
