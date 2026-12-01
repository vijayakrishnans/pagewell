"use client";

import * as React from "react";
import { useParams } from "next/navigation";
import { OrgScope } from "@/components/shell/org-scope";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/components/ui/toast";
import { useSession } from "@/lib/session";
import { useApiQuery, qk } from "@/lib/query";
import { wrap } from "@/lib/api";
import { AI_DISABLED_FLAG, aiOnFromFlags } from "@/lib/ai-settings";

/** AI (PW-93): turn Ask, the assistant and space answers on or off for the whole organization. */
export default function AiSettingsPage() {
  const params = useParams<{ orgSlug: string }>();
  return <OrgScope slug={params?.orgSlug ?? ""}>{(org) => <AiSettings orgId={org.id} />}</OrgScope>;
}

function AiSettings({ orgId }: { orgId: string }) {
  const { client } = useSession();
  const { toast } = useToast();
  const scope = { kind: "organization" as const, orgId };
  const flags = useApiQuery(qk.aiFlags(orgId), () => wrap(async () => (await client.config.listFeatureFlags(scope)).featureFlags));
  const [busy, setBusy] = React.useState(false);

  const set = async (on: boolean) => {
    setBusy(true);
    const existing = (flags.data ?? []).find((f) => f.flagKey === AI_DISABLED_FLAG);
    const r = existing
      ? await wrap(() => client.config.updateFeatureFlag(scope, existing.id, { enabled: !on }))
      : await wrap(() => client.config.createFeatureFlag(scope, { flagKey: AI_DISABLED_FLAG, enabled: !on, description: "Turns Ask, the assistant and space answers off for the organization (Settings → AI)." }));
    setBusy(false);
    if (!r.ok) {
      toast({ kind: "error", title: "Couldn't change it", description: r.error.code === "forbidden" || r.error.code === "not_found" ? "Only owners and admins can change AI for the organization." : r.error.message });
      return;
    }
    toast({ kind: "success", title: on ? "AI is on" : "AI is off", description: on ? "Ask, the assistant and space answers work again." : "Ask, the assistant and space answers are turned off." });
    flags.reload();
  };

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-xl font-semibold tracking-tight">AI</h1>
        <p className="text-sm text-muted-foreground">Answers drawn only from your documents, with a page for each claim. Questions are not stored.</p>
      </header>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">AI features</CardTitle>
          <CardDescription>Ask in the editor and the drive, the editor&apos;s assistant, MCP&apos;s doc_ask, and answers and summaries in spaces.</CardDescription>
        </CardHeader>
        <CardContent>
          {flags.loading ? (
            <Skeleton className="h-6 w-40" />
          ) : flags.error ? (
            <p className="text-sm text-muted-foreground">Only owners and admins can see and change this.</p>
          ) : (
            <div className="flex items-center gap-3">
              <Switch id="ai-on" checked={aiOnFromFlags(flags.data ?? [])} disabled={busy} onCheckedChange={(v) => void set(v)} />
              <Label htmlFor="ai-on">{aiOnFromFlags(flags.data ?? []) ? "On for everyone in the organization" : "Off for everyone in the organization"}</Label>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
