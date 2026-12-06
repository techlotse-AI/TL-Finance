import { validateRuntimeConfiguration } from "@/lib/security/secrets";

/**
 * In production the runtime configuration is validated before the server
 * accepts traffic: a missing, short, reused or placeholder secret stops the
 * process instead of surfacing later as a request-time failure (or, worse,
 * as a publicly known credential in use).
 */
export function validateAtStartup(): void {
  if (process.env.NODE_ENV !== "production") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;

  const problems = validateRuntimeConfiguration();
  if (problems.length === 0) return;

  console.error("TL Finance refused to start: the runtime configuration is not safe.");
  for (const problem of problems) console.error(`- ${problem}`);
  process.exit(1);
}
