# Connect an AI agent to Pagewell (MCP)

Pagewell runs a remote MCP server for every organization. An agent connected to it can find,
read, comment on, share and send documents for signature, and run PDF tools — only what the
person or key it acts for may do. Every call is in the organization's audit log.

The server address is on **Settings → MCP** in the console (`<api>/mcp`).

## Claude (claude.ai, desktop)
1. Settings → Connectors → **Add custom connector**.
2. Name it *Pagewell* and paste the server address.
3. **Connect**: Pagewell opens; sign in, choose the organization, **Allow**.

## Claude Code
```
claude mcp add --transport http pagewell <api>/mcp
```
Then `/mcp` in Claude Code and sign in.

## Cursor
In `~/.cursor/mcp.json` (or a project's `.cursor/mcp.json`):
```json
{ "mcpServers": { "pagewell": { "url": "<api>/mcp" } } }
```
Sign in when Cursor asks.

## Scripts and headless agents
Create an API key (**Settings → API keys**) with the role the agent needs and send
`Authorization: Bearer <key>` with every request. A key acts as itself, not as a person, so it
cannot send documents for signature.

## What it can do
| Tool | Does |
|---|---|
| `drive_search`, `drive_list` | find documents by name, list a folder |
| `doc_get`, `doc_versions` | a document's details and text, its versions |
| `doc_ask` | ask a question of documents and get an answer with page citations (counts against the day's questions) |
| `comment_list`, `comment_add` | read and add comments |
| `doc_share` | share with someone by email (asks first) |
| `sign_request` | send for signature (people only; asks first) |
| `pdf_run`, `job_status` | extract, merge, split, rotate, OCR, compress, redact (asks first) … as a job |

**Asks first** means the agent gets `confirmation_required` with a link to an approval page in
the console, and the call waits until you approve it there: the person who connected the app,
or for an API key an admin. The agent cannot approve its own call, so text inside a document
cannot talk it into sharing or sending anything. An admin can turn this off for a trusted API
key on **Settings → MCP**.

## Disconnect
**Settings → MCP → Your connected apps → Disconnect** stops an app at once. Removing someone
from the organization stops every app they connected.
