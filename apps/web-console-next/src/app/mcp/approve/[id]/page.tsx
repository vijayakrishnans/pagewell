"use client";

import * as React from "react";
import { useParams } from "next/navigation";
import { Bot, ShieldAlert } from "lucide-react";
import type { McpApproval } from "@saas/contracts/mcp";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useSession, readStoredToken } from "@/lib/session";
import { wrap } from "@/lib/api";
import { saveReturnTo } from "@/lib/mcp-authorize";
import { APPROVAL_ID, ORG_ID, describeApproval, statusText } from "@/lib/mcp-approve";
import { consoleTitle } from "@/lib/app-config";

/**
 * Approve what an AI agent asks to do (PW-58). An app connected over MCP wants to share, send for
 * signature or remove content; it gave the person this link and waits. Only the person who
 * connected the app (or, for an API key, an admin) sees the request; anyone else gets "not found".
 * No app shell.
 */
export default function McpApprovePage() {
  const { client, token } = useSession();
  const params = useParams<{ id: string }>();
  const [orgId, setOrgId] = React.useState<string | null>(null);
  const [approval, setApproval] = React.useState<McpApproval | null>(null);
  const [names, setNames] = React.useState<Record<string, string>>({});
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState<"approve" | "decline" | null>(null);
  const id = typeof params?.id === "string" ? params.id : "";

  React.useEffect(() => {
    if (!token && !readStoredToken()) {
      saveReturnTo(window.location.pathname + window.location.search);
      window.location.href = "/login";
      return;
    }
    const org = new URLSearchParams(window.location.search).get("org");
    if (!APPROVAL_ID.test(id) || !org || !ORG_ID.test(org)) {
      setError("This link is not complete. Ask the app for it again.");
      return;
    }
    setOrgId(org);
  }, [token, id]);

  React.useEffect(() => {
    if (!orgId || !token) return;
    void (async () => {
      const r = await wrap(() => client.mcp.approval(orgId, id));
      if (!r.ok) {
        setError(r.error.code === "not_found" ? "There is no request for you here. Sign in as the person the app acts for, or ask an admin." : r.error.message);
        return;
      }
      setApproval(r.data.approval);
      // The documents' names, where this person can see them.
      const ids = describeApproval(r.data.approval).documentIds;
      const found: Record<string, string> = {};
      await Promise.all(
        ids.map(async (d) => {
          const doc = await wrap(() => client.files.getDocument(orgId, d));
          if (doc.ok) found[d] = doc.data.document.name;
        }),
      );
      setNames(found);
    })();
  }, [orgId, token, id, client]);

  const decide = async (approve: boolean) => {
    if (!orgId) return;
    setBusy(approve ? "approve" : "decline");
    const r = await wrap(() => client.mcp.decideApproval(orgId, id, approve));
    setBusy(null);
    if (!r.ok) {
      setError(r.error.code === "conflict" ? "This request can no longer be decided. It may have expired or been decided already." : r.error.message);
      return;
    }
    setApproval(r.data.approval);
  };

  const view = approval ? describeApproval(approval) : null;
  const done = approval ? statusText(approval.status) : null;

  return (
    <div className="min-h-screen bg-gradient-to-br from-background via-background to-primary/5">
      <header className="mx-auto flex h-14 w-full max-w-lg items-center px-4">
        <span className="text-sm font-semibold tracking-tight">{consoleTitle()}</span>
      </header>
      <main className="mx-auto w-full max-w-lg px-4 pb-16">
        <Card>
          <CardHeader>
            <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Bot className="h-5 w-5" aria-hidden />
            </div>
            <CardTitle data-testid="approve-title">An app asks to act for you</CardTitle>
            <CardDescription>Approve only if you asked for this. The app can do nothing until you decide.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {error ? (
              <p role="alert" className="text-sm text-destructive" data-testid="approve-error">
                {error}
              </p>
            ) : !approval || !view ? (
              <div className="space-y-2">
                <Skeleton className="h-5 w-3/4" />
                <Skeleton className="h-4 w-1/2" />
              </div>
            ) : (
              <>
                <p className="font-medium" data-testid="approve-headline">
                  {view.headline}
                </p>
                <dl className="space-y-1 text-sm">
                  {view.documentIds.map((d) => (
                    <div key={d} className="flex gap-2">
                      <dt className="w-24 shrink-0 text-muted-foreground">Document</dt>
                      <dd className="break-all">{names[d] ?? d}</dd>
                    </div>
                  ))}
                  {view.rows
                    .filter(([, v]) => v)
                    .map(([k, v]) => (
                      <div key={k} className="flex gap-2">
                        <dt className="w-24 shrink-0 text-muted-foreground">{k}</dt>
                        <dd className="break-all">{v}</dd>
                      </div>
                    ))}
                  <div className="flex gap-2">
                    <dt className="w-24 shrink-0 text-muted-foreground">Asked by</dt>
                    <dd>{approval.via === "api_key" ? "An API key of this organization" : "An app you connected"}</dd>
                  </div>
                </dl>
                {done ? (
                  <p className="text-sm text-muted-foreground" data-testid="approve-status">
                    {done}
                  </p>
                ) : (
                  <>
                    <p className="flex items-start gap-2 text-xs text-muted-foreground">
                      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                      Text inside a document can try to steer an AI agent. If you did not ask for this, decline.
                    </p>
                    <div className="flex gap-2">
                      <Button onClick={() => void decide(true)} disabled={busy !== null} data-testid="approve-yes">
                        {busy === "approve" ? "Approving…" : "Approve"}
                      </Button>
                      <Button variant="outline" onClick={() => void decide(false)} disabled={busy !== null} data-testid="approve-no">
                        {busy === "decline" ? "Declining…" : "Decline"}
                      </Button>
                    </div>
                  </>
                )}
              </>
            )}
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
