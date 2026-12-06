import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    // Test-only secrets so the suite is self-contained; real values come from
    // the environment and are validated at server start.
    env: {
      AUDIT_IP_HASH_SECRET: process.env.AUDIT_IP_HASH_SECRET ?? "vitest-audit-ip-hash-secret-32-characters",
      TOTP_ENCRYPTION_KEY: process.env.TOTP_ENCRYPTION_KEY ?? "vitest-totp-encryption-key-32-characters",
      NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000",
    },
    coverage: {
      reporter: ["text", "json", "html"],
    },
  },
  resolve: {
    alias: {
      "@": new URL("./src", import.meta.url).pathname,
    },
  },
});
