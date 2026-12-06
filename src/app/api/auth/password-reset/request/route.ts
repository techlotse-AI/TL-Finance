import { after } from "next/server";

import { json, readJson, routeError } from "@/lib/api/route";
import { writeAuditEvent } from "@/lib/audit/write";
import { enforceRateLimit } from "@/lib/auth/rate-limit";
import { requestIp } from "@/lib/auth/request";
import { accountEmailRequestSchema } from "@/lib/auth/schemas";
import { createOneTimeToken, hashOneTimeToken, publicAppUrl } from "@/lib/auth/tokens";
import { prisma } from "@/lib/db/prisma";
import { sendAccountMail } from "@/lib/mail/smtp";

export async function POST(request: Request) {
  try {
    const ipAddress = requestIp(request);
    const input = await readJson(request, accountEmailRequestSchema);
    await enforceRateLimit(`reset-request:${ipAddress ?? "unknown"}`, 10, 60 * 60 * 1000);
    // The account lookup, token write and mail delivery all run after the
    // response is sent, so the response (status, body and timing) is identical
    // whether or not the address belongs to an account.
    after(() => issuePasswordReset(input.email, ipAddress));
    return json({ accepted: true });
  } catch (error) {
    return routeError(error);
  }
}

async function issuePasswordReset(email: string, ipAddress: string | null): Promise<void> {
  try {
    // Per-address budget, independent of the caller's IP: caps reset-mail
    // bombing of one mailbox. Exceeding it is silent by design.
    await enforceRateLimit(`reset-request-email:${email}`, 5, 60 * 60 * 1000);
    const user = await prisma.user.findUnique({ where: { email }, select: { id: true, email: true, active: true } });
    if (!user?.active) return;
    const token = createOneTimeToken();
    await prisma.$transaction(async (transaction) => {
      // Earlier unused links stay valid until they expire: a third party who
      // keeps requesting resets must not be able to invalidate the link the
      // owner is about to click. Completing a reset retires them all.
      await transaction.passwordResetToken.deleteMany({ where: { userId: user.id, expiresAt: { lte: new Date() } } });
      await transaction.passwordResetToken.create({
        data: { userId: user.id, tokenHash: hashOneTimeToken(token), expiresAt: new Date(Date.now() + 60 * 60 * 1000) },
      });
      await writeAuditEvent(transaction, { userId: user.id, action: "auth.password_reset.request", resourceType: "User", resourceId: user.id, ipAddress });
    });
    await sendAccountMail({
      to: user.email,
      subject: "Reset your TL Finance password",
      text: `Reset your password: ${publicAppUrl(`/reset-password/${token}`)}\n\nThis link expires in one hour.`,
    });
  } catch {
    console.error("Password-reset request could not be completed.");
  }
}
