import { describe, expect, it } from "vitest";
import { z } from "zod";

import { parseJsonBody, readBodyText } from "@/lib/api/route";

const post = (body: BodyInit, headers: Record<string, string> = {}) =>
  new Request("https://finance.example/api", { method: "POST", body, headers });

describe("size-capped request bodies", () => {
  it("reads a body within the limit", async () => {
    expect(await parseJsonBody(post(JSON.stringify({ name: "ok" })), z.object({ name: z.string() }))).toEqual({ name: "ok" });
  });

  it("rejects a declared Content-Length above the limit without reading", async () => {
    await expect(readBodyText(post("x", { "content-length": "999999" }), 10)).rejects.toMatchObject({ status: 413 });
  });

  it("stops reading a streamed body that exceeds the limit", async () => {
    let pulled = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        controller.enqueue(new Uint8Array(1024));
      },
    });
    const request = new Request("https://finance.example/api", {
      method: "POST", body: stream, duplex: "half",
    } as RequestInit & { duplex: "half" });
    await expect(readBodyText(request, 4096)).rejects.toMatchObject({ status: 413, code: "payload_too_large" });
    expect(pulled).toBeLessThan(50);
  });

  it("reports malformed JSON as a client error", async () => {
    await expect(parseJsonBody(post("{not json"), z.object({}))).rejects.toMatchObject({ status: 400, code: "invalid_json" });
  });
});
