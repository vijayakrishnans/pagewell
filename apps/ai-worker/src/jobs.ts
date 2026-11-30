// Stored text for Ask (PW-67): a document never opened in the editor has no text, so Ask asks the
// jobs service, as the person asking, for a `text` job with store: the pdf-runner extracts the
// text and the jobs service keeps it on the version. The drive takes stored text only from
// someone who may write the document, so a reader's request extracts nothing for others.
import type { Env } from "./env.js";

export interface JobsActor {
  subjectId: string;
  subjectType: string;
  email: string | null;
}

/** A requestText for AskDeps: starts the job; true when the jobs service took it (202). */
export function textRequester(env: Env, orgPublic: string, actor: JobsActor, requestId: string): ((docId: string, version: number) => Promise<boolean>) | undefined {
  const jobs = env.JOBS_WORKER;
  if (!jobs) return undefined;
  return async (docId, version) => {
    const headers = new Headers({ "content-type": "application/json", "x-request-id": requestId, "x-actor-subject-id": actor.subjectId, "x-actor-subject-type": actor.subjectType });
    if (actor.email) headers.set("x-actor-email", actor.email);
    const res = await jobs.fetch(`https://jobs.internal/v1/organizations/${orgPublic}/jobs`, {
      method: "POST",
      headers,
      body: JSON.stringify({ operation: "text", documentIds: [docId], version, options: { store: true } }),
    });
    return res.status === 202;
  };
}
