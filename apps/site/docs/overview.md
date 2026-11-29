# site

Pagewell's public site (PW11): landing, pricing, help docs, the MCP page and a factual comparison.
Static pages, built by `scripts/build.mjs`, served by a small worker (`src/worker.ts`) in front of
Workers Static Assets.

| Path | What |
|---|---|
| `/` | Landing |
| `/pricing/` | The free plan; quotas read from `packages/contracts` at build time |
| `/docs/…` | Help: getting started, the editor, drive and sharing, comments, e-signatures, Ask and the assistant, spaces, security |
| `/mcp/` | Connecting AI agents (mirrors `apps/mcp-worker/docs/connect.md`) |
| `/compare/` | Pagewell and Acrobat, nominatively, from `feature-matrix.md` |
| `/health` | `{"ok":true}` |

- **Pages** are body fragments under `pages/` with a front-matter comment (title, description),
  put into `layout.html`. Help pages include `docs-nav.html` where they say `<!-- docs-nav -->`.
- **Numbers** in `{{NAME}}` come from the contracts (`quotas()` in the build); a missing one fails
  the build, so the pricing page cannot drift from what the workers enforce.
- **Links** to the product are `__EDITOR__`, `__CONSOLE__` and `__API__`; the worker fills them
  from its own host name (`pagewell-site-<env>` → `pagewell-<service>-<env>`).
- **No script** on any page. The worker sends `default-src 'none'` with only same-origin styles
  and images, `frame-ancestors 'none'`, nosniff, HSTS and a permissions policy.
- **Claims** follow `feature-matrix.md`: what waits on the PDF runner (W4) is tagged "coming
  soon"; e-signatures are described as simple electronic signatures, nothing more.

`pnpm --filter @pagewell/site test` checks the build: numbers from the contracts, every page
filled, every internal link live, no script, handler or inline style, no mark that must not show.
