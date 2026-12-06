import { afterEach, describe, expect, it, vi } from "vitest";

import { requestIp, trustedProxyHops } from "@/lib/auth/request";

const withForwardedFor = (value?: string) =>
  new Request("https://finance.example/api", { headers: value ? { "x-forwarded-for": value } : {} });

describe("client address resolution", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("ignores client-supplied entries and reads the hop written by the trusted proxy", () => {
    // The client sent "1.1.1.1"; the reverse proxy appended the real peer.
    expect(requestIp(withForwardedFor("1.1.1.1, 203.0.113.9"))).toBe("203.0.113.9");
    expect(requestIp(withForwardedFor("203.0.113.9"))).toBe("203.0.113.9");
  });

  it("gives the same answer however many forged entries are prepended", () => {
    const forged = Array.from({ length: 50 }, (_, index) => `10.0.0.${index}`).join(", ");
    expect(requestIp(withForwardedFor(`${forged}, 203.0.113.9`))).toBe("203.0.113.9");
  });

  it("supports a longer trusted chain", () => {
    vi.stubEnv("TRUSTED_PROXY_HOPS", "2");
    expect(requestIp(withForwardedFor("6.6.6.6, 198.51.100.4, 172.16.0.2"))).toBe("198.51.100.4");
  });

  it("does not trust the header at all without a proxy", () => {
    vi.stubEnv("TRUSTED_PROXY_HOPS", "0");
    expect(requestIp(withForwardedFor("203.0.113.9"))).toBeNull();
  });

  it("returns null when the header is absent and defaults to one hop", () => {
    expect(requestIp(withForwardedFor())).toBeNull();
    expect(trustedProxyHops({})).toBe(1);
    expect(trustedProxyHops({ TRUSTED_PROXY_HOPS: "nonsense" })).toBe(1);
  });
});
