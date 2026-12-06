import { createHmac } from "node:crypto";

import { requireSecret } from "@/lib/security/secrets";

export function hashIpAddress(ipAddress: string | null): string | null {
  if (!ipAddress) {
    return null;
  }

  const secret = requireSecret("AUDIT_IP_HASH_SECRET");

  return createHmac("sha256", secret).update(ipAddress).digest("hex");
}
