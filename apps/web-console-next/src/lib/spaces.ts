// The console's Spaces pages (PW10): a space's visitor address and what visitors did, in words.
import type { PublicSpaceView, PublicSpaceViewTime } from "@saas/contracts/spaces";

/** The page a visitor opens: the editor's /space/<token>. */
export function spaceUrl(editorOrigin: string, token: string): string {
  return new URL(`/space/${encodeURIComponent(token)}`, editorOrigin).toString();
}

export interface VisitorSummary {
  visitorId: string;
  name: string;
  opened: number;
  asked: number;
  /** Documents they opened, by name, in the order first opened. */
  viewed: string[];
  /** "Pricing.pdf p. 1", the pages answers to them cited. */
  cited: string[];
  /** Time on each document they read (PW-97): "Pricing.pdf 3m 10s, most on p. 2". */
  timeOn: string[];
  lastAt: string;
}

/** One row per visitor, most recent first; names fall back to "Visitor 1", "Visitor 2"… by first visit. */
export function summarizeVisitors(views: PublicSpaceView[], docNames: Record<string, string>, time: PublicSpaceViewTime[] = []): VisitorSummary[] {
  const byVisitor = new Map<string, VisitorSummary>();
  const ordered = [...views].sort((a, b) => a.at.localeCompare(b.at));
  for (const v of ordered) {
    let s = byVisitor.get(v.visitorId);
    if (!s) {
      s = { visitorId: v.visitorId, name: "", opened: 0, asked: 0, viewed: [], cited: [], timeOn: [], lastAt: v.at };
      byVisitor.set(v.visitorId, s);
    }
    if (v.visitorName) s.name = v.visitorName;
    s.lastAt = v.at;
    if (v.kind === "opened") s.opened++;
    if (v.kind === "viewed_document" && v.documentId) {
      const n = docNames[v.documentId] ?? "a removed document";
      if (!s.viewed.includes(n)) s.viewed.push(n);
    }
    if (v.kind === "asked") {
      s.asked++;
      for (const c of v.cited ?? []) {
        const label = `${docNames[c.documentId] ?? "a removed document"} p. ${c.page}`;
        if (!s.cited.includes(label)) s.cited.push(label);
      }
    }
  }
  for (const [visitorId, docs] of groupTime(time, (t) => t.visitorId)) {
    const s = byVisitor.get(visitorId);
    if (!s) continue;
    for (const [docId, pages] of groupTime(docs, (t) => t.documentId)) s.timeOn.push(timeLabel(docNames[docId] ?? "a removed document", pages));
  }
  let i = 0;
  for (const s of byVisitor.values()) {
    i++;
    if (!s.name) s.name = `Visitor ${i}`;
  }
  return [...byVisitor.values()].sort((a, b) => b.lastAt.localeCompare(a.lastAt));
}

/**
 * A space's documents after adding or removing some (PW-81): order kept, new ones appended, no
 * repeats, at most `max`. Null when the result would leave the space empty (a space holds 1 to
 * `max` documents) or would go over `max`; the caller says why.
 */
export function nextSpaceDocuments(current: string[], change: { add?: string[]; remove?: string[] }, max: number): { ok: true; documentIds: string[] } | { ok: false; error: string } {
  const removed = new Set(change.remove ?? []);
  const next = current.filter((id) => !removed.has(id));
  for (const id of change.add ?? []) if (!next.includes(id)) next.push(id);
  if (next.length === 0) return { ok: false, error: "A space keeps at least one document. Delete the space instead." };
  if (next.length > max) return { ok: false, error: `A space holds at most ${max} documents.` };
  return { ok: true, documentIds: next };
}

/** Seconds as "45s", "3m 10s" or "1h 5m" (PW-97). */
export function duration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m${seconds % 60 ? ` ${seconds % 60}s` : ""}`;
  const m = Math.floor((seconds % 3600) / 60);
  return `${Math.floor(seconds / 3600)}h${m ? ` ${m}m` : ""}`;
}

export interface DocumentTime {
  documentId: string;
  name: string;
  seconds: number;
  readers: number;
  /** The pages read longest, at most three: [{ page, seconds }]. */
  topPages: Array<{ page: number; seconds: number }>;
}

/** Time on each document across visitors (PW-97), longest first. */
export function summarizeTime(time: PublicSpaceViewTime[], docNames: Record<string, string>): DocumentTime[] {
  return [...groupTime(time, (t) => t.documentId)]
    .map(([documentId, rows]) => {
      const byPage = new Map<number, number>();
      for (const r of rows) byPage.set(r.page, (byPage.get(r.page) ?? 0) + r.seconds);
      return {
        documentId,
        name: docNames[documentId] ?? "a removed document",
        seconds: rows.reduce((n, r) => n + r.seconds, 0),
        readers: new Set(rows.map((r) => r.visitorId)).size,
        topPages: [...byPage].filter(([page]) => page > 0).map(([page, seconds]) => ({ page, seconds })).sort((a, b) => b.seconds - a.seconds || a.page - b.page).slice(0, 3),
      };
    })
    .sort((a, b) => b.seconds - a.seconds);
}

function groupTime<K>(rows: PublicSpaceViewTime[], key: (t: PublicSpaceViewTime) => K): Map<K, PublicSpaceViewTime[]> {
  const out = new Map<K, PublicSpaceViewTime[]>();
  for (const r of rows) out.set(key(r), [...(out.get(key(r)) ?? []), r]);
  return out;
}

function timeLabel(name: string, pages: PublicSpaceViewTime[]): string {
  const total = pages.reduce((n, p) => n + p.seconds, 0);
  // Page 0 is the document as a whole; name a page only when pages were reported.
  const paged = pages.filter((p) => p.page > 0).sort((a, b) => b.seconds - a.seconds || a.page - b.page);
  if (!paged.length) return `${name} ${duration(total)}`;
  return paged.length > 1 ? `${name} ${duration(total)}, most on p. ${paged[0]!.page}` : `${name} ${duration(total)} on p. ${paged[0]!.page}`;
}
