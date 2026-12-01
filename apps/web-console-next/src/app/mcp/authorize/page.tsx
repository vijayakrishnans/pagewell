"use client";

import * as React from "react";
import { Bot, ShieldCheck } from "lucide-react";
import type { McpAuthorizeRequestInfo } from "@saas/contracts/mcp";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useSession, readStoredToken } from "@/lib/session";
import { useApiQuery, qk } from "@/lib/query";
import { wrap } from "@/lib/api";
import { pickAuthorizeParams, saveReturnTo } from "@/lib/mcp-authorize";
import { consoleTitle } from "@/lib/app-config";

/**
 * Connect an MCP client (PW7). An app such as Claude or Cursor sent the person here through
 * Pagewell's /oauth/authorize. They choose the organization the app may work in, as them, and
 * allow or decline; either way the server says where to send them back. No app shell.
 */
export default function McpAuthorizePage() {
  const { client, token } = useSession();
  const [params, setParams] = React.useState<Record<string, string> | null>(null);
  const [info, setInfo] = React.useState<McpAuthorizeRequestInfo | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [orgId, setOrgId] = React.useState<string>("");
  const [busy, setBusy] = React.useState<"allow" | "deny" | null>(null);

  // Not signed in: remember this page, sign in, and come back here.
  React.useEffect(() => {
    if (!token && !readStoredToken()) {
      saveReturnTo(window.location.pathname + window.location.search);
      window.location.href = "/login";
      return;
    }
    setParams(pickAuthorizeParams(window.location.search));
  }, [token]);

  const ready = Boolean(token && params);
  const orgs = useApiQuery(qk.orgs(), () => wrap(async () => (await client.organizations.list()).organizations), { enabled: ready });

  React.useEffect(() => {
    if (!ready || !params) return;
    void (async () => {
      const r = await wrap(() => client.mcp.authorizeRequest(params));
      if (!r.ok) {
        setError(r.error.message);
        return;
      }
      // A request the app got wrong (but whose return address is known): back to the app with the error.
      if ("redirectTo" in r.data) {
        window.location.assign(r.data.redirectTo);
        return;
      }
      setInfo(r.data);
    })();
  }, [ready, params, client]);

  React.useEffect(() => {
    if (!orgId && orgs.data?.length === 1) setOrgId(orgs.data[0]!.id);
  }, [orgs.data, orgId]);

  const decide = async (kind: "allow" | "deny") => {
    if (!params) return;
    setBusy(kind);
    const r = await wrap(() => (kind === "allow" ? client.mcp.approve(params, orgId) : client.mcp.deny(params)));
    if (!r.ok) {
      setBusy(null);
      setError(kind === "allow" && r.error.code === "not_found" ? "You can't connect apps to that organization." : r.error.message);
      return;
    }
    window.location.assign(r.data.redirectTo);
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-background via-background to-primary/5">
      <header className="mx-auto flex h-14 w-full max-w-lg items-center px-4">
        <span className="text-sm font-semibold tracking-tight">{consoleTitle()}</span>
      </header>
      <main className="mx-auto w-full max-w-lg px-4 pb-16 pt-4">
        {error ? (
          <Card>
            <CardHeader>
              <CardTitle className="text-destructive">This app can&apos;t connect</CardTitle>
              <CardDescription role="alert">{error}</CardDescription>
            </CardHeader>
          </Card>
        ) : !info ? (
          <div className="space-y-3" aria-hidden>
            <Skeleton className="h-8 w-2/3" />
            <Skeleton className="h-40 w-full rounded-xl" />
          </div>
        ) : (
          <Card data-testid="mcp-consent">
            <CardHeader>
              <div className="mb-2 grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary">
                <Bot className="h-5 w-5" />
              </div>
              <CardTitle>
                Connect <span data-testid="mcp-client-name">{info.client.name}</span>?
              </CardTitle>
              <CardDescription>It will work in Pagewell as you, in the organization you choose.</CardDescription>
              {/* PW-109: an app known by its metadata document says where that document lives, so a look-alike name cannot hide it. */}
              {info.client.id.startsWith("https://") && (
                <p className="text-xs text-muted-foreground" data-testid="mcp-client-host">
                  Described by <span className="font-medium text-foreground">{new URL(info.client.id).host}</span>
                </p>
              )}
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <ul className="list-disc space-y-1 pl-5">
                <li>Find and read documents, and the comments on them</li>
                <li>Add comments and run PDF tools (each result is a new version or document)</li>
                <li>Share documents and send them for signature, each time only after you say yes in the app</li>
              </ul>
              <p className="flex items-start gap-2 text-muted-foreground">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
                It can only do what you can do. Every action is in the audit log, and you can disconnect it at any time.
              </p>
              <div className="space-y-1.5">
                <Label htmlFor="mcp-org">Organization</Label>
                <Select value={orgId} onValueChange={setOrgId}>
                  <SelectTrigger id="mcp-org" aria-label="Organization">
                    <SelectValue placeholder={orgs.loading ? "Loading…" : "Choose an organization"} />
                  </SelectTrigger>
                  <SelectContent>
                    {(orgs.data ?? []).map((o) => (
                      <SelectItem key={o.id} value={o.id}>
                        {o.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <p className="text-xs text-muted-foreground">
                You&apos;ll be sent back to <span className="font-medium text-foreground break-all">{info.redirectHost}</span>.
              </p>
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button variant="outline" disabled={busy !== null} onClick={() => void decide("deny")}>
                  {busy === "deny" ? "Declining…" : "Decline"}
                </Button>
                <Button disabled={!orgId || busy !== null} onClick={() => void decide("allow")}>
                  {busy === "allow" ? "Connecting…" : "Allow"}
                </Button>
              </div>
            </CardContent>
          </Card>
        )}
      </main>
    </div>
  );
}
