import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";

/**
 * Client-side encryption for platform backups. A backup holds every
 * household's finances plus password hashes and encrypted TOTP secrets, so it
 * never leaves the application as plaintext: the JSON is gzipped and sealed
 * with AES-256-GCM under a key derived from PLATFORM_BACKUP_ENCRYPTION_KEY.
 * Storage-side encryption (S3 SSE) remains useful but is no longer the only
 * protection, and the GCM tag means a backup modified in the bucket fails to
 * open instead of being restored.
 *
 * Plain .mjs (no build step) because the offline restore script in the
 * migrator image uses the same code as the application.
 */

export const ENVELOPE_FORMAT = "tl-finance-platform-backup-encrypted";
export const ENVELOPE_VERSION = 1;
const MINIMUM_KEY_LENGTH = 32;
const PLACEHOLDER_PATTERN = /replace-with|local-development|change-me|changeme/i;

function deriveKey(secret) {
  if (typeof secret !== "string" || secret.length < MINIMUM_KEY_LENGTH) {
    throw new Error(`PLATFORM_BACKUP_ENCRYPTION_KEY must be at least ${MINIMUM_KEY_LENGTH} characters.`);
  }
  if (PLACEHOLDER_PATTERN.test(secret) && process.env.TL_FINANCE_ALLOW_INSECURE_SECRETS !== "true") {
    throw new Error("PLATFORM_BACKUP_ENCRYPTION_KEY is still set to an example placeholder.");
  }
  return createHmac("sha256", secret).update("tl-finance/platform-backup/v1").digest();
}

/** Seals a JSON-serializable snapshot. Returns the envelope as a UTF-8 string. */
export function sealPlatformBackup(snapshot, secret) {
  const key = deriveKey(secret);
  const iv = randomBytes(12);
  const header = { format: ENVELOPE_FORMAT, version: ENVELOPE_VERSION, algorithm: "aes-256-gcm", compression: "gzip" };
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  // The header is authenticated too, so it cannot be swapped or downgraded.
  cipher.setAAD(Buffer.from(JSON.stringify(header), "utf8"));
  const ciphertext = Buffer.concat([cipher.update(gzipSync(Buffer.from(JSON.stringify(snapshot), "utf8"))), cipher.final()]);
  return JSON.stringify({
    ...header,
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    ciphertext: ciphertext.toString("base64"),
  });
}

/** Opens an envelope produced by `sealPlatformBackup`. Throws on any tampering or a wrong key. */
export function openPlatformBackup(envelopeText, secret) {
  let envelope;
  try {
    envelope = JSON.parse(envelopeText);
  } catch {
    throw new Error("The backup file is not a TL Finance encrypted backup.");
  }
  if (envelope?.format !== ENVELOPE_FORMAT || envelope?.version !== ENVELOPE_VERSION) {
    throw new Error("The backup file is not a TL Finance encrypted backup (unencrypted backups are not accepted).");
  }
  const key = deriveKey(secret);
  const header = { format: envelope.format, version: envelope.version, algorithm: envelope.algorithm, compression: envelope.compression };
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(String(envelope.iv), "base64"));
    decipher.setAAD(Buffer.from(JSON.stringify(header), "utf8"));
    decipher.setAuthTag(Buffer.from(String(envelope.tag), "base64"));
    const compressed = Buffer.concat([decipher.update(Buffer.from(String(envelope.ciphertext), "base64")), decipher.final()]);
    return JSON.parse(gunzipSync(compressed).toString("utf8"));
  } catch {
    throw new Error("The backup could not be decrypted: wrong PLATFORM_BACKUP_ENCRYPTION_KEY, or the file was modified.");
  }
}
