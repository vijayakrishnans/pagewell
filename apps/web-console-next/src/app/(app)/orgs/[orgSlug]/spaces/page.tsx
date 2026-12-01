"use client";

import { useParams } from "next/navigation";
import { OrgScope } from "@/components/shell/org-scope";
import { OrgSpaces, Spaces } from "@/components/spaces/spaces";
import { HelpLink } from "@/components/ui/help-link";

/** Spaces (PW10): shared collections of documents. */
export default function SpacesPage() {
  const params = useParams<{ orgSlug: string }>();
  const slug = params?.orgSlug ?? "";
  return (
    <OrgScope slug={slug}>
      {(org) => (
        <div className="mx-auto w-full max-w-3xl space-y-4 p-4">
          <div className="flex items-center justify-between gap-2">
            <h1 className="text-xl font-semibold">Spaces</h1>
            <HelpLink page="spaces" label="How spaces work" />
          </div>
          <Spaces orgId={org.id} orgSlug={org.slug} />
          <OrgSpaces orgId={org.id} />
        </div>
      )}
    </OrgScope>
  );
}
