import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

import { optionalSecret, requireSecret } from "@/lib/security/secrets";

/**
 * Reversible encryption for secrets that must be read back (currently only
 * TOTP secrets — passwords and one-time tokens stay one-way hashed). AES-256-
 * GCM with a random 12-byte IV per encryption and a versioned payload
 * (`v1.<iv>.<tag>.<ciphertext>`, base64url parts) so the scheme can rotate.
 *
 * The key derives from the required `TOTP_ENCRYPTION_KEY` env var (>= 32
 * chars, same bar as AUDIT_IP_HASH_SECRET) via sha256, giving an exact
 * 256-bit key regardless of input length. Fail-closed: a missing/short key,
 * a malformed payload, or a failed auth tag all throw — callers treat that
 * as "TOTP unavailable", never as "skip verification".
 */

const PAYLOAD_VERSION = "v1";

function encryptionKey(): Buffer {
  return createHash("sha256").update(requireSecret("TOTP_ENCRYPTION_KEY")).digest();
}

export function secretCipherConfigured(): boolean {
  return optionalSecret("TOTP_ENCRYPTION_KEY") !== null;
}

/**
 * `context` (the owning user id) is bound into the ciphertext as GCM
 * additional authenticated data: a ciphertext copied onto another user's row
 * fails authentication instead of decrypting.
 */
export function encryptSecret(plaintext: string, context?: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  if (context) cipher.setAAD(Buffer.from(context, "utf8"));
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [
    PAYLOAD_VERSION,
    iv.toString("base64url"),
    tag.toString("base64url"),
    ciphertext.toString("base64url"),
  ].join(".");
}

export function decryptSecret(payload: string, context?: string): string {
  const parts = payload.split(".");
  if (parts.length !== 4 || parts[0] !== PAYLOAD_VERSION) {
    throw new Error("Unrecognized encrypted-secret payload.");
  }
  const [, ivPart, tagPart, ciphertextPart] = parts;
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(ivPart, "base64url"));
  if (context) decipher.setAAD(Buffer.from(context, "utf8"));
  decipher.setAuthTag(Buffer.from(tagPart, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertextPart, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}
