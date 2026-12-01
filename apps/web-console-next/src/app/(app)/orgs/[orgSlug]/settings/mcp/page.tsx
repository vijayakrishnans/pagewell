"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Bot, Unplug } from "lucide-react";
import type { McpConnection } from "@saas/contracts/mcp";
import { OrgScope } from "@/components/shell/org-scope";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { CopyButton } from "@/components/ui/copy-button";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/components/ui/toast";
import { useSession } from "@/lib/session";
import { useApiQuery, qk } from "@/lib/query";
import { wrap } from "@/lib/api";
import { clientSetups, mcpServerUrl } from "@/lib/mcp-settings";
import { HelpLink } from "@/components/ui/help-link";

/** MCP (PW7): connect Claude, Cursor and other agents to this organization's documents. */
export default function McpSettingsPage() {
  const params = useParams<{ orgSlug: string }>();
  return <OrgScope slug={params?.orgSlug ?? ""}>{(org) => <Mcp orgId={org.id} orgSlug={org.slug} />}</OrgScope>;
}

function Mcp({ orgId, orgSlug }: { orgId: string; orgSlug: string }) {
  const { client, target } = useSession();
  const { toast } = useToast();
  const server = mcpServerUrl(target.url);
  const setups = clientSetups(server);
  const tools = useApiQuery(qk.mcpTools(orgId), () => wrap(async () => (await client.mcp.tools(orgId)).tools));
  const connections = useApiQuery(qk.mcpConnections(orgId), () => wrap(async () => (await client.mcp.connections(orgId)).connections));
  // Everyone's (PW-103): owners and admins only; anyone else gets 404 and the card stays hidden.
  const everyone = useApiQuery(qk.mcpAllConnections(orgId), () => wrap(async () => (await client.mcp.allConnections(orgId)).connections));
  const trusted = useApiQuery(qk.mcpTrustedKeys(orgId), () => wrap(async () => (await client.mcp.trustedKeys(orgId)).trusted));
  const keys = useApiQuery(qk.apiKeys(orgId), () => wrap(async () => (await client.apiKeys.list(orgId)).apiKeys), { enabled: !trusted.error });
  const [disconnecting, setDisconnecting] = React.useState<McpConnection | null>(null);
  const trustedIds = new Set((trusted.data ?? []).map((t) => t.servicePrincipalId));
  const liveKeys = (keys.data ?? []).filter((k) => !k.revokedAt);

  const setConfirm = async (spId: string, label: string, confirmations: boolean) => {
    const r = await wrap(() => client.mcp.setKeyConfirmations(orgId, spId, confirmations));
    if (!r.ok) toast({ kind: "error", title: "Couldn't change the key", description: r.error.message });
    else toast({ kind: "success", title: confirmations ? `${label} asks before sharing or sending` : `${label} no longer asks before sharing or sending` });
    trusted.reload();
  };

  return (
    <div className="space-y-5">
      <header>
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-xl font-semibold tracking-tight">MCP</h1>
          <HelpLink page="mcp" label="The MCP tools" />
        </div>
        <p className="text-sm text-muted-foreground">
          Connect Claude, Cursor and other AI agents to this organization&apos;s documents. An agent can only do what the person or key it acts for can do, and every call is in the audit log.
        </p>
      </header>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Server address</CardTitle>
          <CardDescription>Remote MCP over Streamable HTTP. Agents sign in with OAuth as you, or use an API key.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <code className="min-w-0 flex-1 truncate rounded-md border bg-muted/40 px-3 py-2 text-sm" data-testid="mcp-server-url">
            {server}
          </code>
          <CopyButton value={server} label="Copy address" />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Connect an agent</CardTitle>
        </CardHeader>
        <CardContent className="space-y-5 text-sm">
          {setups.map((s) => (
            <section key={s.id} className="space-y-2" aria-labelledby={`setup-${s.id}`}>
              <h2 id={`setup-${s.id}`} className="font-medium">
                {s.name}
              </h2>
              <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
                {s.steps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
              {s.snippet && (
                <div className="flex items-start gap-2">
                  <pre className="min-w-0 flex-1 overflow-x-auto rounded-md border bg-muted/40 p-3 text-xs">{s.snippet}</pre>
                  <CopyButton value={s.snippet} label="Copy" />
                </div>
              )}
            </section>
          ))}
          <p className="text-xs text-muted-foreground">
            Sharing a document, sending it for signature and applying redactions ask the agent to come back with your go-ahead first.{" "}
            <Link className="underline" href={`/orgs/${orgSlug}/settings/api-keys`}>
              API keys
            </Link>
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Your connected apps</CardTitle>
          <CardDescription>Apps you allowed to act as you in this organization. Disconnecting one stops it at once.</CardDescription>
        </CardHeader>
        <CardContent>
          {connections.loading ? (
            <Skeleton className="h-16 w-full" />
          ) : connections.error ? (
            <p className="text-sm text-destructive">{connections.error.message}</p>
          ) : (connections.data ?? []).length === 0 ? (
            <EmptyState icon={Bot} title="No connected apps" description="Connect Claude or Cursor with the steps above; it shows here." />
          ) : (
            <ul className="divide-y rounded-xl border" aria-label="Connected apps">
              {(connections.data ?? []).map((c) => (
                <li key={c.id} className="flex items-center gap-3 px-4 py-3 text-sm">
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{c.client.name}</div>
                    <div className="truncate text-xs text-muted-foreground">
                      connected {new Date(c.connectedAt).toLocaleDateString()} · last active {new Date(c.lastUsedAt).toLocaleString()}
                    </div>
                  </div>
                  <Button variant="ghost" size="sm" onClick={() => setDisconnecting(c)}>
                    <Unplug className="mr-1 h-4 w-4" /> Disconnect
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {!everyone.loading && !everyone.error && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Everyone&apos;s connected apps</CardTitle>
            <CardDescription>As an owner or admin, you can see every app connected in this organization and disconnect one. That is recorded in the audit log.</CardDescription>
          </CardHeader>
          <CardContent>
            {(everyone.data ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">No one has connected an app.</p>
            ) : (
              <ul className="divide-y rounded-xl border" aria-label="Everyone's connected apps">
                {(everyone.data ?? []).map((c) => (
                  <li key={c.id} className="flex items-center gap-3 px-4 py-3 text-sm" data-testid="org-connection">
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">
                        {c.client.name} <span className="font-normal text-muted-foreground">· {c.person?.email ?? c.person?.userId ?? "someone"}</span>
                      </div>
                      <div className="truncate text-xs text-muted-foreground">
                        connected {new Date(c.connectedAt).toLocaleDateString()} · last active {new Date(c.lastUsedAt).toLocaleString()}
                      </div>
                    </div>
                    <Button variant="ghost" size="sm" onClick={() => setDisconnecting(c)}>
                      <Unplug className="mr-1 h-4 w-4" /> Disconnect
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      )}

      {!trusted.error && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">API keys and confirmations</CardTitle>
            <CardDescription>By default a key&apos;s agent asks before sharing, sending for signature or redacting. Turn that off only for a key whose agent you trust to act alone.</CardDescription>
          </CardHeader>
          <CardContent>
            {keys.loading || trusted.loading ? (
              <Skeleton className="h-16 w-full" />
            ) : liveKeys.length === 0 ? (
              <p className="text-sm text-muted-foreground">No API keys yet.</p>
            ) : (
              <ul className="divide-y rounded-xl border" aria-label="API keys">
                {liveKeys.map((k) => {
                  const confirms = !trustedIds.has(k.servicePrincipal.id);
                  return (
                    <li key={k.id} className="flex items-center gap-3 px-4 py-3 text-sm">
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium">{k.label}</div>
                        <div className="truncate text-xs text-muted-foreground">
                          {k.prefix}… · {k.servicePrincipal.role}
                        </div>
                      </div>
                      <label className="flex items-center gap-2 text-xs">
                        Asks first
                        <Switch checked={confirms} onCheckedChange={(v) => void setConfirm(k.servicePrincipal.id, k.label, v)} aria-label={`${k.label} asks before sharing or sending`} />
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Tools</CardTitle>
          <CardDescription>What an agent can do here.</CardDescription>
        </CardHeader>
        <CardContent>
          {tools.loading ? (
            <Skeleton className="h-24 w-full" />
          ) : (
            <ul className="space-y-3 text-sm" aria-label="Tools">
              {(tools.data ?? []).map((t) => (
                <li key={t.name}>
                  <div className="flex flex-wrap items-center gap-2">
                    <code className="font-medium">{t.name}</code>
                    {t.readOnly && <Badge variant="secondary">read-only</Badge>}
                    {t.needsConfirmation && <Badge variant="outline">asks first</Badge>}
                    {t.personOnly && <Badge variant="outline">people only</Badge>}
                  </div>
                  <p className="text-muted-foreground">{t.description}</p>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={disconnecting !== null}
        onOpenChange={(o) => !o && setDisconnecting(null)}
        title="Disconnect this app?"
        description="It stops working at once. To use it again, connect it again."
        resourceName={disconnecting ? `${disconnecting.client.name}${disconnecting.person ? ` (${disconnecting.person.email ?? disconnecting.person.userId})` : ""}` : undefined}
        confirmLabel="Disconnect"
        onConfirm={async () => {
          if (!disconnecting) return;
          const r = await wrap(() => client.mcp.disconnect(orgId, disconnecting.id));
          if (!r.ok) toast({ kind: "error", title: "Couldn't disconnect", description: r.error.message });
          else toast({ kind: "success", title: `Disconnected ${disconnecting.client.name}` });
          setDisconnecting(null);
          connections.reload();
          everyone.reload();
        }}
      />
    </div>
  );
}
