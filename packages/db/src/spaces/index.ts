import { executeBatch, type SqlExecutor } from "../d1/executor.js";

// Pagewell Spaces-lite (PW10): spaces, their documents, share links and visitors' views. Every
// read and write is scoped by org; links are found by their token's hash only.

export interface Space {
  id: string;
  orgId: string;
  name: string;
  assistantPrompt: string | null;
  summary: string | null;
  summaryAt: Date | null;
  createdBy: string;
  createdByEmail: string | null;
  createdAt: Date;
  updatedAt: Date;
  docIds: string[];
}

export interface SpaceLink {
  id: string;
  spaceId: string;
  createdAt: Date;
  expiresAt: Date | null;
  revokedAt: Date | null;
}

export interface SpaceView {
  id: string;
  linkId: string;
  visitorId: string;
  visitorName: string | null;
  kind: "opened" | "viewed_document" | "asked";
  docId: string | null;
  detail: Record<string, unknown> | null;
  at: Date;
}

export interface SpacesRepository {
  create(s: { id: string; orgId: string; name: string; assistantPrompt: string | null; createdBy: string; createdByEmail: string | null; docIds: string[]; now: Date }): Promise<Space>;
  get(orgId: string, spaceId: string): Promise<Space | null>;
  listByCreator(orgId: string, createdBy: string): Promise<Space[]>;
  /** Every live space in the org, newest first: an admin's oversight list (PW-82). */
  listByOrg(orgId: string): Promise<Space[]>;
  update(orgId: string, spaceId: string, patch: { name?: string; assistantPrompt?: string | null; docIds?: string[]; summary?: string | null }, now: Date): Promise<Space | null>;
  remove(orgId: string, spaceId: string, now: Date): Promise<boolean>;
  createLink(l: { id: string; orgId: string; spaceId: string; tokenHash: string; createdBy: string; now: Date; expiresAt: Date | null }): Promise<SpaceLink>;
  links(orgId: string, spaceId: string): Promise<SpaceLink[]>;
  revokeLink(orgId: string, spaceId: string, linkId: string, now: Date): Promise<boolean>;
  /** A live link's space (not revoked, not expired, space not deleted), by the token's hash. */
  byToken(tokenHash: string, now: Date): Promise<{ link: SpaceLink; space: Space } | null>;
  addView(v: Omit<SpaceView, "at"> & { orgId: string; spaceId: string; at: Date }): Promise<void>;
  views(orgId: string, spaceId: string, limit: number): Promise<SpaceView[]>;
  /** Add seconds a visitor spent on pages of a document (PW-97). */
  addViewTime(v: { orgId: string; spaceId: string; visitorId: string; visitorName: string | null; docId: string; pages: Array<{ page: number; seconds: number }>; at: Date }): Promise<void>;
  /** Time on each page, per visitor and document (PW-97). */
  viewTime(orgId: string, spaceId: string): Promise<Array<{ visitorId: string; visitorName: string | null; docId: string; page: number; seconds: number; updatedAt: Date }>>;
    /** Visitor questions this space answered since `since`. */
  askedSince(orgId: string, spaceId: string, since: Date): Promise<number>;
}

type Row = Record<string, unknown>;
const date = (v: unknown) => (v === null || v === undefined ? null : new Date(String(v)));

export function createSpacesRepository(executor: SqlExecutor): SpacesRepository {
  const rows = async (text: string, params: unknown[]) => (await executor.execute(text, params)).rows as Row[];
  const docsOf = async (orgId: string, spaceId: string) => (await rows(`SELECT doc_id FROM spaces_items WHERE org_id = $1 AND space_id = $2 ORDER BY position`, [orgId, spaceId])).map((r) => String(r.doc_id));
  const map = async (r: Row): Promise<Space> => ({
    id: String(r.id),
    orgId: String(r.org_id),
    name: String(r.name),
    assistantPrompt: r.assistant_prompt === null ? null : String(r.assistant_prompt),
    summary: r.summary === null ? null : String(r.summary),
    summaryAt: date(r.summary_at),
    createdBy: String(r.created_by),
    createdByEmail: r.created_by_email === null ? null : String(r.created_by_email),
    createdAt: new Date(String(r.created_at)),
    updatedAt: new Date(String(r.updated_at)),
    docIds: await docsOf(String(r.org_id), String(r.id)),
  });
  const mapLink = (r: Row): SpaceLink => ({ id: String(r.id), spaceId: String(r.space_id), createdAt: new Date(String(r.created_at)), expiresAt: date(r.expires_at), revokedAt: date(r.revoked_at) });
  const itemStatements = (orgId: string, spaceId: string, docIds: string[]) => [
    { text: `DELETE FROM spaces_items WHERE org_id = $1 AND space_id = $2`, params: [orgId, spaceId] as unknown[] },
    ...docIds.map((d, i) => ({ text: `INSERT INTO spaces_items (org_id, space_id, doc_id, position) VALUES ($1, $2, $3, $4)`, params: [orgId, spaceId, d, i] as unknown[] })),
  ];

  const repo: SpacesRepository = {
    async create(s) {
      await executeBatch(executor, [
        {
          text: `INSERT INTO spaces_spaces (id, org_id, name, assistant_prompt, created_by, created_by_email, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $7)`,
          params: [s.id, s.orgId, s.name, s.assistantPrompt, s.createdBy, s.createdByEmail, s.now.toISOString()],
        },
        ...itemStatements(s.orgId, s.id, s.docIds),
      ]);
      return (await repo.get(s.orgId, s.id))!;
    },
    async get(orgId, spaceId) {
      const r = (await rows(`SELECT * FROM spaces_spaces WHERE org_id = $1 AND id = $2 AND deleted_at IS NULL`, [orgId, spaceId]))[0];
      return r ? map(r) : null;
    },
    async listByCreator(orgId, createdBy) {
      return Promise.all((await rows(`SELECT * FROM spaces_spaces WHERE org_id = $1 AND created_by = $2 AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 200`, [orgId, createdBy])).map(map));
    },
    async listByOrg(orgId) {
      return Promise.all((await rows(`SELECT * FROM spaces_spaces WHERE org_id = $1 AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 200`, [orgId])).map(map));
    },
    async update(orgId, spaceId, patch, now) {
      const current = await repo.get(orgId, spaceId);
      if (!current) return null;
      const statements = [
        {
          text: `UPDATE spaces_spaces SET name = $3, assistant_prompt = $4, summary = $5, summary_at = $6, updated_at = $7 WHERE org_id = $1 AND id = $2`,
          params: [
            orgId,
            spaceId,
            patch.name ?? current.name,
            patch.assistantPrompt !== undefined ? patch.assistantPrompt : current.assistantPrompt,
            // Changing the documents makes the old summary wrong.
            patch.summary !== undefined ? patch.summary : patch.docIds ? null : current.summary,
            patch.summary !== undefined ? (patch.summary === null ? null : now.toISOString()) : patch.docIds ? null : (current.summaryAt?.toISOString() ?? null),
            now.toISOString(),
          ] as unknown[],
        },
        ...(patch.docIds ? itemStatements(orgId, spaceId, patch.docIds) : []),
      ];
      await executeBatch(executor, statements);
      return repo.get(orgId, spaceId);
    },
    async remove(orgId, spaceId, now) {
      const r = await rows(`UPDATE spaces_spaces SET deleted_at = $3 WHERE org_id = $1 AND id = $2 AND deleted_at IS NULL RETURNING id`, [orgId, spaceId, now.toISOString()]);
      if (r.length) await rows(`UPDATE spaces_links SET revoked_at = $3 WHERE org_id = $1 AND space_id = $2 AND revoked_at IS NULL`, [orgId, spaceId, now.toISOString()]);
      return r.length === 1;
    },
    async createLink(l) {
      await rows(`INSERT INTO spaces_links (id, org_id, space_id, token_hash, created_by, created_at, expires_at) VALUES ($1, $2, $3, $4, $5, $6, $7)`, [
        l.id,
        l.orgId,
        l.spaceId,
        l.tokenHash,
        l.createdBy,
        l.now.toISOString(),
        l.expiresAt?.toISOString() ?? null,
      ]);
      return { id: l.id, spaceId: l.spaceId, createdAt: l.now, expiresAt: l.expiresAt, revokedAt: null };
    },
    async links(orgId, spaceId) {
      return (await rows(`SELECT * FROM spaces_links WHERE org_id = $1 AND space_id = $2 ORDER BY created_at DESC`, [orgId, spaceId])).map(mapLink);
    },
    async revokeLink(orgId, spaceId, linkId, now) {
      return (await rows(`UPDATE spaces_links SET revoked_at = $4 WHERE org_id = $1 AND space_id = $2 AND id = $3 AND revoked_at IS NULL RETURNING id`, [orgId, spaceId, linkId, now.toISOString()])).length === 1;
    },
    async byToken(tokenHash, now) {
      const r = (
        await rows(
          `SELECT l.* FROM spaces_links l JOIN spaces_spaces s ON s.id = l.space_id AND s.org_id = l.org_id
            WHERE l.token_hash = $1 AND l.revoked_at IS NULL AND (l.expires_at IS NULL OR l.expires_at > $2) AND s.deleted_at IS NULL`,
          [tokenHash, now.toISOString()],
        )
      )[0];
      if (!r) return null;
      const space = await repo.get(String(r.org_id), String(r.space_id));
      return space ? { link: mapLink(r), space } : null;
    },
    async addView(v) {
      await rows(`INSERT INTO spaces_views (id, org_id, space_id, link_id, visitor_id, visitor_name, kind, doc_id, detail_json, at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`, [
        v.id,
        v.orgId,
        v.spaceId,
        v.linkId,
        v.visitorId,
        v.visitorName,
        v.kind,
        v.docId,
        v.detail ? JSON.stringify(v.detail) : null,
        v.at.toISOString(),
      ]);
    },
    async askedSince(orgId, spaceId, since) {
      const r = await rows(`SELECT COUNT(*) AS n FROM spaces_views WHERE org_id = $1 AND space_id = $2 AND kind = 'asked' AND at >= $3`, [orgId, spaceId, since.toISOString()]);
      return Number(r[0]?.n ?? 0);
    },
    async addViewTime(v) {
      for (const p of v.pages) {
        await rows(
          `INSERT INTO spaces_view_time (org_id, space_id, visitor_id, visitor_name, doc_id, page, seconds, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           ON CONFLICT (space_id, visitor_id, doc_id, page) DO UPDATE SET seconds = seconds + excluded.seconds, visitor_name = COALESCE(excluded.visitor_name, visitor_name), updated_at = excluded.updated_at`,
          [v.orgId, v.spaceId, v.visitorId, v.visitorName, v.docId, p.page, p.seconds, v.at.toISOString()],
        );
      }
    },
    async viewTime(orgId, spaceId) {
      return (await rows(`SELECT * FROM spaces_view_time WHERE org_id = $1 AND space_id = $2 ORDER BY doc_id, page, visitor_id LIMIT 5000`, [orgId, spaceId])).map((r) => ({
        visitorId: String(r.visitor_id),
        visitorName: r.visitor_name === null ? null : String(r.visitor_name),
        docId: String(r.doc_id),
        page: Number(r.page),
        seconds: Number(r.seconds),
        updatedAt: new Date(String(r.updated_at)),
      }));
    },
    async views(orgId, spaceId, limit) {
      return (await rows(`SELECT * FROM spaces_views WHERE org_id = $1 AND space_id = $2 ORDER BY at DESC, id DESC LIMIT $3`, [orgId, spaceId, limit])).map((r) => ({
        id: String(r.id),
        linkId: String(r.link_id),
        visitorId: String(r.visitor_id),
        visitorName: r.visitor_name === null ? null : String(r.visitor_name),
        kind: r.kind as SpaceView["kind"],
        docId: r.doc_id === null ? null : String(r.doc_id),
        detail: typeof r.detail_json === "string" ? (JSON.parse(r.detail_json) as Record<string, unknown>) : null,
        at: new Date(String(r.at)),
      }));
    },
  };
  return repo;
}
