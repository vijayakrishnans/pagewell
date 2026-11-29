import { executeBatch, type SqlExecutor } from "../d1/executor.js";

// Pagewell chat with documents (PW8): the search index. Writes replace a version's chunks in
// one batch; reads return the chunks of exactly the (document, version) pairs asked for, which
// the caller has already checked the person may read.

export interface IndexState {
  status: "indexed" | "no_text";
  chunks: number;
  truncated: boolean;
  indexedAt: Date;
}

export interface ChunkInput {
  chunkNo: number;
  page: number;
  text: string;
  /** base64 of the 8-bit quantized, unit-length embedding. */
  vector: string;
}

export interface StoredChunk extends ChunkInput {
  docId: string;
  version: number;
}

export interface AiRepository {
  indexState(orgId: string, docId: string, version: number, model: string): Promise<IndexState | null>;
  /** Record a version's index: its chunks (replacing any), or that it has no text. */
  saveIndex(orgId: string, docId: string, version: number, model: string, chunks: ChunkInput[], opts: { status: "indexed" | "no_text"; truncated: boolean; now: Date }): Promise<void>;
  /** The chunks of these document versions, in this org, for this model. */
  chunksFor(orgId: string, model: string, versions: Array<{ docId: string; version: number }>): Promise<StoredChunk[]>;
  /** Drop index rows for versions that are no longer a live document's current version, or for another model key. */
  sweepStale(currentKey: string): Promise<number>;
}

// D1 allows 100 bound parameters per statement: 8 per chunk row, so 12 rows per INSERT.
const ROWS_PER_INSERT = 12;

export function createAiRepository(executor: SqlExecutor): AiRepository {
  return {
    async indexState(orgId, docId, version, model) {
      const { rows } = await executor.execute(`SELECT status, chunks, truncated, indexed_at FROM ai_index WHERE org_id = $1 AND doc_id = $2 AND version = $3 AND model = $4`, [orgId, docId, version, model]);
      const r = rows[0];
      return r ? { status: r.status as IndexState["status"], chunks: Number(r.chunks), truncated: Number(r.truncated) === 1, indexedAt: new Date(String(r.indexed_at)) } : null;
    },
    async saveIndex(orgId, docId, version, model, chunks, opts) {
      const statements = [{ text: `DELETE FROM ai_chunks WHERE org_id = $1 AND doc_id = $2 AND version = $3 AND model = $4`, params: [orgId, docId, version, model] as unknown[] }];
      for (let i = 0; i < chunks.length; i += ROWS_PER_INSERT) {
        const part = chunks.slice(i, i + ROWS_PER_INSERT);
        const params: unknown[] = [];
        const rowsSql = part.map((c, j) => {
          const b = j * 8;
          params.push(orgId, docId, version, model, c.chunkNo, c.page, c.text, c.vector);
          return `($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5}, $${b + 6}, $${b + 7}, $${b + 8})`;
        });
        statements.push({ text: `INSERT INTO ai_chunks (org_id, doc_id, version, model, chunk_no, page, text, vector) VALUES ${rowsSql.join(", ")}`, params });
      }
      statements.push({
        text: `INSERT INTO ai_index (org_id, doc_id, version, model, status, chunks, truncated, indexed_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
               ON CONFLICT (org_id, doc_id, version, model) DO UPDATE SET status = excluded.status, chunks = excluded.chunks, truncated = excluded.truncated, indexed_at = excluded.indexed_at`,
        params: [orgId, docId, version, model, opts.status, chunks.length, opts.truncated ? 1 : 0, opts.now.toISOString()],
      });
      await executeBatch(executor, statements);
    },
    async chunksFor(orgId, model, versions) {
      const out: StoredChunk[] = [];
      for (const v of versions) {
        const { rows } = await executor.execute(
          `SELECT doc_id, version, chunk_no, page, text, vector FROM ai_chunks WHERE org_id = $1 AND doc_id = $2 AND version = $3 AND model = $4 ORDER BY chunk_no`,
          [orgId, v.docId, v.version, model],
        );
        for (const r of rows) out.push({ docId: String(r.doc_id), version: Number(r.version), chunkNo: Number(r.chunk_no), page: Number(r.page), text: String(r.text), vector: String(r.vector) });
      }
      return out;
    },
    async sweepStale(currentKey) {
      const stale = (t: string) => `(${t}.model <> $1 OR NOT EXISTS (SELECT 1 FROM files_documents d WHERE d.org_id = ${t}.org_id AND d.id = ${t}.doc_id AND d.deleted_at IS NULL AND d.current_version = ${t}.version))`;
      const [a] = await executeBatch(executor, [
        { text: `DELETE FROM ai_chunks WHERE ${stale("ai_chunks")} RETURNING chunk_no`, params: [currentKey] },
        { text: `DELETE FROM ai_index WHERE ${stale("ai_index")}`, params: [currentKey] },
      ]);
      return a?.rows.length ?? 0;
    },
  };
}
