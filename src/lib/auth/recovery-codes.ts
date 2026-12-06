import { createHmac, randomBytes } from "node:crypto";

import { requireSecret } from "@/lib/security/secrets";

/**
 * One-time TOTP recovery codes. Ten codes of the form XXXXX-XXXXX from an
 * unambiguous alphabet (no 0/O/1/I/L), shown to the user exactly once at
 * enrollment and stored only as a keyed HMAC-SHA256. A code carries ~49 bits,
 * so a plain hash would be brute-forceable from a database dump; keying the
 * hash with a server-side secret (derived from TOTP_ENCRYPTION_KEY, which is
 * never in the database) removes that offline attack.
 */

const RECOVERY_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const RECOVERY_CODE_COUNT = 10;
const GROUP_LENGTH = 5;

export function generateRecoveryCode(): string {
  const bytes = randomBytes(GROUP_LENGTH * 2);
  let code = "";
  for (let index = 0; index < GROUP_LENGTH * 2; index++) {
    if (index === GROUP_LENGTH) code += "-";
    code += RECOVERY_ALPHABET[bytes[index] % RECOVERY_ALPHABET.length];
  }
  return code;
}

export function generateRecoveryCodes(count: number = RECOVERY_CODE_COUNT): string[] {
  return Array.from({ length: count }, generateRecoveryCode);
}

/** Normalizes user input (case, spacing, optional dash) before hashing. */
export function normalizeRecoveryCode(raw: string): string {
  return raw.toUpperCase().replace(/[\s-]+/g, "");
}

function recoveryCodeKey(): Buffer {
  return createHmac("sha256", requireSecret("TOTP_ENCRYPTION_KEY")).update("tl-finance/recovery-codes/v1").digest();
}

export function hashRecoveryCode(code: string): string {
  return createHmac("sha256", recoveryCodeKey()).update(normalizeRecoveryCode(code)).digest("hex");
}

/** Loose shape check so obviously-not-a-recovery-code input can short-circuit. */
export function looksLikeRecoveryCode(raw: string): boolean {
  return normalizeRecoveryCode(raw).length === GROUP_LENGTH * 2;
}
