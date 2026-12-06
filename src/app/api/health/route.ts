export const dynamic = "force-dynamic";

/**
 * Liveness probe for the container healthcheck and reverse proxies. It is
 * unauthenticated, so it reports nothing a scanner could use: in particular
 * not the exact application version.
 */
export function GET() {
  return Response.json({ status: "ok", service: "tl-finance" });
}
