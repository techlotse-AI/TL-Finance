import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createSessionToken, hashSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth/session-token";
import { prisma } from "@/lib/db/prisma";

/**
 * Route-level access tests for household membership. The handlers run for
 * real against the database; only the cookie store is substituted so each
 * call can act as a chosen user.
 */
let actingToken = "";
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (name === SESSION_COOKIE_NAME && actingToken ? { name, value: actingToken } : undefined),
    set: () => undefined,
    delete: () => undefined,
  }),
}));

const { POST: inviteMember } = await import("@/app/api/members/route");
const { PATCH: updateMember } = await import("@/app/api/members/[id]/route");
const { POST: respondToInvitation } = await import("@/app/api/household/invitations/[id]/route");
const { DELETE: revokeInvitation } = await import("@/app/api/members/invitations/[id]/route");
const { DELETE: deleteCategory } = await import("@/app/api/categories/[id]/route");

const suite = process.env.DATABASE_URL ? describe : describe.skip;
const marker = `invite-${Date.now()}`;
const ORIGIN = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
const email = (name: string) => `${marker}-${name}@example.invalid`;

interface Actor { id: string; token: string }
const actors: Record<"owner" | "admin" | "member" | "outsider" | "unverified", Actor> = {
  owner: { id: "", token: "" }, admin: { id: "", token: "" }, member: { id: "", token: "" },
  outsider: { id: "", token: "" }, unverified: { id: "", token: "" },
};
let householdId = "";

function request(method: string, body?: unknown, origin: string | null = ORIGIN) {
  return new Request(`${ORIGIN}/api/test`, {
    method,
    headers: { "content-type": "application/json", ...(origin ? { origin } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
const as = (actor: keyof typeof actors) => { actingToken = actors[actor].token; };
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const membership = (userId: string) =>
  prisma.householdMember.findUnique({ where: { householdId_userId: { householdId, userId } } });

suite("household membership by invitation", () => {
  beforeAll(async () => {
    for (const name of Object.keys(actors) as Array<keyof typeof actors>) {
      const user = await prisma.user.create({
        data: {
          email: email(name), passwordHash: "test-only",
          emailVerifiedAt: name === "unverified" ? null : new Date(),
        },
      });
      actors[name] = { id: user.id, token: createSessionToken() };
    }
    householdId = (await prisma.household.create({
      data: {
        name: `${marker}-home`, baseCurrency: "CHF",
        entitlement: { create: { tier: "BUDGET" } },
        members: {
          create: [
            { userId: actors.owner.id, role: "OWNER" },
            { userId: actors.admin.id, role: "ADMIN" },
            { userId: actors.member.id, role: "MEMBER" },
          ],
        },
      },
    })).id;
    for (const name of Object.keys(actors) as Array<keyof typeof actors>) {
      const inHousehold = name === "owner" || name === "admin" || name === "member";
      await prisma.session.create({
        data: {
          userId: actors[name].id, tokenHash: hashSessionToken(actors[name].token),
          activeHouseholdId: inHousehold ? householdId : null,
          expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        },
      });
    }
  });

  afterAll(async () => {
    const userIds = Object.values(actors).map((actor) => actor.id);
    await prisma.rateLimitBucket.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.auditEvent.deleteMany({ where: { OR: [{ householdId }, { userId: { in: userIds } }] } });
    await prisma.category.deleteMany({ where: { householdId } });
    await prisma.categoryGroup.deleteMany({ where: { householdId } });
    await prisma.household.deleteMany({ where: { id: householdId } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.$disconnect();
  });

  it("an admin cannot demote or rewrite the owner through the invite route", async () => {
    as("admin");
    const response = await inviteMember(request("POST", { email: email("owner"), role: "member" }));
    expect(response.status).toBe(409);
    expect((await membership(actors.owner.id))?.role).toBe("OWNER");
  });

  it("an admin cannot change an existing member\u2019s role by re-adding them", async () => {
    as("admin");
    const response = await inviteMember(request("POST", { email: email("member"), role: "member" }));
    expect(response.status).toBe(409);
    expect((await membership(actors.member.id))?.role).toBe("MEMBER");
  });

  it("only the owner can invite an admin, and members cannot invite at all", async () => {
    as("admin");
    expect((await inviteMember(request("POST", { email: email("outsider"), role: "admin" }))).status).toBe(403);
    as("member");
    expect((await inviteMember(request("POST", { email: email("outsider"), role: "member" }))).status).toBe(403);
  });

  it("inviting never adds anyone, and answers the same for unknown addresses", async () => {
    as("admin");
    const known = await inviteMember(request("POST", { email: email("outsider"), role: "member" }));
    const unknown = await inviteMember(request("POST", { email: email("nobody-here"), role: "member" }));
    expect(known.status).toBe(201);
    expect(unknown.status).toBe(201);
    expect(Object.keys((await known.json()).invitation).sort()).toEqual(Object.keys((await unknown.json()).invitation).sort());
    // No access is granted until the invited person accepts.
    expect(await membership(actors.outsider.id)).toBeNull();
  });

  it("an invitation can only be answered by the verified account it is addressed to", async () => {
    const invitation = await prisma.householdInvitation.findFirstOrThrow({ where: { householdId, email: email("outsider") } });
    as("member");
    expect((await respondToInvitation(request("POST", { action: "accept" }), params(invitation.id))).status).toBe(404);
    expect(await membership(actors.outsider.id)).toBeNull();

    await prisma.householdInvitation.create({
      data: { householdId, email: email("unverified"), invitedById: actors.owner.id, expiresAt: new Date(Date.now() + 60_000) },
    });
    const unverified = await prisma.householdInvitation.findFirstOrThrow({ where: { householdId, email: email("unverified") } });
    as("unverified");
    expect((await respondToInvitation(request("POST", { action: "accept" }), params(unverified.id))).status).toBe(403);
    expect(await membership(actors.unverified.id)).toBeNull();
  });

  it("accepting creates the membership exactly once", async () => {
    const invitation = await prisma.householdInvitation.findFirstOrThrow({ where: { householdId, email: email("outsider") } });
    as("outsider");
    const [first, second] = await Promise.all([
      respondToInvitation(request("POST", { action: "accept" }), params(invitation.id)),
      respondToInvitation(request("POST", { action: "accept" }), params(invitation.id)),
    ]);
    expect([first.status, second.status].sort()).toEqual([200, 404]);
    const created = await membership(actors.outsider.id);
    expect(created).toMatchObject({ role: "MEMBER", active: true });
    expect(await prisma.householdInvitation.count({ where: { id: invitation.id } })).toBe(0);
  });

  it("an expired invitation cannot be accepted", async () => {
    await prisma.householdMember.deleteMany({ where: { householdId, userId: actors.outsider.id } });
    const expired = await prisma.householdInvitation.create({
      data: { householdId, email: email("outsider"), invitedById: actors.owner.id, expiresAt: new Date(Date.now() - 1000) },
    });
    as("outsider");
    expect((await respondToInvitation(request("POST", { action: "accept" }), params(expired.id))).status).toBe(404);
    expect(await membership(actors.outsider.id)).toBeNull();
    await prisma.householdInvitation.delete({ where: { id: expired.id } });
  });

  it("only household admins can withdraw an invitation, and only their own household\u2019s", async () => {
    const pending = await prisma.householdInvitation.findFirstOrThrow({ where: { householdId, email: email("nobody-here") } });
    as("member");
    expect((await revokeInvitation(request("DELETE"), params(pending.id))).status).toBe(403);
    as("admin");
    expect((await revokeInvitation(request("DELETE"), params(pending.id))).status).toBe(200);
    expect((await revokeInvitation(request("DELETE"), params(pending.id))).status).toBe(404);
  });

  it("the owner row stays protected on the member update route", async () => {
    const owner = await membership(actors.owner.id);
    as("owner");
    expect((await updateMember(request("PATCH", { role: "member" }), params(owner!.id))).status).toBe(409);
    as("admin");
    const member = await membership(actors.member.id);
    expect((await updateMember(request("PATCH", { role: "admin" }), params(member!.id))).status).toBe(403);
  });

  it("DELETE handlers reject requests without a trusted origin", async () => {
    const group = await prisma.categoryGroup.create({ data: { householdId, name: `${marker}-group`, sortOrder: 1 } });
    const category = await prisma.category.create({
      data: { householdId, groupId: group.id, name: `${marker}-category`, kind: "EXPENSE", sortOrder: 1 },
    });
    as("owner");
    expect((await deleteCategory(request("DELETE", undefined, "https://evil.example"), params(category.id))).status).toBe(403);
    expect((await deleteCategory(request("DELETE", undefined, null), params(category.id))).status).toBe(403);
    expect(await prisma.category.count({ where: { id: category.id, deletedAt: null } })).toBe(1);
    expect((await deleteCategory(request("DELETE"), params(category.id))).status).toBeLessThan(300);
  });
});
