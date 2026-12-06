/**
 * PDF text extraction (v0.9.5). The only place in the statement-ingestion
 * pipeline that depends on a PDF library — every non-text source format
 * elsewhere (csv.ts, ofx.ts) is dependency-free per AGENTS.md's locked stack,
 * but there is no dependency-free way to read a PDF's content stream, so this
 * is a deliberate, documented exception (see AGENTS.md Stack). `unpdf` wraps
 * PDF.js for serverless/Node runtimes with no native binaries and no required
 * dependencies of its own.
 *
 * Keep this module thin: PDF parsers should extract text here, then do all
 * real parsing logic against that text in a pure, fixture-testable function
 * (see parsers/fnb-current-account.ts), exactly like ofx.ts's tag/value
 * reader operates on already-decoded text rather than raw bytes.
 */

import { extractText, getDocumentProxy } from "unpdf";

const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d]; // "%PDF-"

/** Cheap, synchronous PDF sniff via the standard header magic bytes, for StatementParser.detect() (which cannot await extraction). */
export function looksLikePdf(content: Uint8Array): boolean {
  return PDF_MAGIC.every((byte, index) => content[index] === byte);
}

/** Upper bounds for an uploaded statement PDF; real statements are far below both. */
export const MAX_PDF_PAGES = 200;
export const MAX_PDF_TEXT_LENGTH = 1_000_000;
/** Longest table-row segment a PDF parser will hand to its row pattern. */
export const MAX_PDF_ROW_LENGTH = 1_000;

/** Shortens an unreadable row for a warning message so warnings stay bounded. */
export function quoteRow(segment: string): string {
  return segment.length > 160 ? `${segment.slice(0, 160)}…` : segment;
}

/** Extracts all pages' text, merged into one string in reading order. */
export async function extractPdfText(content: Uint8Array): Promise<string> {
  let pdf;
  try {
    pdf = await getDocumentProxy(content);
  } catch (error) {
    // Some banks (observed: Investec's emailed statements) password-protect
    // their PDFs; surface an actionable message instead of PDF.js's raw
    // "No password given".
    if (error instanceof Error && error.name === "PasswordException") {
      throw new Error("This PDF is password-protected. Remove the password (or download an unprotected copy from your bank) and upload it again.");
    }
    throw error;
  }
  if (pdf.numPages > MAX_PDF_PAGES) {
    throw new Error(`This PDF has ${pdf.numPages} pages; statements are limited to ${MAX_PDF_PAGES} pages.`);
  }
  const { text } = await extractText(pdf, { mergePages: true });
  if (text.length > MAX_PDF_TEXT_LENGTH) {
    throw new Error("This PDF contains more text than a bank statement plausibly holds and was not imported.");
  }
  return text;
}
