# mcp-worker runbook

- **Health:** `GET /health` on the Worker (no public route; api-edge serves `/mcp`).
- **"The token is not valid" (401):** an API key that is revoked, expired or not an org key, or an
  OAuth token that expired (clients refresh it). A console session token is refused on purpose.
- **A tool answers `not_found`:** the principal cannot see that document (another org, trashed,
  or no grant). Check its role and grants in the console as that person or key.
- **`unavailable` from `pdf_run`:** the pdf-runner container is not deployed in this environment
  (W4); drive, review and sign tools still work.
- **Confirmations piling up:** expired rows in `mcp_confirmations` are harmless; they can be
  cleared with `DELETE FROM mcp_confirmations WHERE expires_at < <now>`.
- **Logs** carry the tool name and request id only, never arguments or document text.
