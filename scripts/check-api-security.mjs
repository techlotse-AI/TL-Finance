import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * CI guard: every state-changing route handler must enforce a trusted origin.
 *
 * The check is per exported handler, not per file — a route file whose PATCH
 * calls `readJson` does not excuse a DELETE in the same file that calls
 * nothing. Each POST/PUT/PATCH/DELETE body must itself contain one of the
 * accepted guards.
 */
const apiRoot = join(import.meta.dirname, "..", "src", "app", "api");
const handlerPattern = /export async function (GET|HEAD|POST|PUT|PATCH|DELETE)\b/g;
const unsafeMethods = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const trustedOriginPattern = /\b(readJson|assertTrustedOrigin|assertSchedulerAuthorization)\(/;

export function findUnguardedHandlers(source) {
  const handlers = [...source.matchAll(handlerPattern)];
  const unguarded = [];
  handlers.forEach((match, index) => {
    if (!unsafeMethods.has(match[1])) return;
    const end = index + 1 < handlers.length ? handlers[index + 1].index : source.length;
    if (!trustedOriginPattern.test(source.slice(match.index, end))) unguarded.push(match[1]);
  });
  return unguarded;
}

async function inspect(directory, violations) {
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      await inspect(path, violations);
      continue;
    }
    if (entry.name !== "route.ts") continue;
    for (const method of findUnguardedHandlers(await readFile(path, "utf8"))) {
      violations.push(`${path} (${method})`);
    }
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const violations = [];
  await inspect(apiRoot, violations);
  if (violations.length > 0) {
    console.error("Unsafe API methods must enforce a trusted origin through readJson or assertTrustedOrigin:");
    for (const violation of violations) console.error(`- ${violation}`);
    process.exitCode = 1;
  } else {
    console.log("API trusted-origin check passed.");
  }
}
