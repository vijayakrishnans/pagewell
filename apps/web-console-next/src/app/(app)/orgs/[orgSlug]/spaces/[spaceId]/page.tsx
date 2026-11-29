"use client";

import { useParams } from "next/navigation";
import { OrgScope } from "@/components/shell/org-scope";
import { SpaceDetail } from "@/components/spaces/spaces";

/** One space (PW10): summary, prompt, links and visitors. */
export default function SpacePage() {
  const params = useParams<{ orgSlug: string; spaceId: string }>();
  return (
    <OrgScope slug={params?.orgSlug ?? ""}>
      {(org) => (
        <div className="mx-auto w-full max-w-3xl p-4">
          <SpaceDetail orgId={org.id} orgSlug={org.slug} spaceId={params?.spaceId ?? ""} />
        </div>
      )}
    </OrgScope>
  );
}
