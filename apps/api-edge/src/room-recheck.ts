/**
 * Live rooms after a sharing change (PW-74). A DocRoom re-checks who may stay every five minutes
 * (PW-64); when sharing changes on one document through the drive (a grant added, changed or
 * removed, the document moved or trashed), the edge asks that document's room to re-check now, so
 * a revoked person leaves at once. It runs after the response (waitUntil) and never changes it.
 * Org-wide changes (a member removed, a folder grant revoked) still wait for the room's round.
 */
import type { Env } from "./env.js";

const SHARING_CHANGE = /^\/v1\/organizations\/([^/]+)\/documents\/(doc_[0-9a-f]{32})(?:\/grants(?:\/[^/]+)?)?$/;
const MUTATING = new Set(["POST", "PATCH", "DELETE"]);

/** The org and document whose room should re-check, if this request changed who may read it. */
export function sharingChanged(method: string, pathname: string, status: number): { org: string; docId: string } | null {
  if (!MUTATING.has(method) || status < 200 || status >= 300) return null;
  const m = pathname.match(SHARING_CHANGE);
  return m ? { org: m[1]!, docId: m[2]! } : null;
}

export async function recheckRoom(env: Env, who: { subjectId: string; subjectType: string }, at: { org: string; docId: string }, requestId: string): Promise<void> {
  if (!env.REVIEW_WORKER) return;
  try {
    await env.REVIEW_WORKER.fetch(`https://review.internal/v1/organizations/${at.org}/internal/documents/${at.docId}/room/recheck`, {
      method: "POST",
      headers: { "x-request-id": requestId, "x-actor-subject-id": who.subjectId, "x-actor-subject-type": who.subjectType },
    });
  } catch {
    console.warn(JSON.stringify({ level: "warn", msg: "room_recheck.unreachable", requestId }));
  }
}
