"use client";

import { useParams } from "next/navigation";
import { OrgScope } from "@/components/shell/org-scope";
import { Envelopes, OrgEnvelopes } from "@/components/sign/envelopes";
import { HelpLink } from "@/components/ui/help-link";

/** The envelopes this person sent for signature (PW6). */
export default function EnvelopesPage() {
  const params = useParams<{ orgSlug: string }>();
  const slug = params?.orgSlug ?? "";
  return (
    <OrgScope slug={slug}>
      {(org) => (
        <div className="mx-auto w-full max-w-3xl space-y-4 p-4">
          <div className="flex items-center justify-between gap-2">
            <h1 className="text-xl font-semibold">Envelopes</h1>
            <HelpLink page="e-signatures" label="How e-signatures work" />
          </div>
          <Envelopes orgId={org.id} />
          <OrgEnvelopes orgId={org.id} />
        </div>
      )}
    </OrgScope>
  );
}
