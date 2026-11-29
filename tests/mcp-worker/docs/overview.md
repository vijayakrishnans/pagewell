# mcp-worker-tests

mcp-worker's tests (PW7): MCP's Streamable HTTP transport (initialize, tools/list, notifications,
errors, auth), and every tool through the real files-, review-, sign- and pdf-jobs-worker routers
over one SQLite database with every migration and one in-memory R2. They cover confirmations
(single use, bound to the call), isolation per tool (another org's ids are `not_found`), and one
audit entry and one usage record per call. Identity is a fake that knows a few API keys.
