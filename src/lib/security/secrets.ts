/**
 * Server-side secret handling. Every secret the app reads goes through
 * `requireSecret`/`optionalSecret`, which enforce the same bar everywhere:
 * at least 32 characters and not one of the published placeholder values from
 * `.env.example` / `.env.development.example`. `validateRuntimeConfiguration`
 * runs the whole set once at server start (see `src/instrumentation.ts`) so a
 * misconfigured deployment refuses to start instead of failing lazily on the
 * first request that needs a secret.
 */

export const MINIMUM_SECRET_LENGTH = 32;

/** Markers of the placeholder values shipped in the example env files. */
const PLACEHOLDER_PATTERN = /replace-with|local-development|change-me|changeme/i;

type Env = Record<string, string | undefined>;

/** Local/test stacks may opt in to the published development placeholders. */
function placeholdersAllowed(env: Env): boolean {
  return env.TL_FINANCE_ALLOW_INSECURE_SECRETS === "true";
}

export function secretProblem(name: string, value: string | undefined, env: Env = process.env): string | null {
  if (!value) return `${name} is required.`;
  if (value.length < MINIMUM_SECRET_LENGTH) {
    return `${name} must be at least ${MINIMUM_SECRET_LENGTH} characters.`;
  }
  if (PLACEHOLDER_PATTERN.test(value) && !placeholdersAllowed(env)) {
    return `${name} is still set to an example placeholder. Generate a random value (for example: openssl rand -base64 48).`;
  }
  return null;
}

/** Returns the secret, or throws with a message that never contains the value. */
export function requireSecret(name: string, env: Env = process.env): string {
  const value = env[name];
  const problem = secretProblem(name, value, env);
  if (problem) throw new Error(problem);
  return value as string;
}

/** Returns the secret when it is set and usable, otherwise null (fail closed). */
export function optionalSecret(name: string, env: Env = process.env): string | null {
  const value = env[name];
  return secretProblem(name, value, env) === null ? (value as string) : null;
}

const REQUIRED_SECRETS = ["AUDIT_IP_HASH_SECRET", "TOTP_ENCRYPTION_KEY"] as const;
const OPTIONAL_SECRETS = [
  "RATE_LIMIT_HASH_SECRET",
  "SCHEDULED_BACKUP_TOKEN",
  "PLATFORM_BACKUP_ENCRYPTION_KEY",
] as const;

/**
 * Validates the production runtime configuration. Returns a list of problems;
 * an empty list means the server may start. Pure so it is unit-tested.
 */
export function validateRuntimeConfiguration(env: Env = process.env): string[] {
  const problems: string[] = [];

  if (!env.DATABASE_URL) problems.push("DATABASE_URL is required.");

  try {
    const url = new URL(env.NEXT_PUBLIC_APP_URL ?? "");
    if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("protocol");
  } catch {
    problems.push("NEXT_PUBLIC_APP_URL must be the public http(s) URL of this deployment.");
  }

  for (const name of REQUIRED_SECRETS) {
    const problem = secretProblem(name, env[name], env);
    if (problem) problems.push(problem);
  }
  for (const name of OPTIONAL_SECRETS) {
    if (!env[name]) continue;
    const problem = secretProblem(name, env[name], env);
    if (problem) problems.push(problem);
  }

  // One secret per purpose: a leak of one must not compromise another.
  const seen = new Map<string, string>();
  for (const name of [...REQUIRED_SECRETS, ...OPTIONAL_SECRETS]) {
    const value = env[name];
    if (!value) continue;
    const previous = seen.get(value);
    if (previous) problems.push(`${name} must not reuse the value of ${previous}.`);
    else seen.set(value, name);
  }

  const s3Configured = Boolean(
    env.S3_BACKUP_REGION && env.S3_BACKUP_BUCKET && env.S3_BACKUP_ACCESS_KEY_ID && env.S3_BACKUP_SECRET_ACCESS_KEY,
  );
  if (s3Configured && !env.PLATFORM_BACKUP_ENCRYPTION_KEY) {
    problems.push("PLATFORM_BACKUP_ENCRYPTION_KEY is required when S3 platform backups are configured.");
  }

  if (!env.INSTANCE_ADMIN_EMAIL?.trim()) {
    problems.push("INSTANCE_ADMIN_EMAIL is required: without it the first account to sign up would become the platform administrator.");
  }

  const proxyHops = env.TRUSTED_PROXY_HOPS;
  if (proxyHops !== undefined && proxyHops !== "" && !/^\d{1,2}$/.test(proxyHops)) {
    problems.push("TRUSTED_PROXY_HOPS must be a whole number (0 when no reverse proxy is in front of the app).");
  }

  return problems;
}
