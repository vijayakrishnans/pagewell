-- Pagewell remote MCP (PW7): OAuth 2.1 for MCP clients. Clients register themselves (public
-- clients, PKCE only); a person approves one for one org in the console; codes are single-use
-- and short; access tokens last an hour and refresh tokens rotate (a reused one revokes its
-- whole family). Codes and tokens are kept only as SHA-256 hashes.
CREATE TABLE IF NOT EXISTS mcp_oauth_clients (
  id             TEXT PRIMARY KEY,          -- mcc_<32 hex>, public
  name           TEXT NOT NULL,
  redirect_uris  TEXT NOT NULL,             -- JSON array of exact redirect URIs
  created_at     TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS mcp_oauth_codes (
  id              TEXT PRIMARY KEY,         -- sha256 of the code
  client_id       TEXT NOT NULL REFERENCES mcp_oauth_clients(id),
  org_id          TEXT NOT NULL,
  user_id         TEXT NOT NULL,
  user_email      TEXT,
  redirect_uri    TEXT NOT NULL,
  code_challenge  TEXT NOT NULL,            -- S256 only
  scope           TEXT NOT NULL,
  created_at      TEXT NOT NULL,
  expires_at      TEXT NOT NULL,
  used_at         TEXT
);

CREATE TABLE IF NOT EXISTS mcp_oauth_tokens (
  id          TEXT PRIMARY KEY,             -- sha256 of the token
  kind        TEXT NOT NULL CHECK (kind IN ('access', 'refresh')),
  family_id   TEXT NOT NULL,                -- one approval: every token refreshed from it
  client_id   TEXT NOT NULL REFERENCES mcp_oauth_clients(id),
  org_id      TEXT NOT NULL,
  user_id     TEXT NOT NULL,
  user_email  TEXT,
  scope       TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL,
  used_at     TEXT,                         -- a refresh token, when it was exchanged
  revoked_at  TEXT
);

CREATE INDEX IF NOT EXISTS idx_mcp_oauth_tokens_family ON mcp_oauth_tokens (family_id);
CREATE INDEX IF NOT EXISTS idx_mcp_oauth_tokens_user ON mcp_oauth_tokens (org_id, user_id, kind);
CREATE INDEX IF NOT EXISTS idx_mcp_oauth_codes_expiry ON mcp_oauth_codes (expires_at);
