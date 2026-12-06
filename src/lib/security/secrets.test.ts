import { describe, expect, it } from "vitest";

import { optionalSecret, requireSecret, validateRuntimeConfiguration } from "@/lib/security/secrets";

const strong = (label: string) => `${label}-0123456789abcdef0123456789abcdef`;
const validEnv = () => ({
  DATABASE_URL: "postgresql://user:pass@db:5432/app",
  NEXT_PUBLIC_APP_URL: "https://finance.example.com",
  AUDIT_IP_HASH_SECRET: strong("audit"),
  TOTP_ENCRYPTION_KEY: strong("totp"),
  INSTANCE_ADMIN_EMAIL: "admin@example.com",
});

describe("runtime secret validation", () => {
  it("accepts a complete configuration", () => {
    expect(validateRuntimeConfiguration(validEnv())).toEqual([]);
  });

  it("rejects the placeholder values shipped in .env.example", () => {
    const problems = validateRuntimeConfiguration({
      ...validEnv(),
      AUDIT_IP_HASH_SECRET: "replace-with-a-separate-random-secret-at-least-32-characters",
      SCHEDULED_BACKUP_TOKEN: "replace-with-a-random-scheduler-token-at-least-32-characters",
    });
    expect(problems.some((problem) => problem.startsWith("AUDIT_IP_HASH_SECRET"))).toBe(true);
    expect(problems.some((problem) => problem.startsWith("SCHEDULED_BACKUP_TOKEN"))).toBe(true);
  });

  it("allows development placeholders only with the explicit opt-in", () => {
    const env = { ...validEnv(), AUDIT_IP_HASH_SECRET: "local-development-audit-secret-change-me" };
    expect(validateRuntimeConfiguration(env)).not.toEqual([]);
    expect(validateRuntimeConfiguration({ ...env, TL_FINANCE_ALLOW_INSECURE_SECRETS: "true" })).toEqual([]);
  });

  it("rejects short, missing and reused secrets", () => {
    expect(validateRuntimeConfiguration({ ...validEnv(), TOTP_ENCRYPTION_KEY: "short" })).toHaveLength(1);
    expect(validateRuntimeConfiguration({ ...validEnv(), TOTP_ENCRYPTION_KEY: undefined })).toHaveLength(1);
    const reused = validateRuntimeConfiguration({ ...validEnv(), TOTP_ENCRYPTION_KEY: strong("audit") });
    expect(reused).toEqual(["TOTP_ENCRYPTION_KEY must not reuse the value of AUDIT_IP_HASH_SECRET."]);
  });

  it("requires the backup key when S3 backups are configured, and an administrator email", () => {
    const s3 = { S3_BACKUP_REGION: "eu", S3_BACKUP_BUCKET: "b", S3_BACKUP_ACCESS_KEY_ID: "k", S3_BACKUP_SECRET_ACCESS_KEY: "s" };
    expect(validateRuntimeConfiguration({ ...validEnv(), ...s3 })).toHaveLength(1);
    expect(validateRuntimeConfiguration({ ...validEnv(), ...s3, PLATFORM_BACKUP_ENCRYPTION_KEY: strong("backup") })).toEqual([]);
    expect(validateRuntimeConfiguration({ ...validEnv(), INSTANCE_ADMIN_EMAIL: " " })).toHaveLength(1);
  });

  it("never returns a placeholder from the accessors, and never echoes the value", () => {
    const env = { TOKEN: "replace-with-a-random-scheduler-token-at-least-32-characters" };
    expect(optionalSecret("TOKEN", env)).toBeNull();
    expect(() => requireSecret("TOKEN", env)).toThrow(/placeholder/);
    try {
      requireSecret("TOKEN", env);
    } catch (error) {
      expect(String(error)).not.toContain(env.TOKEN);
    }
  });
});
