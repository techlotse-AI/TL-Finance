"use client";

import { MailPlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export interface InboxInvitation {
  id: string;
  householdName: string;
  role: string;
  invitedBy: string;
}

/**
 * Invitations addressed to the signed-in user. Membership only ever starts
 * here: an owner or admin can invite, but the invited person decides.
 */
export function InvitationInbox({ invitations }: { invitations: InboxInvitation[] }) {
  const router = useRouter();
  const [pending, setPending] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function respond(id: string, action: "accept" | "decline") {
    setPending(id);
    setMessage(null);
    const response = await fetch(`/api/household/invitations/${id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    const result = await response.json().catch(() => null) as { error?: { message?: string } } | null;
    setPending(null);
    if (!response.ok) {
      setMessage(result?.error?.message ?? "The invitation could not be updated.");
      return;
    }
    if (action === "accept") router.push("/");
    router.refresh();
  }

  if (invitations.length === 0) return null;
  return (
    <Card className="p-5">
      <div className="flex items-center gap-3">
        <MailPlus className="size-4 text-brand-teal" strokeWidth={1.5} />
        <h2 className="font-semibold">Household invitations</h2>
      </div>
      <ul className="mt-4 space-y-3">
        {invitations.map((invitation) => (
          <li className="flex flex-wrap items-center justify-between gap-3 rounded border bg-muted/30 p-4 text-sm" key={invitation.id}>
            <span>
              <strong>{invitation.invitedBy}</strong> invited you to join{" "}
              <strong>{invitation.householdName}</strong> as {invitation.role}. Members can see and
              edit the household&rsquo;s financial data.
            </span>
            <span className="flex gap-2">
              <Button disabled={pending === invitation.id} onClick={() => respond(invitation.id, "accept")} type="button">Accept</Button>
              <Button disabled={pending === invitation.id} onClick={() => respond(invitation.id, "decline")} type="button" variant="secondary">Decline</Button>
            </span>
          </li>
        ))}
      </ul>
      {message ? <p className="mt-3 text-sm text-status-warning" role="status">{message}</p> : null}
    </Card>
  );
}

/** Button that withdraws an invitation the active household has issued. */
export function RevokeInvitationButton({ id }: { id: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  async function revoke() {
    setPending(true);
    await fetch(`/api/members/invitations/${id}`, { method: "DELETE" });
    setPending(false);
    router.refresh();
  }
  return (
    <button className="text-sm text-subdued hover:text-foreground" disabled={pending} onClick={revoke} type="button">
      {pending ? "Withdrawing…" : "Withdraw"}
    </button>
  );
}
