"use client";

import * as React from "react";
import Link from "next/link";
import { Library, Link2, Plus, Sparkles, Trash2 } from "lucide-react";
import { SPACE_LIMITS, type PublicSpace } from "@saas/contracts/spaces";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { CopyButton } from "@/components/ui/copy-button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { useSession } from "@/lib/session";
import { useApiQuery, qk } from "@/lib/query";
import { wrap } from "@/lib/api";
import { appConfig } from "@/lib/app-config";
import { editorOrigin } from "@/lib/drive";
import { duration, nextSpaceDocuments, spaceUrl, summarizeTime, summarizeVisitors } from "@/lib/spaces";

/** Spaces (PW10): the person's spaces, and a new one from their documents. */
export function Spaces({ orgId, orgSlug }: { orgId: string; orgSlug: string }) {
  const { client } = useSession();
  const spaces = useApiQuery(qk.spaces(orgId), () => wrap(async () => (await client.spaces.list(orgId)).spaces));
  const [creating, setCreating] = React.useState(false);
  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm text-muted-foreground">Share a set of documents by link. People with the link read them and ask questions answered only from them; you see what they opened.</p>
        <Button onClick={() => setCreating(true)}>New space</Button>
      </div>
      {spaces.loading ? (
        <Skeleton className="h-24 w-full" />
      ) : (spaces.data ?? []).length === 0 ? (
        <EmptyState icon={Library} title="No spaces yet" description="Make one from documents in your drive." />
      ) : (
        <ul className="divide-y rounded-xl border bg-card" aria-label="Spaces">
          {(spaces.data ?? []).map((s) => (
            <li key={s.id} className="px-4 py-3 text-sm">
              <Link className="font-medium hover:underline" href={`/orgs/${orgSlug}/spaces/${s.id}`}>
                {s.name}
              </Link>
              <div className="text-xs text-muted-foreground">
                {s.documents.length} document{s.documents.length === 1 ? "" : "s"} · updated {new Date(s.updatedAt).toLocaleDateString()}
              </div>
            </li>
          ))}
        </ul>
      )}
      {creating && <CreateSpaceDialog orgId={orgId} orgSlug={orgSlug} onClose={() => setCreating(false)} onCreated={() => spaces.reload()} />}
    </div>
  );
}

function CreateSpaceDialog({ orgId, orgSlug, onClose, onCreated }: { orgId: string; orgSlug: string; onClose: () => void; onCreated: () => void }) {
  const { client } = useSession();
  const docs = useApiQuery(qk.recentDocuments(orgId), () => wrap(async () => (await client.files.listDocuments(orgId, { limit: 100 })).documents));
  const [name, setName] = React.useState("");
  const [prompt, setPrompt] = React.useState("");
  const [picked, setPicked] = React.useState<string[]>([]);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const toggle = (id: string, on: boolean) => setPicked((cur) => (on ? [...cur, id].slice(0, 20) : cur.filter((x) => x !== id)));
  const create = async () => {
    setBusy(true);
    const r = await wrap(() => client.spaces.create(orgId, { name: name.trim(), assistantPrompt: prompt.trim() || null, documentIds: picked }));
    setBusy(false);
    if (!r.ok) {
      setError(r.error.code === "not_found" ? "You need to be able to share every document you put in a space." : r.error.message);
      return;
    }
    onCreated();
    window.location.assign(`/orgs/${orgSlug}/spaces/${r.data.space.id}`);
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>New space</DialogTitle>
          <DialogDescription>Up to 20 documents. Anyone with a link to the space can read them.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1">
            <Label htmlFor="space-name">Name</Label>
            <Input id="space-name" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="Acme deal room" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="space-prompt">How the assistant should answer (optional)</Label>
            <textarea id="space-prompt" className="w-full rounded-md border bg-background px-3 py-2 text-sm" rows={2} maxLength={2000} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Answer briefly, for a prospective customer." />
          </div>
          <fieldset className="space-y-1">
            <legend className="text-sm font-medium">Documents ({picked.length})</legend>
            {docs.loading ? (
              <Skeleton className="h-20 w-full" />
            ) : (
              <ul className="max-h-60 space-y-1 overflow-y-auto rounded-md border p-2 text-sm" aria-label="Documents to include">
                {(docs.data ?? []).map((d) => (
                  <li key={d.id}>
                    <label className="flex items-center gap-2">
                      <Checkbox checked={picked.includes(d.id)} onCheckedChange={(v) => toggle(d.id, v === true)} aria-label={d.name} />
                      <span className="truncate">{d.name}</span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </fieldset>
          {error && (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={busy || !name.trim() || picked.length === 0} onClick={() => void create()}>
            {busy ? "Making…" : "Make the space"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** One space: its documents and prompt, the summary, links, and what visitors did. */
export function SpaceDetail({ orgId, orgSlug, spaceId }: { orgId: string; orgSlug: string; spaceId: string }) {
  const { client, target } = useSession();
  const { toast } = useToast();
  const space = useApiQuery(qk.space(orgId, spaceId), () => wrap(async () => (await client.spaces.get(orgId, spaceId)).space));
  const links = useApiQuery(qk.spaceLinks(orgId, spaceId), () => wrap(async () => (await client.spaces.links(orgId, spaceId)).links));
  const views = useApiQuery(qk.spaceViews(orgId, spaceId), () => wrap(async () => await client.spaces.views(orgId, spaceId)));
  const [newLink, setNewLink] = React.useState<string | null>(null);
  const [summarizing, setSummarizing] = React.useState(false);
  const [deleting, setDeleting] = React.useState(false);
  const [prompt, setPrompt] = React.useState<string | null>(null);

  if (space.loading) return <Skeleton className="h-40 w-full" />;
  if (!space.data) return <p className="text-sm text-destructive">{space.error?.code === "not_found" ? "This space doesn't exist, or it isn't yours." : (space.error?.message ?? "Couldn't load the space.")}</p>;
  const s: PublicSpace = space.data;
  const docNames = Object.fromEntries(s.documents.map((d) => [d.id, d.name]));
  const visitors = summarizeVisitors(views.data?.views ?? [], docNames, views.data?.time ?? []);
  const reading = summarizeTime(views.data?.time ?? [], docNames);

  const summarize = async () => {
    setSummarizing(true);
    const r = await wrap(() => client.spaces.summarize(orgId, spaceId));
    setSummarizing(false);
    if (!r.ok) toast({ kind: "error", title: "Couldn't write the summary", description: r.error.message });
    space.reload();
  };
  const share = async () => {
    const r = await wrap(() => client.spaces.createLink(orgId, spaceId));
    if (!r.ok) {
      toast({ kind: "error", title: "Couldn't make a link", description: r.error.message });
      return;
    }
    setNewLink(spaceUrl(editorOrigin(appConfig(), target.name), r.data.token));
    links.reload();
  };
  const [adding, setAdding] = React.useState(false);
  const changeDocuments = async (change: { add?: string[]; remove?: string[] }) => {
    const next = nextSpaceDocuments(s.documents.map((d) => d.id), change, SPACE_LIMITS.documents);
    if (!next.ok) {
      toast({ kind: "error", title: "Couldn't change the documents", description: next.error });
      return false;
    }
    const r = await wrap(() => client.spaces.update(orgId, spaceId, { documentIds: next.documentIds }));
    if (!r.ok) {
      toast({ kind: "error", title: "Couldn't change the documents", description: r.error.code === "not_found" ? "You need to be able to share every document you put in a space." : r.error.message });
      return false;
    }
    space.reload();
    return true;
  };
  const savePrompt = async () => {
    const r = await wrap(() => client.spaces.update(orgId, spaceId, { assistantPrompt: (prompt ?? "").trim() || null }));
    if (!r.ok) toast({ kind: "error", title: "Couldn't save", description: r.error.message });
    else toast({ kind: "success", title: "Saved" });
    setPrompt(null);
    space.reload();
  };

  return (
    <div className="space-y-4">
      <header className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold" data-testid="space-title">
            {s.name}
          </h1>
          <p className="text-sm text-muted-foreground">
            {s.documents.length} document{s.documents.length === 1 ? "" : "s"}: {s.documents.map((d) => d.name).join(", ")}
          </p>
        </div>
        <Button variant="ghost" size="icon" aria-label="Delete the space" onClick={() => setDeleting(true)}>
          <Trash2 className="h-4 w-4" />
        </Button>
      </header>

      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-2 space-y-0">
          <div>
            <CardTitle className="text-base">Documents</CardTitle>
            <CardDescription>What visitors can read and ask about. You need to be able to share each one.</CardDescription>
          </div>
          <Button variant="outline" size="sm" disabled={s.documents.length >= SPACE_LIMITS.documents} onClick={() => setAdding(true)}>
            <Plus className="mr-1 h-4 w-4" /> Add documents…
          </Button>
        </CardHeader>
        <CardContent>
          <ul className="divide-y text-sm" aria-label="Documents in the space">
            {s.documents.map((d) => (
              <li key={d.id} className="flex items-center justify-between gap-2 py-1.5">
                <span className="truncate">{d.name}</span>
                <Button variant="ghost" size="sm" disabled={s.documents.length <= 1} aria-label={`Remove ${d.name} from the space`} onClick={() => void changeDocuments({ remove: [d.id] })}>
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Summary</CardTitle>
          <CardDescription>What visitors read first.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <p className="whitespace-pre-wrap">{s.summary ?? <span className="text-muted-foreground">No summary yet.</span>}</p>
          <Button variant="outline" size="sm" disabled={summarizing} onClick={() => void summarize()}>
            <Sparkles className="mr-1 h-4 w-4" /> {summarizing ? "Writing…" : s.summary ? "Write it again" : "Write a summary"}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">How the assistant answers</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <textarea className="w-full rounded-md border bg-background px-3 py-2 text-sm" rows={2} maxLength={2000} aria-label="How the assistant answers" value={prompt ?? s.assistantPrompt ?? ""} onChange={(e) => setPrompt(e.target.value)} placeholder="Answer briefly, for a prospective customer." />
          {prompt !== null && (
            <Button size="sm" onClick={() => void savePrompt()}>
              Save
            </Button>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Links</CardTitle>
          <CardDescription>Anyone with a link can read these documents and ask about them. Turn a link off to stop it.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          {newLink && (
            <div className="flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded-md border bg-muted/40 px-3 py-2 text-xs" data-testid="space-link">
                {newLink}
              </code>
              <CopyButton value={newLink} label="Copy link" />
            </div>
          )}
          <ul className="divide-y rounded-md border" aria-label="Links">
            {(links.data ?? []).map((l) => (
              <li key={l.id} className="flex items-center gap-3 px-3 py-2">
                <Link2 className="h-4 w-4 text-muted-foreground" />
                <span className="flex-1 text-xs text-muted-foreground">
                  made {new Date(l.createdAt).toLocaleString()}
                  {l.revokedAt ? " · turned off" : l.expiresAt ? ` · until ${new Date(l.expiresAt).toLocaleDateString()}` : ""}
                </span>
                {!l.revokedAt && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={async () => {
                      await wrap(() => client.spaces.revokeLink(orgId, spaceId, l.id));
                      links.reload();
                    }}
                  >
                    Turn off
                  </Button>
                )}
              </li>
            ))}
          </ul>
          <Button variant="outline" size="sm" onClick={() => void share()}>
            Make a link
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Visitors</CardTitle>
          <CardDescription>What people with a link opened, how long they read, and the pages answers to them cited. Their questions are not kept.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {reading.length > 0 && (
            <ul className="space-y-1 text-sm" aria-label="Time on each document" data-testid="space-reading">
              {reading.map((d) => (
                <li key={d.documentId}>
                  <span className="font-medium">{d.name}</span>: {duration(d.seconds)} by {d.readers} visitor{d.readers === 1 ? "" : "s"}
                  {d.topPages.length > 0 && <span className="text-xs text-muted-foreground"> · longest on {d.topPages.map((p) => `p. ${p.page} (${duration(p.seconds)})`).join(", ")}</span>}
                </li>
              ))}
            </ul>
          )}
          {visitors.length === 0 ? (
            <p className="text-sm text-muted-foreground">No visitors yet.</p>
          ) : (
            <ul className="space-y-3 text-sm" aria-label="Visitors">
              {visitors.map((v) => (
                <li key={v.visitorId} data-testid="space-visitor">
                  <div className="font-medium">{v.name}</div>
                  <div className="text-xs text-muted-foreground">
                    opened {v.opened}× · asked {v.asked}× · last {new Date(v.lastAt).toLocaleString()}
                  </div>
                  {v.viewed.length > 0 && <div className="text-xs">Read: {v.viewed.join(", ")}</div>}
                  {v.timeOn.length > 0 && <div className="text-xs">Time: {v.timeOn.join("; ")}</div>}
                  {v.cited.length > 0 && <div className="text-xs">Answers cited: {v.cited.join(", ")}</div>}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {adding && (
        <AddDocumentsDialog
          orgId={orgId}
          have={s.documents.map((d) => d.id)}
          room={SPACE_LIMITS.documents - s.documents.length}
          onClose={() => setAdding(false)}
          onAdd={async (ids) => {
            if (await changeDocuments({ add: ids })) setAdding(false);
          }}
        />
      )}
      <ConfirmDialog
        open={deleting}
        onOpenChange={(o) => !o && setDeleting(false)}
        title="Delete this space?"
        description="Every link to it stops working at once. The documents stay in your drive."
        resourceName={s.name}
        confirmLabel="Delete"
        onConfirm={async () => {
          await wrap(() => client.spaces.remove(orgId, spaceId));
          window.location.assign(`/orgs/${orgSlug}/spaces`);
        }}
      />
    </div>
  );
}

/**
 * Every space in the organization (PW-82), for owners and admins: who made each, and Close, which
 * stops every link at once. Changing a space stays with its creator (its documents are shared
 * under their access). Anyone else's request is a 404, and this section stays hidden.
 */
export function OrgSpaces({ orgId }: { orgId: string }) {
  const { client } = useSession();
  const { toast } = useToast();
  const all = useApiQuery(qk.allSpaces(orgId), () => wrap(async () => (await client.spaces.list(orgId, { all: true })).spaces));
  const [closing, setClosing] = React.useState<PublicSpace | null>(null);
  if (all.loading || all.error || !all.data) return null;
  return (
    <section className="space-y-2" aria-labelledby="org-spaces">
      <h2 id="org-spaces" className="text-base font-semibold">
        Every space in the organization
      </h2>
      <p className="text-sm text-muted-foreground">You see these because you manage this organization. Close one to stop all its links; its creator manages the rest.</p>
      {all.data.length === 0 ? (
        <p className="text-sm text-muted-foreground">None yet.</p>
      ) : (
        <ul className="divide-y rounded-md border text-sm" aria-label="Every space in the organization">
          {all.data.map((sp) => (
            <li key={sp.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
              <span className="min-w-0 flex-1 truncate font-medium">{sp.name}</span>
              <span className="text-muted-foreground">{sp.createdBy ?? "unknown"}</span>
              <span className="text-muted-foreground">
                {sp.documents.length} document{sp.documents.length === 1 ? "" : "s"}
              </span>
              <Button variant="ghost" size="sm" onClick={() => setClosing(sp)}>
                Close
              </Button>
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={closing !== null}
        onOpenChange={(o) => !o && setClosing(null)}
        title={`Close "${closing?.name ?? ""}"?`}
        description="Every link to it stops working at once. The documents stay in their drives."
        confirmLabel="Close the space"
        destructive
        onConfirm={async () => {
          if (!closing) return;
          const r = await wrap(() => client.spaces.remove(orgId, closing.id));
          if (!r.ok) toast({ kind: "error", title: "Couldn't close it", description: r.error.message });
          setClosing(null);
          all.reload();
        }}
      />
    </section>
  );
}

/** Pick documents from the drive to add to a space (PW-81): ones not in it yet, up to the room left. */
function AddDocumentsDialog({ orgId, have, room, onClose, onAdd }: { orgId: string; have: string[]; room: number; onClose: () => void; onAdd: (ids: string[]) => Promise<void> }) {
  const { client } = useSession();
  const docs = useApiQuery(qk.recentDocuments(orgId), () => wrap(async () => (await client.files.listDocuments(orgId, { limit: 100 })).documents));
  const [picked, setPicked] = React.useState<string[]>([]);
  const [busy, setBusy] = React.useState(false);
  const toggle = (id: string, on: boolean) => setPicked((cur) => (on ? [...cur, id].slice(0, room) : cur.filter((x) => x !== id)));
  const choices = (docs.data ?? []).filter((d) => !have.includes(d.id));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Add documents</DialogTitle>
          <DialogDescription>
            Up to {room} more. Anyone with a link to the space can read them.
          </DialogDescription>
        </DialogHeader>
        {docs.loading ? (
          <Skeleton className="h-20 w-full" />
        ) : choices.length === 0 ? (
          <p className="text-sm text-muted-foreground">Every recent document is already in this space.</p>
        ) : (
          <ul className="max-h-60 space-y-1 overflow-y-auto rounded-md border p-2 text-sm" aria-label="Documents to add">
            {choices.map((d) => (
              <li key={d.id}>
                <label className="flex items-center gap-2">
                  <Checkbox checked={picked.includes(d.id)} disabled={!picked.includes(d.id) && picked.length >= room} onCheckedChange={(v) => toggle(d.id, v === true)} aria-label={d.name} />
                  <span className="truncate">{d.name}</span>
                </label>
              </li>
            ))}
          </ul>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={busy || picked.length === 0}
            onClick={async () => {
              setBusy(true);
              await onAdd(picked);
              setBusy(false);
            }}
          >
            {busy ? "Adding…" : `Add ${picked.length || ""}`.trim()}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
