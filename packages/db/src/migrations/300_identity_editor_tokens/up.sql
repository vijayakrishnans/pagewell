-- PW11 (risk PW-N): editor tokens. The console's Open hands the editor tab one of these instead
-- of its own session token. A token is minted from a session, names one organization and one
-- document, lives at most 8 hours and never past its session, and dies with the session. The
-- edge accepts it only on the routes the editor uses for that document. Only hashes are stored.
CREATE TABLE IF NOT EXISTS identity_editor_tokens (
  id           TEXT PRIMARY KEY,
  session_id   TEXT NOT NULL REFERENCES identity_sessions(id),
  user_id      TEXT NOT NULL REFERENCES identity_users(id),
  token_hash   TEXT NOT NULL,
  org_id       TEXT NOT NULL,
  document_id  TEXT NOT NULL,
  expires_at   TEXT NOT NULL,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS identity_editor_tokens_hash_idx
  ON identity_editor_tokens (token_hash);

CREATE INDEX IF NOT EXISTS identity_editor_tokens_session_idx
  ON identity_editor_tokens (session_id);

-- table identity_editor_tokens: Short-lived editor tokens, each scoped to one org and one document. Only token hashes stored.
-- column identity_editor_tokens.token_hash: SHA-256 hash of the token's secret. Raw token never stored.
