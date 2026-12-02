# pagewell-pdf-workspace — backlog (things to implement)

A running list of what is still to build, kept short and actionable. `GAPS.md` says *why* each
gap exists; this file says *what to do next*. Every PR adds what it found and ticks what it
finished. Sources: G = a row in `GAPS.md`, W = `WAITING.md`, N = noticed while building.

## Waiting on the owner (W4 and friends)
- [x] Deploy the pdf-runner container (W4) — PW-61, 2026-11-30: `workers-containers-deploy` (orun-cloud #2431), project-level token, pinned tested image
  - [x] generate the production signing ID as runner secrets; run `sign-stage.mjs` to completed (PW6 ✅) — 43/43, seal valid
  - [x] run `mcp-stage.mjs` with a queued extract job (PW7 ✅) — 51/51, pdf_run to succeeded
  - [x] run MCP `pdf_run` move / rotate / fill / redact(terms) on stage (PW9 ✅) — `mcp-jobs-stage.mjs` 24/24
  - [x] a server-side text job, so Ask works on documents never opened in the editor (G) — PW-67: Ask starts a stored-text job; stored only for someone who may write
  - [x] Ask from a space visitor or a reader who may not write: text extracted on upload as the uploader — PW-73
- [x] stack-tectonic: a per-component deploy token key, so only pdf-jobs-worker holds Containers Edit — 0.24.0 `deployTokenEnv` (stack-tectonic #27), adopted in PW-76
- [ ] An email provider for stage/prod, so invitations, signing and review emails really send (G)
- [ ] A product domain (console, editor, API, `sign.` subdomain, one cookie domain) (G, PW11)
- [ ] The `orun/compliance` check on PRs (G, user side)
- [ ] Move to the fruit.work setup: a new GitHub organization and a new Cloudflare account, then paper.fruit.work (owner deciding 2026-12-02: which products move, whether prod data is kept, the name) (N)

## Editor
- [x] Split in the editor UI as a runner job — PW-71: the Split button beside Print (every N pages, beside it in the drive)
- [x] ~~Merge in the editor~~ — decided 2026-12-01: merge stays in the console. It names other documents, which the editor's one-document token must not (PW-69); the console's Run a tool → Merge with… covers it
- [x] First load feels faster — PW-116: a drive document's first page (its stored thumbnail) shows while the engine downloads, with the download's progress
- [ ] First-load size: the engine is 10.3 MB brotli (44 MB raw: 30.8 MB code, 11 MB data). Measured 2026-12-01: the web profile is already the smallest; wasm-opt -Oz makes brotli larger (10.73 MB). Shrinking needs a lean browser build of the engine (without PDF JavaScript, XFA, 3D, OCR, compare) or loading those parts on demand (G)
- [ ] Thumbnails for documents never saved from the editor (the upload's text job could render page 1 too), so the first page shows for them as well (N)
- [x] An engine host hook to go to a page and select text — PW-114 (bridge goToPage, findText, viewState) and PW-115 (citations go to their page and highlight the quote in the editor; spaces count time per page)
- [ ] Comments and signature fields placed by clicking on the page (G, upstream: needs a click-to-place hook)
- [x] Undo of any assistant step, not only the latest — PW-98 (step back and make the later steps again; no snapshots needed)

## Drive and sharing
- [x] Thumbnails in the console's drive list — PW-79: fetched with the token into blob: URLs, when a row scrolls into view
- [x] Members' names and emails in the console — PW-89 (Members page and the share dialog's suggestions)
- [x] Mention anyone with access by name in comments — PW-95 (@ suggestions in the editor; emails anyone with access)
- [ ] Sharing with groups (G, if asked for)
- [x] `first-primary` D1 reads in files, identity, sign and membership workers — PW-101 (one primary session per request, at each worker's entry)

## E-sign
- [x] Several documents per signature request from the console — PW-87: Also include other documents; each signer signs the last page of each
- [x] Admins listing every envelope in the org — PW-82 (who sent it, status, progress; no filled-in fields)
- [x] Exactly one sealed document per envelope after a crash mid-completion — PW-104 (upload keys in files-worker; the envelope's key)
- [ ] A trusted (CA/AATL) signing certificate and a timestamp (PAdES B-T) (G)

## MCP and agents
- [x] Admins seeing and ending everyone's connected apps — PW-103 (Settings → MCP; audited)
- [x] OAuth client metadata documents (CIMD) — PW-109
- [x] `doc_ask` as an MCP tool, so agents can ask with citations — PW-77
- [x] `tool_search` / `tool_call` over the full engine tool list for MCP — PW-107 (runner, 111 allowed tools) and PW-108 (jobs, MCP, the new runner image)

## AI
- [x] AI settings page: on/off per org — PW-93 (Settings → AI; the org flag ai.disabled)
- [ ] AI settings: retention and BYOK provider keys (G)
- [x] Ask from the console's drive — PW-83: this folder's documents or recent ones, citations open the editor
- [x] Streaming answers — PW-94 in the editor (server-sent events)
- [x] Streaming answers on the console's drive Ask and in spaces — PW-96 (and `ai.askStream` in the SDK)
- [x] The golden eval passes again — PW-112: since PW-73 an upload's text job replaces the text the eval stored, and its PDFs said only "Generated eval page N" (0/30 on stage 2026-12-01); they now hold their real text. 30/30, median 7.1 s
- [x] Faster answers: Ask's lookups, indexing and the question's embedding run together; the switch and quota checks too — PW-113 (stage numbers in the PR)
- [ ] A conversation history on the server (G, only if resuming across devices is wanted)

## Spaces
- [ ] Optional email check for visitors (a code, like signing) when an owner wants to know who looked (G)
- [x] Admins listing and closing every space in the org — PW-82
- [x] View analytics: time on each document — PW-97 (space page reports seconds read; console shows per document and visitor)
- [x] View analytics per page — PW-115 (the space page asks the editor which page shows)
- [x] Edit a space's documents from its page (add/remove) — PW-81
- [x] Use bridge `replace()` for the share-link folder viewer too — PW-92: Other documents… switches in place

## Launch (PW11)
- [ ] Paid plans for Pagewell's own quotas (storage, asks, steps, jobs) and a way to ask for more from Billing (N)
- [x] Review requests from the console, then say so on the site — PW-80: Request review… in the drive, with each request's answers and cancel; the site's compare and comments pages updated
- [x] Site: a sitemap and Open Graph images — PW-88 (sitemap.xml, robots.txt, canonical and OG tags, a social card; absolute URLs from the request's origin, so a domain needs nothing more)
- [ ] Site: point the product domain at it when there is one (N)
- [x] Console: link to the help pages from the app — PW-78: the sidebar, Drive, Spaces, Envelopes and MCP settings
- [x] Office → PDF: decided 2026-12-01 — deferred with a reason (GAPS: Office → PDF); what it would take is recorded there
- [ ] Signed-in prod smoke: a smoke org reachable without email (an API key kept as a CI secret), then drive, sharing, review, sign, mcp, ai-eval, spaces against prod (N)

## Platform and security
- [x] Jobs latency: one runner instance per org (warm for 30 s after a job) and jobs start from /start, not an alarm — PW-99
- [x] Jobs after PW-99 on stage: jobs-stage 22/22 with the per-org runner (per-job timings not yet printed by the script)
- [x] jobs-stage prints each job's time — PW-105. Stage 2026-12-01 after PW-99: 11 jobs, median 7.1 s (was ~8 s for a trivial one), fastest 5.0 s, slowest 11.4 s (ocr, split); queued → started ~2 s on every job, warm or not
- [x] Jobs: the ~2 s from created to started was the create request's lookups one after another; they run together now, dispatch comes before the audit write, and a run reads its inputs together — PW-106
- [x] Jobs: stage timings after PW-106 (jobs-stage, 2026-12-01): median 5.0 s (7.1 s before), created → started ~1.1 s (~2.3 s), render/text/print ~3.2 s; a trivial job was ~8 s before PW-99 — PW-110
- [x] Tool jobs live on stage after PW-108 (2026-12-01): page_rotate through tool saved version 2, text_word_count returned its report, a tool off the list was 422, bad args failed with the engine's reason — PW-110
- [x] ~~MCP: approval through MCP elicitation~~ — decided 2026-12-01 by the owner: not done. Approvals stay in the console, so an agent's own client can never approve its call
- [x] Idempotency replay keyed by the resolved caller, not route shape (review #4) — PW-63
- [x] Live rooms: drop sockets whose access was revoked (review #5) — PW-64, re-checked every 5 minutes
- [x] Live rooms: drop a revoked person at once — PW-74: a grant, role, move or trash change on a document re-checks its room immediately (org-wide changes still wait for the 5-minute round)
- [x] Spaces: re-check the creator's share right when a visitor opens the space (review #8) — PW-65
- [x] Workers logs: confirm observability settings; redact tokens in paths (review #10) — PW-66: invocation logs off on every worker
- [x] tests/config-worker: two service-binding checks failed since PW2 (#17) — PW-72 declared the edges (advisory on stage and prod, so deploy order is unchanged)
- [ ] Read rate limits are per isolate (approximate by design); a durable read cap for share links if abuse shows up (N)
- [ ] Ask under concurrency: p95 10.5 s for 8 at once; stream answers (see AI) (N)
- [x] Editor tokens: renew from the editor before 8 h without the console — PW-91 (every 2 h, in place; never past the session)
- [x] Editor tokens: check the document ids in Ask/agent/print bodies at the edge too — PW-69
- [x] Flaky: `cloud` › a stale save offers a copy — not seen in the last 12 editor-e2e runs (PW-110)
- [ ] WebKit only: about 1 run in 4, one test's page stalls while the engine starts (a different test each time: folder link, forms, assistant) and passes on its one retry; traces are kept on failure. Look at it if it starts failing runs (N)
- [x] Console CSP without `unsafe-inline` for scripts — PW-100 (a nonce per request from middleware, `strict-dynamic`; zod's JIT off so nothing asks for eval)
- [x] Console pages hydrate without a mismatch on a locked deploy (React 418: "target: stage" on the server, "locked to stage" in the browser) — PW-102
- [x] Console style elements need the nonce too — PW-111 (`style-src 'self' 'nonce-…'`; Radix's scroll lock gets it via get-nonce); only style attributes stay inline (`style-src-attr`), which React's `style={…}` needs
- [x] zod 4 migration (advisory) — PW-85

## Done (moved here when finished)
- [x] Golden eval ≥ 90% citation correctness (PW-40)
- [x] Edit by chat in the editor with confirmations and provenance (PW-43, PW-44)
- [x] Spaces: visitor page and console page (PW-47); PW10 ✅ (PW-48)
- [x] Editor in prod; public-surface prod smoke, daily (PW-49)
- [x] Engine rows verified in three browsers: view, search, organize, forms (PW-50)
- [x] Risk PW-N: the editor gets a document-scoped `pwe_` token, not the console's session (PW-51)
- [x] Public site: landing, pricing (quotas from the contracts), help docs, MCP page, comparison (PW-53)
- [x] Load test on stage: 10/10, numbers in the ledger (PW-54)
- [x] Comments and the threads list run their independent calls together (PW-55)
- [x] The console says "Pagewell" (PW-56)
- [x] OWASP review of PW5–PW10; signer codes cannot be brute-forced (PW-57)
- [x] MCP confirmations approved by a person in the console, not the agent (PW-58)
- [x] Review #3, #6, #7, #8 (expiry), #9 (PW-60)
