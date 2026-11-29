-- Pagewell remote MCP (PW7): per-API-key MCP settings. An org admin (who may create API keys)
-- can trust a key so that its destructive tools (doc_share, sign_request, redact) go ahead
-- without a confirmation round-trip; by default every key confirms.
CREATE TABLE IF NOT EXISTS mcp_key_settings (
  org_id         TEXT NOT NULL,
  subject_id     TEXT NOT NULL,             -- the key's service principal (sp_…)
  confirmations  INTEGER NOT NULL DEFAULT 1 CHECK (confirmations IN (0, 1)),
  updated_by     TEXT NOT NULL,
  updated_at     TEXT NOT NULL,
  PRIMARY KEY (org_id, subject_id)
);
