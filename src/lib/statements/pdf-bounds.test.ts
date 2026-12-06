import { describe, expect, it } from "vitest";

import { parseFnbCurrentAccountText } from "@/lib/statements/parsers/fnb-current-account";
import { parseInvestecCcmText } from "@/lib/statements/parsers/investec-ccm";
import { MAX_STATEMENT_BYTES, previewStatement, StatementTooLargeError } from "@/lib/statements/preview";

describe("statement parsing stays bounded on hostile input", () => {
  it("does not backtrack on a huge digit run in an FNB table row", () => {
    const hostile = `Statement Period : 1 January 2026 to 31 January 2026 Accrued Bank Charges 01 Jan ${"1".repeat(400_000)}`;
    const started = performance.now();
    const parsed = parseFnbCurrentAccountText(hostile);
    expect(performance.now() - started).toBeLessThan(2_000);
    expect(parsed.rows).toHaveLength(0);
    expect(parsed.warnings.every((warning) => warning.message.length < 400)).toBe(true);
  });

  it("does not scan quadratically when Opening Balance repeats without a closing row", () => {
    const hostile = "Opening Balance 1.00 Cr ".repeat(40_000);
    const started = performance.now();
    parseFnbCurrentAccountText(hostile);
    expect(performance.now() - started).toBeLessThan(2_000);
  });

  it("does not backtrack on a huge digit run in an Investec table row", () => {
    const hostile = `Posted date Value date Description Debit Credit Balance 01/01/2026 Opening balance 1.00 01/01/2026 01/01/2026 ${"1".repeat(400_000)}`;
    const started = performance.now();
    const parsed = parseInvestecCcmText(hostile);
    expect(performance.now() - started).toBeLessThan(2_000);
    expect(parsed.rows).toHaveLength(0);
  });

  it("rejects an oversized file before any parser sees it", async () => {
    await expect(previewStatement({
      filename: "huge.csv",
      content: new Uint8Array(MAX_STATEMENT_BYTES + 1),
    })).rejects.toBeInstanceOf(StatementTooLargeError);
  });
});
