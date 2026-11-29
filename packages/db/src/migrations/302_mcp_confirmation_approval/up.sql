-- PW11 security (PW-58): an MCP confirmation is approved by a person in the console, not by the
-- agent that asked. The agent gets a link with the approval id (not its token); the token works
-- only once the approval is given. The call's arguments are kept so the person sees what it does.
ALTER TABLE mcp_confirmations ADD COLUMN approval_id TEXT;
ALTER TABLE mcp_confirmations ADD COLUMN args_json TEXT;
ALTER TABLE mcp_confirmations ADD COLUMN via TEXT;
ALTER TABLE mcp_confirmations ADD COLUMN approved_at TEXT;
ALTER TABLE mcp_confirmations ADD COLUMN declined_at TEXT;
ALTER TABLE mcp_confirmations ADD COLUMN decided_by TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_mcp_confirmations_approval ON mcp_confirmations (approval_id);

-- column mcp_confirmations.approval_id: the public id in the approval link (mca_…); not a secret, the token stays hashed.
-- column mcp_confirmations.args_json: the call's arguments (without the token), shown to the person who approves; dropped with the row.
-- column mcp_confirmations.via: oauth (approved by the person who connected) or api_key (approved by an org admin).
