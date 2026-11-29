// The console's Spaces pages (PW10): a space's visitor address and what visitors did, in words.
import type { PublicSpaceView } from "@saas/contracts/spaces";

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
  lastAt: string;
}

/** One row per visitor, most recent first; names fall back to "Visitor 1", "Visitor 2"… by first visit. */
export function summarizeVisitors(views: PublicSpaceView[], docNames: Record<string, string>): VisitorSummary[] {
  const byVisitor = new Map<string, VisitorSummary>();
  const ordered = [...views].sort((a, b) => a.at.localeCompare(b.at));
  for (const v of ordered) {
    let s = byVisitor.get(v.visitorId);
    if (!s) {
      s = { visitorId: v.visitorId, name: "", opened: 0, asked: 0, viewed: [], cited: [], lastAt: v.at };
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
  let i = 0;
  for (const s of byVisitor.values()) {
    i++;
    if (!s.name) s.name = `Visitor ${i}`;
  }
  return [...byVisitor.values()].sort((a, b) => b.lastAt.localeCompare(a.lastAt));
}
