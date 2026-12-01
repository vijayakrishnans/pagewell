// Ask from the console's drive (PW-83): the answer's [n] markers, matched to their citations.
import type { Citation } from "@saas/contracts/ai";

export type AnswerPart = { text: string } | { n: number; citation: Citation };

/** The answer as text and citation markers, in order; a marker with no citation stays as text. */
export function answerParts(answer: string, citations: Citation[]): AnswerPart[] {
  const byN = new Map(citations.map((c) => [c.n, c]));
  const parts: AnswerPart[] = [];
  let last = 0;
  for (const m of answer.matchAll(/\[(\d{1,3})\]/g)) {
    const c = byN.get(Number(m[1]));
    if (!c) continue;
    if (m.index! > last) parts.push({ text: answer.slice(last, m.index) });
    parts.push({ n: c.n, citation: c });
    last = m.index! + m[0].length;
  }
  if (last < answer.length) parts.push({ text: answer.slice(last) });
  return parts;
}

/** Which documents to ask about: this folder's (up to 20), or the asker's recent ones (null). */
export function askScope(folderDocIds: string[], scope: "folder" | "recent"): string[] | null {
  if (scope === "recent" || folderDocIds.length === 0) return null;
  return folderDocIds.slice(0, 20);
}

/** The answer so far without its [n] markers, including one still being written (PW-96). */
export function withoutMarkers(text: string): string {
  return text.replace(/\s*\[\d*\]?$/, "").replace(/\s*\[\d+\]/g, "");
}
