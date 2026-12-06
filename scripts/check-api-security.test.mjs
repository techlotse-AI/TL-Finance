import { describe, expect, it } from "vitest";

import { findUnguardedHandlers } from "./check-api-security.mjs";

describe("API trusted-origin guard", () => {
  it("checks every handler, not the file as a whole", () => {
    const source = `
      export async function PATCH(request) { const input = await readJson(request, schema); }
      export async function DELETE(request) { await prisma.thing.deleteMany(); }
    `;
    expect(findUnguardedHandlers(source)).toEqual(["DELETE"]);
  });

  it("accepts each supported guard and ignores safe methods", () => {
    const source = `
      export async function GET() { return json([]); }
      export async function POST(request) { assertSchedulerAuthorization(request); }
      export async function DELETE(request) { assertTrustedOrigin(request); }
    `;
    expect(findUnguardedHandlers(source)).toEqual([]);
  });

  it("is not satisfied by an import or a comment naming a guard", () => {
    const source = `
      import { readJson } from "@/lib/api/route";
      export async function POST(request) { /* readJson is not called here */ return json({}); }
    `;
    expect(findUnguardedHandlers(source)).toEqual(["POST"]);
  });
});
