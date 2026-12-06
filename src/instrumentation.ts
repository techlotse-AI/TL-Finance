/**
 * Runs once when the Next.js server starts. The actual checks live in
 * `instrumentation-node.ts` and are loaded only in the Node.js runtime, so
 * the Edge bundle never references Node-only APIs.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { validateAtStartup } = await import("./instrumentation-node");
    validateAtStartup();
  }
}
