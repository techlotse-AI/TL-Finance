import { redirect } from "next/navigation";

import { InvitationInbox } from "@/components/household-invitations";
import { OnboardingForm } from "@/components/onboarding-form";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { requireAuthenticatedSession } from "@/lib/auth/context";
import { prisma } from "@/lib/db/prisma";
import { pendingInvitationsForUser } from "@/lib/households/invitations";

export const dynamic = "force-dynamic";

export default async function OnboardingPage() {
  let session;
  try {
    session = await requireAuthenticatedSession();
  } catch {
    redirect("/signin");
  }
  const invitations = await pendingInvitationsForUser(prisma, session.userId);
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader
        description="Create the tenant boundary and copy an editable category preset."
        title="Household setup"
      />
      <InvitationInbox invitations={invitations.map((invitation) => ({
        id: invitation.id,
        householdName: invitation.household.name,
        role: invitation.role.toLowerCase(),
        invitedBy: invitation.invitedBy.displayName ?? invitation.invitedBy.email,
      }))} />
      <Card className="p-6">
        <div className="mb-5 rounded border bg-muted/40 p-4 text-sm text-subdued">
          <Badge tone="success">Transactional onboarding</Badge>
          <p className="mt-3">The selected editable category preset is copied into the new household.</p>
        </div>
        <OnboardingForm />
      </Card>
    </div>
  );
}
