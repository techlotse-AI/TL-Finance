import { describe, expect, it } from "vitest";

import { openPlatformBackup, sealPlatformBackup } from "../../../scripts/lib/platform-backup-envelope.mjs";

const KEY = "backup-key-0123456789abcdef0123456789abcdef";
const snapshot = { format: "tl-finance-platform-backup", version: 2, users: [{ id: "u1", passwordHash: "$2b$12$hash" }] };

describe("platform backup envelope", () => {
  it("round-trips a snapshot and never stores it in the clear", () => {
    const sealed = sealPlatformBackup(snapshot, KEY);
    expect(sealed).not.toContain("passwordHash");
    expect(sealed).not.toContain("$2b$12$hash");
    expect(openPlatformBackup(sealed, KEY)).toEqual(snapshot);
  });

  it("uses a fresh nonce for every backup", () => {
    expect(sealPlatformBackup(snapshot, KEY)).not.toBe(sealPlatformBackup(snapshot, KEY));
  });

  it("refuses a wrong key", () => {
    const sealed = sealPlatformBackup(snapshot, KEY);
    expect(() => openPlatformBackup(sealed, "another-key-0123456789abcdef0123456789abcdef")).toThrow(/could not be decrypted/);
  });

  it("refuses a backup modified in storage", () => {
    const envelope = JSON.parse(sealPlatformBackup(snapshot, KEY));
    const bytes = Buffer.from(envelope.ciphertext, "base64");
    bytes[bytes.length - 1] ^= 0x01;
    const tampered = JSON.stringify({ ...envelope, ciphertext: bytes.toString("base64") });
    expect(() => openPlatformBackup(tampered, KEY)).toThrow(/could not be decrypted/);
    const downgraded = JSON.stringify({ ...envelope, compression: "none" });
    expect(() => openPlatformBackup(downgraded, KEY)).toThrow(/could not be decrypted/);
  });

  it("refuses plaintext backups and unusable keys", () => {
    expect(() => openPlatformBackup(JSON.stringify(snapshot), KEY)).toThrow(/unencrypted backups are not accepted/);
    expect(() => sealPlatformBackup(snapshot, "short")).toThrow(/at least 32/);
    expect(() => sealPlatformBackup(snapshot, "replace-with-a-separate-random-backup-key-at-least-32-characters")).toThrow(/placeholder/);
  });
});
