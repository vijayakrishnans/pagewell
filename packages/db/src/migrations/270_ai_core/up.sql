-- Pagewell chat with documents (PW8): the search index. A document version's page text (as the
-- drive stores it) is cut into chunks; each chunk keeps its page and an embedding, quantized to
-- 8 bits and base64-encoded (768 bytes per vector, cheap to read and score in a Worker). Rows are
-- for one org, document, version and embedding model; a search reads only the current versions
-- of documents the caller may read. Removed when the document is deleted or the version replaced.
CREATE TABLE IF NOT EXISTS ai_index (
  org_id      TEXT NOT NULL,
  doc_id      TEXT NOT NULL,
  version     INTEGER NOT NULL,
  model       TEXT NOT NULL,
  status      TEXT NOT NULL CHECK (status IN ('indexed', 'no_text')),
  chunks      INTEGER NOT NULL DEFAULT 0,
  truncated   INTEGER NOT NULL DEFAULT 0 CHECK (truncated IN (0, 1)),
  indexed_at  TEXT NOT NULL,
  PRIMARY KEY (org_id, doc_id, version, model)
);

CREATE TABLE IF NOT EXISTS ai_chunks (
  org_id    TEXT NOT NULL,
  doc_id    TEXT NOT NULL,
  version   INTEGER NOT NULL,
  model     TEXT NOT NULL,
  chunk_no  INTEGER NOT NULL,
  page      INTEGER NOT NULL,
  text      TEXT NOT NULL,
  vector    TEXT NOT NULL,
  PRIMARY KEY (org_id, doc_id, version, model, chunk_no)
);
