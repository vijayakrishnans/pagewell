"use client";

import * as React from "react";
import type { PublicDocument } from "@saas/contracts/files";
import type { PublicReviewRequest } from "@saas/contracts/review";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/ui/toast";
import { useSession } from "@/lib/session";
import { wrap } from "@/lib/api";
import { MAX_REVIEWERS, reviewRequestFromForm } from "@/lib/review";

const DECISION: Record<string, string> = { approved: "approved", changes_requested: "asked for changes" };

/**
 * Ask people to review a document (PW-80). Each reviewer is shared the document as a commenter
 * and emailed; they answer approve or request changes. The dialog also lists this document's
 * requests, with each reviewer's answer, and cancels an open one.
 */
export function RequestReviewDialog({ orgId, doc, onClose }: { orgId: string; doc: PublicDocument; onClose: () => void }) {
  const { client } = useSession();
  const { toast } = useToast();
  const [reviewers, setReviewers] = React.useState("");
  const [message, setMessage] = React.useState("");
  const [dueDate, setDueDate] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [requests, setRequests] = React.useState<PublicReviewRequest[] | null>(null);

  const load = React.useCallback(async () => {
    const r = await wrap(() => client.review.listRequests(orgId, doc.id));
    setRequests(r.ok ? r.data.requests : []);
  }, [client, orgId, doc.id]);
  React.useEffect(() => void load(), [load]);

  const send = async () => {
    const built = reviewRequestFromForm({ reviewers, message, dueDate });
    if (!built.ok) {
      setError(built.error);
      return;
    }
    setBusy(true);
    const r = await wrap(() => client.review.requestReview(orgId, doc.id, built.request, { idempotencyKey: crypto.randomUUID() }));
    setBusy(false);
    if (!r.ok) {
      setError(r.error.code === "not_found" ? "You need to be able to share this document to ask for a review." : r.error.message);
      return;
    }
    toast({ kind: "success", title: "Review requested", description: `${built.request.reviewers.length} reviewer${built.request.reviewers.length === 1 ? "" : "s"} emailed.` });
    setReviewers("");
    setMessage("");
    setDueDate("");
    setError(null);
    void load();
  };

  const cancel = async (id: string) => {
    const r = await wrap(() => client.review.cancelRequest(orgId, id));
    if (!r.ok) toast({ kind: "error", title: "Couldn't cancel", description: r.error.message });
    void load();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Request review</DialogTitle>
          <DialogDescription className="truncate">{doc.name}</DialogDescription>
        </DialogHeader>

        {requests && requests.length > 0 && (
          <ul className="max-h-48 space-y-2 overflow-y-auto text-sm" data-testid="review-requests">
            {requests.map((r) => (
              <li key={r.id} className="rounded-md border p-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">
                    v{r.version} · {r.status}
                    {r.dueAt ? ` · due ${new Date(r.dueAt).toLocaleDateString()}` : ""}
                  </span>
                  {r.status === "open" && (
                    <Button variant="ghost" size="sm" onClick={() => void cancel(r.id)}>
                      Cancel
                    </Button>
                  )}
                </div>
                <ul className="mt-1 space-y-0.5">
                  {r.reviewers.map((v) => (
                    <li key={v.email} className="flex justify-between gap-2">
                      <span className="truncate">{v.email}</span>
                      <span className="shrink-0 text-muted-foreground">{v.decision ? DECISION[v.decision] : "waiting"}</span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}

        <div className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="review-reviewers">Reviewers</Label>
            <textarea
              id="review-reviewers"
              className="min-h-20 w-full rounded-md border bg-background px-3 py-2 text-sm"
              placeholder="ana@example.com, ben@example.com"
              value={reviewers}
              onChange={(e) => setReviewers(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">Up to {MAX_REVIEWERS} email addresses. Each can open the document and comment.</p>
          </div>
          <div className="space-y-1">
            <Label htmlFor="review-message">Message (optional)</Label>
            <Input id="review-message" value={message} maxLength={1000} onChange={(e) => setMessage(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="review-due">Due (optional)</Label>
            <Input id="review-due" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          </div>
          {error && (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          <Button onClick={() => void send()} disabled={busy}>
            {busy ? "Sending…" : "Send request"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
