/**
 * Text on upload (PW-73). A document uploaded through the console, the API or MCP has no stored
 * text until someone opens it in the editor, so Ask could not read it for anyone who may not write
 * (PW-67 starts the extraction only for an asker who may). After a successful upload or new
 * version, the edge starts a stored-text job as the uploader, who may write: the pdf-runner
 * extracts the text and the jobs service keeps it on the version. It runs after the response
 * (waitUntil) and never changes it. Editor tokens are skipped: the editor stores its own text.
 */
import type { Env } from "./env.js";

const UPLOAD = /^\/v1\/organizations\/([^/]+)\/documents$/;
const NEW_VERSION = /^\/v1\/organizations\/([^/]+)\/documents\/(doc_[0-9a-f]{32})\/versions$/;

export interface Uploader {
  subjectId: string;
  subjectType: string;
  email?: string | null;
  scope?: unknown;
}

/** The document and version a successful upload made, from its path and response; null otherwise. */
export async function uploaded(method: string, pathname: string, res: Response): Promise<{ org: string; docId: string; version: number } | null> {
  if (method !== "POST" || res.status !== 201) return null;
  const up = pathname.match(UPLOAD);
  const ver = up ? null : pathname.match(NEW_VERSION);
  if (!up && !ver) return null;
  try {
    const body = (await res.clone().json()) as { data?: { document?: { id?: string; currentVersion?: number }; version?: { version?: number } } };
    if (up) {
      const d = body.data?.document;
      return d?.id && Number.isInteger(d.currentVersion) ? { org: up[1]!, docId: d.id, version: d.currentVersion! } : null;
    }
    const v = body.data?.version?.version;
    return Number.isInteger(v) ? { org: ver![1]!, docId: ver![2]!, version: v! } : null;
  } catch {
    return null;
  }
}

/** Start the stored-text job as the uploader; failures are only logged (Ask retries later). */
export async function startTextJob(env: Env, who: Uploader, made: { org: string; docId: string; version: number }, requestId: string): Promise<void> {
  if (!env.JOBS_WORKER || who.scope) return;
  const headers = new Headers({ "content-type": "application/json", "x-request-id": requestId, "x-actor-subject-id": who.subjectId, "x-actor-subject-type": who.subjectType });
  if (who.email) headers.set("x-actor-email", who.email);
  try {
    const res = await env.JOBS_WORKER.fetch(`https://jobs.internal/v1/organizations/${made.org}/jobs`, {
      method: "POST",
      headers,
      body: JSON.stringify({ operation: "text", documentIds: [made.docId], version: made.version, options: { store: true } }),
    });
    if (res.status !== 202) console.warn(JSON.stringify({ level: "warn", msg: "text_on_upload.not_started", status: res.status, requestId }));
  } catch {
    console.warn(JSON.stringify({ level: "warn", msg: "text_on_upload.unreachable", requestId }));
  }
}
