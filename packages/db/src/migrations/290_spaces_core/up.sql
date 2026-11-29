-- 290_spaces_core
-- Pagewell Spaces-lite (PW10) — a shared collection of documents with an assistant prompt and a
-- summary, shared by link with people who have no account; they read the documents and ask
-- questions answered only from them. What they open and ask about is recorded for the owner.
-- Bounded context: spaces
--
-- Every query scopes by org_id. A space reads its documents through files-worker as its creator,
-- so the creator's access is the ceiling: lose it and the space stops showing that document.
-- Link tokens are kept only as SHA-256 hashes. Views never store a question's text.

CREATE TABLE IF NOT EXISTS spaces_spaces (
  id                TEXT PRIMARY KEY,
  org_id            TEXT NOT NULL,
  name              TEXT NOT NULL,
  assistant_prompt  TEXT,
  summary           TEXT,
  summary_at        TEXT,
  created_by        TEXT NOT NULL,
  created_by_email  TEXT,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL,
  deleted_at        TEXT
);

CREATE INDEX IF NOT EXISTS spaces_spaces_org_creator_idx ON spaces_spaces (org_id, created_by, updated_at DESC);

CREATE TABLE IF NOT EXISTS spaces_items (
  org_id    TEXT NOT NULL,
  space_id  TEXT NOT NULL REFERENCES spaces_spaces(id),
  doc_id    TEXT NOT NULL,
  position  INTEGER NOT NULL,
  PRIMARY KEY (space_id, doc_id)
);

CREATE TABLE IF NOT EXISTS spaces_links (
  id          TEXT PRIMARY KEY,
  org_id      TEXT NOT NULL,
  space_id    TEXT NOT NULL REFERENCES spaces_spaces(id),
  token_hash  TEXT NOT NULL UNIQUE,
  created_by  TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  expires_at  TEXT,
  revoked_at  TEXT
);

CREATE INDEX IF NOT EXISTS spaces_links_space_idx ON spaces_links (space_id);

CREATE TABLE IF NOT EXISTS spaces_views (
  id            TEXT PRIMARY KEY,
  org_id        TEXT NOT NULL,
  space_id      TEXT NOT NULL REFERENCES spaces_spaces(id),
  link_id       TEXT NOT NULL,
  visitor_id    TEXT NOT NULL,
  visitor_name  TEXT,
  kind          TEXT NOT NULL CHECK (kind IN ('opened', 'viewed_document', 'asked')),
  doc_id        TEXT,
  detail_json   TEXT,
  at            TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS spaces_views_space_idx ON spaces_views (org_id, space_id, at DESC);

-- table spaces_spaces: A shared collection of documents with an assistant prompt and a summary.
-- table spaces_items: The documents in a space, in order.
-- table spaces_links: Share links to a space (the token's SHA-256 only); revoked or expired links answer 404.
-- table spaces_views: What a link's visitors did: opened the space, viewed a document, asked (with the cited pages, never the question).
