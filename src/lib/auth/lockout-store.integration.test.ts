import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createDeviceToken, hashDeviceToken } from "@/lib/auth/devices";
import { DEFAULT_LOCKOUT_POLICY, FAILED_ATTEMPT_DECAY_MINUTES } from "@/lib/auth/lockout";
import { isKnownDeviceForUser, recordFailedAttempt } from "@/lib/auth/lockout-store";
import { prisma } from "@/lib/db/prisma";

const suite = process.env.DATABASE_URL ? describe : describe.skip;
const marker = `lockout-${Date.now()}`;
let userId = "";

const attempt = (now = new Date()) =>
  recordFailedAttempt({ userId, now, ipAddress: "203.0.113.9", action: "auth.signin.failed", resourceType: "Session" });

suite("failed-attempt persistence", () => {
  beforeAll(async () => {
    userId = (await prisma.user.create({
      data: { email: `${marker}@example.invalid`, passwordHash: "test-only" },
    })).id;
  });

  afterAll(async () => {
    await prisma.auditEvent.deleteMany({ where: { userId } });
    await prisma.user.delete({ where: { id: userId } });
  });

  it("counts every one of a burst of concurrent failures", async () => {
    // Before the fix each request read the same count and wrote count+1, so a
    // parallel burst advanced the counter by one and never locked.
    const burst = 8;
    const results = await Promise.all(Array.from({ length: burst }, () => attempt()));
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { failedLoginCount: true, lockedUntil: true },
    });
    expect(user.failedLoginCount).toBe(burst);
    expect(user.lockedUntil).not.toBeNull();
    expect(new Set(results.map((result) => result.failedLoginCount)).size).toBe(burst);
    expect(results.filter((result) => result.newlyLocked).length).toBe(burst - DEFAULT_LOCKOUT_POLICY.threshold + 1);
  });

  it("forgets failures older than the decay window once the lock has expired", async () => {
    const longAgo = new Date(Date.now() - (FAILED_ATTEMPT_DECAY_MINUTES + 5) * 60_000);
    await prisma.user.update({
      where: { id: userId },
      data: { failedLoginCount: 9, lastFailedLoginAt: longAgo, lockedUntil: new Date(longAgo.getTime() + 60_000) },
    });
    const result = await attempt();
    expect(result.failedLoginCount).toBe(1);
    expect(result.lockedUntil).toBeNull();
  });

  it("keeps counting while a lock is still running", async () => {
    const longAgo = new Date(Date.now() - (FAILED_ATTEMPT_DECAY_MINUTES + 5) * 60_000);
    await prisma.user.update({
      where: { id: userId },
      data: { failedLoginCount: 6, lastFailedLoginAt: longAgo, lockedUntil: new Date(Date.now() + 60_000) },
    });
    expect((await attempt()).failedLoginCount).toBe(7);
  });

  it("recognises only a device that has signed in to this account", async () => {
    const token = createDeviceToken();
    await prisma.knownDevice.create({ data: { userId, deviceHash: hashDeviceToken(token) } });
    expect(await isKnownDeviceForUser(userId, token)).toBe(true);
    expect(await isKnownDeviceForUser(userId, createDeviceToken())).toBe(false);
    expect(await isKnownDeviceForUser(userId, null)).toBe(false);
  });
});
