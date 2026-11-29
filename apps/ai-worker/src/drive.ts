import type { Env } from "./env.js";

// The drive, as the person asking. Whether they may read a document is files-worker's answer
// (404 otherwise), exactly as in the console; the text is the version's stored page text.

export interface Person {
  subjectId: string;
  subjectType: string;
  email: string | null;
}

export interface DriveDoc {
  id: string;
  name: string;
  currentVersion: number;
  deletedAt: string | null;
}

export class DriveError extends Error {
  constructor(readonly status: number) {
    super(`drive ${status}`);
  }
}

export interface Drive {
  document(docId: string): Promise<DriveDoc | null>;
  /** The org's recent documents, or null when the person may not list the org's drive (a guest). */
  recent(limit: number): Promise<DriveDoc[] | null>;
  /** The person's access to a document (null: none). */
  access(docId: string): Promise<{ actions: string[] } | null>;
  /** The current version's bytes, passed through (for a space's visitors, PW10). */
  content(docId: string): Promise<Response>;
  /** A version's page text, or null when none is stored. */
  text(docId: string, version: number): Promise<Array<{ page: number; text: string }> | null>;
}

export function driveFor(env: Env, orgPublic: string, person: Person, requestId: string): Drive {
  const call = async (path: string) => {
    if (!env.FILES_WORKER) throw new DriveError(503);
    const headers = new Headers({ "x-request-id": requestId, "x-actor-subject-id": person.subjectId, "x-actor-subject-type": person.subjectType });
    if (person.email) headers.set("x-actor-email", person.email);
    return env.FILES_WORKER.fetch(`https://files.internal/v1/organizations/${orgPublic}${path}`, { headers });
  };
  return {
    async document(docId) {
      const res = await call(`/documents/${docId}`);
      if (res.status === 404) return null;
      if (!res.ok) throw new DriveError(res.status);
      return ((await res.json()) as { data: { document: DriveDoc } }).data.document;
    },
    async recent(limit) {
      const res = await call(`/documents?limit=${limit}`);
      if (res.status === 404) return null;
      if (!res.ok) throw new DriveError(res.status);
      return ((await res.json()) as { data: { documents: DriveDoc[] } }).data.documents;
    },
    async access(docId) {
      const res = await call(`/documents/${docId}/access`);
      if (res.status === 404) return null;
      if (!res.ok) throw new DriveError(res.status);
      return ((await res.json()) as { data: { access: { actions: string[] } } }).data.access;
    },
    async content(docId) {
      return call(`/documents/${docId}/content`);
    },
    async text(docId, version) {
      const res = await call(`/documents/${docId}/versions/${version}/text`);
      if (res.status === 404) return null;
      if (!res.ok) throw new DriveError(res.status);
      const body = (await res.json()) as { pages?: Array<{ page?: unknown; text?: unknown }> };
      if (!Array.isArray(body?.pages)) return null;
      return body.pages
        .map((p, i) => ({ page: Number.isInteger(p?.page) && (p.page as number) > 0 ? (p.page as number) : i + 1, text: typeof p?.text === "string" ? p.text : "" }))
        .filter((p) => p.text.trim().length > 0);
    },
  };
}
