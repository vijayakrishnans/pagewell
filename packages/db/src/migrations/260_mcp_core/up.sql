-- Pagewell remote MCP (PW7): single-use confirmations for destructive tools. A tool that changes
-- who can see a document or sends it out (doc_share, sign_request) first answers
-- confirmation_required with a token; the same principal repeats the same call with it within
-- five minutes to go ahead. Only the token's SHA-256 is kept.
CREATE TABLE IF NOT EXISTS mcp_confirmations (
  id            TEXT PRIMARY KEY,           -- sha256 of the confirmation token
  org_id        TEXT NOT NULL,
  subject_type  TEXT NOT NULL,
  subject_id    TEXT NOT NULL,
  tool          TEXT NOT NULL,
  args_hash     TEXT NOT NULL,              -- sha256 of the call's canonical arguments
  created_at    TEXT NOT NULL,
  expires_at    TEXT NOT NULL,
  used_at       TEXT
);

CREATE INDEX IF NOT EXISTS idx_mcp_confirmations_expiry ON mcp_confirmations (expires_at);
