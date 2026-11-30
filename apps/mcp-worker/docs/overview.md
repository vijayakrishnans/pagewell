# mcp-worker

Pagewell's remote MCP server (milestone PW7): MCP over Streamable HTTP at `POST /mcp` on
api-edge's origin, so agents (Claude, Cursor, the MCP Inspector, scripts) can find, read,
comment on, share, sign and transform an organization's documents.

- **Who.** Every request carries a bearer. A session is bound to one org and one principal: a
  Cirrus API key (a service principal with a role in one org, resolved by identity-worker) or an
  OAuth access token issued to an MCP client for one person in one org (PW-36). Anything else is
  `401` with a `WWW-Authenticate` header.
- **What it may do** is exactly what that principal may do in the console: every tool calls the
  worker that owns the data (files, review, sign, pdf-jobs) with the principal's actor headers.
  Another org's ids, missing ones and ones the principal cannot see are the same `not_found`.
- **Tools** (compact): `drive_search`, `drive_list`, `doc_get` (with text), `doc_ask` (answers with citations, PW-77), `doc_versions`,
  `doc_share`, `comment_list`, `comment_add`, `sign_request` (people only), `pdf_run` (the
  heavy-job operations: extract, merge, split, rotate, move, fill, redact by term, OCR, …) and `job_status`.
- **Confirmations.** `doc_share`, `sign_request` and `pdf_run` with `redact` first answer
  `confirmation_required` with a token; the same call repeated with `confirmation` goes ahead.
  Single use, five minutes, bound to the principal, tool and arguments; only its hash is stored.
- **Audit and metering.** Every `tools/call` writes `agent.tool_called` (category `mcp`: tool,
  client, outcome, document ids; never argument text) and one `mcp_calls` usage record.
- **OAuth 2.1** (`oauth.ts`): metadata at `/.well-known/oauth-protected-resource` and
  `/.well-known/oauth-authorization-server`, dynamic registration of public clients, code with
  PKCE S256 approved on the console's `/mcp/authorize` page for one org, one-hour access tokens,
  rotating 30-day refresh tokens (a reused one ends the grant), revocation. Hashes only in D1.
- **Setting up a client:** see `connect.md` (Claude, Claude Code, Cursor, API keys).
- **The console's MCP page** (`settings.ts`): the tool list, a person's connected apps with
  Disconnect, and API keys an admin trusts to skip confirmations (`mcp_key_settings`, migration 262).
- **Transport.** Stateless JSON answers (no server stream: `GET` and `DELETE` are 405).
  Protocol versions 2025-11-25, 2025-06-18 and 2025-03-26. No JSON-RPC batches.
