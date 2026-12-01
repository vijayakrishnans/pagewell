"use client";

import * as React from "react";
import { MessageCircleQuestion } from "lucide-react";
import type { AskResponse } from "@saas/contracts/ai";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useSession } from "@/lib/session";
import { wrap } from "@/lib/api";
import { answerParts, askScope, withoutMarkers } from "@/lib/ask";
import { useOpenInEditor } from "./open-in-editor";

/**
 * Ask from the drive (PW-83): a question about this folder's documents or the person's recent ones,
 * answered only from them, with a citation (document and page) for each claim. A citation opens
 * the document in the editor. Same rules as Ask in the editor: only documents the person may read,
 * and the organization's daily questions.
 */
export function AskDrive({ orgId, folderDocIds }: { orgId: string; folderDocIds: string[] }) {
  const { client } = useSession();
  const openInEditor = useOpenInEditor(orgId);
  const [open, setOpen] = React.useState(false);
  const [question, setQuestion] = React.useState("");
  const [scope, setScope] = React.useState<"folder" | "recent">(folderDocIds.length ? "folder" : "recent");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<AskResponse | null>(null);
  // The answer so far while it streams in (PW-96); the cited answer replaces it.
  const [live, setLive] = React.useState<string | null>(null);

  const ask = async () => {
    const q = question.trim();
    if (!q) return;
    setBusy(true);
    setError(null);
    const ids = askScope(folderDocIds, scope);
    setResult(null);
    setLive("");
    const r = await wrap(() => client.ai.askStream(orgId, ids ? { question: q, documentIds: ids } : { question: q }, (soFar) => setLive(soFar)));
    setBusy(false);
    setLive(null);
    if (!r.ok) {
      setError(r.error.code === "quota_exceeded" ? "Your organization has used today's questions." : r.error.code === "ai_unavailable" ? "The assistant isn't available right now; try again shortly." : r.error.message);
      return;
    }
    setResult(r.data);
  };

  if (!open) {
    return (
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <MessageCircleQuestion className="mr-1.5 h-4 w-4" /> Ask your documents
      </Button>
    );
  }
  return (
    <Card data-testid="ask-drive">
      <CardHeader>
        <CardTitle className="text-base">Ask your documents</CardTitle>
        <CardDescription>Answers come only from the documents, with the page each claim is on.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            void ask();
          }}
        >
          <textarea
            className="min-h-16 w-full rounded-md border bg-background px-3 py-2"
            aria-label="Your question"
            maxLength={1000}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="What are the payment terms?"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <fieldset className="flex items-center gap-3 text-muted-foreground">
              <legend className="sr-only">Which documents</legend>
              <label className="flex items-center gap-1">
                <input type="radio" name="ask-scope" checked={scope === "folder"} disabled={folderDocIds.length === 0} onChange={() => setScope("folder")} />
                This folder{folderDocIds.length > 20 ? " (first 20)" : ""}
              </label>
              <label className="flex items-center gap-1">
                <input type="radio" name="ask-scope" checked={scope === "recent"} onChange={() => setScope("recent")} />
                My recent documents
              </label>
            </fieldset>
            <div className="flex gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
                Close
              </Button>
              <Button type="submit" size="sm" disabled={busy || !question.trim()}>
                {busy ? "Reading…" : "Ask"}
              </Button>
            </div>
          </div>
        </form>
        {error && (
          <p className="text-destructive" role="alert">
            {error}
          </p>
        )}
        {live !== null && !result && (
          <p className="whitespace-pre-wrap leading-relaxed text-muted-foreground" aria-busy="true" data-testid="ask-live">
            {withoutMarkers(live)}
          </p>
        )}
        {result && (
          <div className="space-y-2" data-testid="ask-answer">
            <p className="whitespace-pre-wrap leading-relaxed">
              {answerParts(result.answer, result.citations).map((p, i) =>
                "text" in p ? (
                  <React.Fragment key={i}>{p.text}</React.Fragment>
                ) : (
                  <sup key={i}>
                    <a href={`#cite-${p.n}`} className="text-primary hover:underline">
                      [{p.n}]
                    </a>
                  </sup>
                ),
              )}
            </p>
            {result.citations.length > 0 && (
              <ol className="space-y-1 border-t pt-2">
                {result.citations.map((c) => (
                  <li key={c.n} id={`cite-${c.n}`} className="text-muted-foreground">
                    [{c.n}]{" "}
                    <button type="button" className="font-medium text-foreground hover:underline disabled:no-underline" disabled={!openInEditor} onClick={() => openInEditor?.(c.documentId)}>
                      {c.documentName}
                    </button>
                    , page {c.page}: “{c.quote}”
                  </li>
                ))}
              </ol>
            )}
            {result.withoutText.length > 0 && (
              <p className="text-muted-foreground">
                Still reading {result.withoutText.length} document{result.withoutText.length === 1 ? "" : "s"} ({result.withoutText.map((d) => d.documentName).join(", ")}); ask again in a minute.
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              {result.usage.asksDailyLimit === null ? `${result.usage.asksToday} questions today` : `${result.usage.asksToday} of ${result.usage.asksDailyLimit} questions today`}
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
