# pagewell-pdf-workspace — gaps register

What is not built, or was built differently from `design.md`: why, what is missing, what was
done instead, and where it lands. Updated in every PR that opens, closes or changes a gap.
Departures are detailed in `IMPLEMENTATION-STATUS.md` (D-numbers); risks in
`risks-and-open-questions.md` (PW-letters).

Status: **open** (missing, planned), **partial** (some of it built), **differently** (built
another way, on purpose), **blocked** (waits on something outside the code), **closed**.

## Editor (PW1)

| Gap | Status | Why | What is missing | What was done instead | Lands |
|---|---|---|---|---|---|
| First-load budget (≤ 8 MB brotli) | open | The engine's wasm is large; size work hit diminishing returns | 2.67 MB over: 10.67 MB ships | Size profile, name stripping, opt-level z with render crates at 3; `wasm-opt` rejected (bigger compressed). Budget not raised (PW-C) | Split automation into a second module (PW5), or a server-rendered first page (PW4) |
| First page of 100 pages ≤ 2 s | open | Download dominates a first visit | 7.5 s first visit on stage, ~2.3 s without network | Immutable caching for repeat visits (PW-C) | As above |
| Canvas accessibility | differently | egui draws on a canvas; no DOM for assistive tech | WCAG on the canvas itself | Accepted risk PW-J; HTML surfaces around it are accessible | Upstream |
| Edit existing text, non-Latin OCR | differently | Engine limits (design §5) | The features | Deferred upstream in the feature matrix | Upstream |

## Drive (PW2)

| Gap | Status | Why | What is missing | What was done instead | Lands |
|---|---|---|---|---|---|
| Edit lease (`DocRoom`) | open | Not needed to prove versions; a Durable Object of its own | One editor at a time, read-only for the rest, admin break | Concurrent saves are caught by `baseVersion`: `409` → Save as copy / Reload (D11) | PW5 (presence, comments) |
| Thumbnails in the console's listing | closed (PW-79) | — | — | The drive list fetches each version's page-1 thumbnail with the bearer token into a blob: URL when its row scrolls into view; documents never opened in the editor keep the file icon | Done 2026-12-01 |
| Editor session | closed (PW-51) | Console and editor are separate origins, no shared cookie domain (D3) | — | The console hands the editor a `pwe_` token for one document (8 h max, dies with the session, edge-scoped to the editor's routes; risk PW-N closed). Ask/agent/print bodies naming other documents still rely on downstream permissions | A product domain with an `HttpOnly` cookie, later |
| Quotas from metering | differently | Storage is a level, not a sum of events | Metering rollups as the source | Billing entitlements with a free tier; usage computed from `files_*` (D10) | Closed as built |
| API paths `/v1/orgs/{org}` | differently | The baseline's edge serves `/v1/organizations/{org}` | The design's shorter path | Same routes under the baseline path (D10) | Closed as built |

## Orgs and sharing (PW3)

| Gap | Status | Why | What is missing | What was done instead | Lands |
|---|---|---|---|---|---|
| Members' names and emails in the console | closed (PW-89) | — | Mentioning anyone with access by name in comments | api-edge adds each user member's email and name to the members list (identity-worker's internal lookup); the Members page and the share dialog show people by name | Mentions: PW-95 |
| "Groups" in the share dialog | open | No group model in the baseline | Sharing with a group | People one by one, and links | Later, if asked for |
| Guest email verification step | differently | A magic-link sign-in already proves the address | A separate guest code | A guest grant matches whoever signs in with that email; first sign-in recorded as verified (D13) | Closed as built |
| Link-token pepper | differently | A 256-bit random token cannot be guessed from its hash | A pepper secret | Plain SHA-256 of the token; PBKDF2 for passwords (D13) | Closed as built |
| "Allow download" off | partial | The browser must receive the bytes to render them | Preventing a determined copy | The viewer hides Download; the API marks it (D13) | Closed as built (documented) |
| Link-password guessing limit | closed | — | — | Per-link lockout: 10 wrong passwords lock a link for 15 minutes (PW-26), on top of the edge's per-address limit | Done in PW-26 |
| Commenter role | partial | Comments arrive in PW5 | Commenting | The role is stored, decided by policy (`files.comment`) and shown; links may carry it | PW5 |
| Invitations to members | differently | Members already see shares in Shared with me | An email to a member | Emails go to guests only (`files.shared`) (D14) | Closed as built |
| Emails actually delivered on stage | blocked | Stage runs `DEBUG_DELIVERY`: codes and messages are returned, not mailed | Seeing a real inbox receive the invite | The enqueue is tested; the template is tested | When an email provider is set for stage/prod (PW11) |
| Team profile | closed | The bootstrap shipped the single-user profile | — | `SOLO_MODE` off everywhere; members and invitations live (D15) | Done in PW-18 |

## Heavy jobs (PW4)

| Gap | Status | Why | What is missing | What was done instead | Lands |
|---|---|---|---|---|---|
| The runner in Cloudflare Containers | closed (PW-61) | — | — | `PdfRunner` Container behind pdf-jobs-worker on stage and prod, the pinned tested image, no internet | Done 2026-11-30 |
| Runner reads R2 through the wrapper | differently | The Worker can stream inputs and outputs; the container then needs no network at all | — | Inputs in the request body, outputs in the response (D17) | Closed as built |
| Cloudflare Queue for jobs | differently | The deploy token cannot create Queues (W4) | A Queue | One Durable Object per job runs it from an alarm and retries (PW-24) | Closed as built, unless Queues become available |

## Review (PW5)

| Gap | Status | Why | What is missing | What was done instead | Lands |
|---|---|---|---|---|---|
| Sync comments from the PDF (`annotationChanged`) | differently | The editor's bridge emits no annotation event | Comments made with the editor's own tools flowing to the server | The server is the source of truth; the editor's panel writes there (D20) | PW-30 |
| Mentions of anyone with access | closed (PW-95) | — | — | files-worker's `GET …/documents/{id}/people` (anyone who may comment) lists who has access, by name: members whose org role reads everything, plus grant holders; a guest sees only grant holders. A mention emails anyone on that list or already in the conversation, never a stranger. The editor suggests people as you type @ | Done 2026-12-01 |
| Comments anchored to a selection or a point | partial | The editor's bridge reports no selection or click position | Pinning a comment to a rectangle chosen on the page, and showing pins on the page | A comment names its page and, optionally, the words it is about (D22) | When the bridge reports a selection |
| Server comments drawn in the PDF view (injected, stripped on save) | not done | Needs annotation calls in the bridge, and a strip step before every save | Comments drawn on the page | The side panel lists them by page (D22) | Later |
| The drive checks the edit lease on save | not done | A second guard was judged unneeded: the version check already refuses a stale save | A save without the lease refused by files-worker | Save is off in the editor without the lease; the version check (409) still protects (D22) | Revisit if abuse shows up |
| Asking for a review from the console or editor | closed in the console (PW-80) | The editor's token names one document and has no sharing rights, so it stays in the console | Asking from the editor | Request review… in the drive's document menu: reviewers, message, due date; each request's answers; cancel | Done 2026-12-01 |
| Room route `/v1/rooms/{doc}` | differently | The edge's org-scoped routing | — | `/v1/organizations/{org}/documents/{doc}/room` with a ticket (D21) | Closed as built |

## E-sign (PW6)

| Gap | Status | Why | What is missing | What was done instead | Lands |
|---|---|---|---|---|---|
| Completion on stage | closed (PW-61) | — | — | `sign-stage.mjs` reaches completed; the sealed PDF validates under `pdfsig` | Done 2026-11-30 |
| A trusted signing certificate | not done | A CA-issued (or AATL) certificate costs money and an identity check | Viewers showing the platform signature as trusted, not "issuer unknown" | A self-signed Pagewell ID: integrity and no-change checks still hold; trust is a later purchase | Later |
| The signed file's hash on the certificate page | differently | A file cannot contain its own hash | — | Hashes of each document as sent are on the page; the hash after goes into the evidence log and the email (D24) | Closed as built |
| Placing fields by drawing on the page | partial | The console renders no pages and the editor's bridge reports no click position | Dragging a field onto the exact spot | A page and one of four spots per signer, with the date under it (D26) | When the bridge reports positions |
| Several documents per request from the console | closed (PW-87) | — | — | Request signatures… → Also include other documents (up to 9 more); every signer signs the last page of each, in the spot chosen for the first | Done 2026-12-01 |
| Signing page on its own `sign.` domain | differently | No custom domain yet | `sign.<domain>/s/…` | The editor's origin `/s/<token>` (D26) | With the custom domain |
| Admins seeing every envelope | closed (PW-82) | — | — | `GET /envelopes?all=1` for owners and admins (policy `organization.settings.update`): who sent it, status and progress, never the signers' filled-in fields; the console's Envelopes page lists them | Done 2026-12-01 |
| A retried completion can upload twice | closed (PW-104) | — | — | The sealed PDF is uploaded with the upload key `sign-envelope:<env>`; files-worker makes a document once per org, uploader and key, so a retry gets the first one back | Done 2026-12-01 |
| Timestamp (PAdES B-T) | not done | Needs a timestamp authority | A trusted time in the signature | Signing time is the server's clock, as the signature says | Later |

## Remote MCP (PW7)

| Gap | Status | Why | What is missing | What was done instead | Lands |
|---|---|---|---|---|---|
| OAuth 2.1 sign-in for MCP clients | closed | — | — | Our own authorization server on D1 with the console's consent page (D28) | Done in PW-36 |
| `tool_search` / `tool_call` over the full engine tool list | closed (PW-107, PW-108) | — | Tools that name paths, identities or scripts, the clipboard, passwords, image renders and redaction (by design) | MCP `tool_search` finds any of 111 allowed engine tools with its schema; `tool_call` runs one on a stored document as a job: an edit is a new version, a read-only tool returns its result (waits up to 20 s). The arguments are removed from the job when it ends | Done 2026-12-01 |
| Content search | partial | Needs the index | Finding a document by what it says | Search by name (D27) | PW8 |
| Revocations under D1 read replication | open | Not observed (what first looked like it was a test race, PW-38); with D1 read replication on, reads outside a primary session may lag a write | `first-primary` reads in files-worker (grants, links), identity and sign-worker where a revocation must apply at once | mcp-worker reads from the primary (PW-38) | A follow-up across the workers |
| `pdf_run` on stage | closed (PW-61, PW-62) | — | — | `mcp-stage.mjs` follows `pdf_run` to succeeded | Done 2026-11-30 |
| Confirmations off per key | closed | — | — | A switch per API key on Settings → MCP for whoever may manage keys; people always confirm (D29) | Done in PW-37 |
| Server-to-client stream | differently | No tool needs progress or server requests | SSE on `GET /mcp`, resumable streams | JSON answers; jobs are polled with `job_status` | Later, if a tool needs it |
| CORS for browser MCP clients | closed | — | — | `/mcp` and the OAuth endpoints answer any origin without credentials (D28) | Done in PW-36 |
| Connected apps list and disconnect in the console | closed | — | — | Settings → MCP lists the person's connections with Disconnect (D29) | Done in PW-37 |
| Admins seeing everyone's connected apps | closed (PW-103) | — | — | `GET …/mcp/connections?all=1` for who may manage API keys (owners, admins) lists every connection with who made it; they can disconnect anyone's, which is audited. Settings → MCP shows the list | Done 2026-12-01 |
| OAuth client metadata documents (CIMD) | closed (PW-109) | — | — | A client_id may be the https URL of the client's metadata document: fetched at authorization (public host names only, 5 KB, 3 s, no redirects), must name itself, redirects checked as for registration; kept an hour (a day if a later fetch fails); the consent page shows its host. Dynamic registration still works | Done 2026-12-01 |

## Chat with documents (PW8)

| Gap | Status | Why | What is missing | What was done instead | Lands |
|---|---|---|---|---|---|
| Vectorize index | differently | The deploy token cannot create a Vectorize index; Ask searches a small known set | An index across every document of an org | Exact scoring in D1 over the readable documents' chunks (D30) | If org-wide search needs it |
| Text for documents never opened in the editor | closed (PW-67, PW-73) | — | — | Every upload and new version through the console, API or MCP starts a stored-text job as the uploader (PW-73); Ask also starts one for an asker who may write (PW-67). The drive keeps stored text only from someone who may write | Done 2026-12-01 |
| Citations that scroll the editor's canvas | closed (PW-114, PW-115) | — | — | The bridge's goToPage and findText (the engine's control channel): a citation shows its page in the editor and highlights the quote; the rendered page beside it stays | Done 2026-12-01 |
| Ask from the console's drive | closed (PW-83) | — | — | Ask your documents on the drive page: this folder's documents (up to 20) or recent ones; answers with citations that open the document in the editor | Done 2026-12-01 |
| Golden eval (≥ 90% citation correctness) | closed | — | — | `ai-eval.mjs` on stage: 30/30 (D31) | Done in PW-40 |
| BYOK model keys | open | Needs a per-org data-key wrapping secret and the AI settings page | An org's own OpenAI or Anthropic key | Workers AI only (D30) | Later |
| AI on/off and retention settings per org | open | Needs an AI settings page | Turning AI off for an org | No chat history is stored; daily quota per org (a plan can set it to 0) | With the AI settings page |
| Streaming answers | closed (PW-94, PW-96) | — | — | Ask in the editor (PW-94), the console's drive Ask and space visitors' questions (PW-96) ask with `Accept: text/event-stream`: `delta` events as the model writes, then `done` with the same cited answer (or `error`, not metered). The SDK has `ai.askStream`. Without the header the routes answer JSON as before (MCP) | Done 2026-12-01 |

## Edit by chat (PW9)

| Gap | Status | Why | What is missing | What was done instead | Lands |
|---|---|---|---|---|---|
| The editor's assistant panel (tool cards, undo, confirm cards) | closed | — | — | Assistant ▸ Edit (D33) | Done in PW-43 |
| Undo of any step, not only the latest | closed (PW-98) | — | Engine snapshots (not needed) | Undoing an earlier step steps back over it and the later changes, then makes the later steps again with the same arguments; one that no longer applies is marked and left out. The editor's Undo waits while this runs | Done 2026-12-01 |
| Edits by chat outside the editor (container executor) | closed (PW-62) | — | — | `mcp-jobs-stage.mjs`: move, rotate, fill, redact through MCP on stage, checked in the saved versions | Done 2026-11-30 |
| A conversation history kept on the server | differently | Nothing needs it yet, and it would hold document text | Resuming a conversation on another device | The editor keeps the conversation for the session | Later |

## Spaces-lite (PW10)

| Gap | Status | Why | What is missing | What was done instead | Lands |
|---|---|---|---|---|---|
| The visitor's page and the console's Spaces page | closed | — | — | `/space/<token>` in the editor and Spaces in the console (D35) | Done in PW-47 |
| Visitors proving who they are | differently | A space is meant to be opened by anyone with the link | Knowing a visitor's real email | A name they type, and a random id per browser | Later, if owners ask (an email code like signing's) |
| Time read on each document | closed (PW-97) | — | — | The space page reports the seconds a document is on screen in a visible tab (every 30 s, on hide and on switching; at most 60 s per report, anonymous visitors not recorded); the console shows time per document and per visitor | Done 2026-12-01 |
| Time read on each page | closed (PW-115) | — | — | The space page asks the editor which page shows (viewState) every 2 s and when a document opens, and reports seconds per page | Done 2026-12-01 |
| Admins seeing and closing every space | closed (PW-82) | — | — | `GET /spaces?all=1` and DELETE any space for owners and admins; changing a space stays with its creator | Done 2026-12-01 |

## Security (OWASP review, PW-26)

| Gap | Status | Why | What is missing | What was done instead | Lands |
|---|---|---|---|---|---|
| Console framework advisories | closed | — | — | Next 15.5.29, React 19.2.9, @opennextjs/cloudflare 1.20.19 (PW-27); no critical advisory left | Done in PW-27 |
| zod 3 advisory (oversized collections) | closed (PW-85) | — | — | The console (the only zod user) moved to zod 4.6.7 and @hookform/resolvers 5; the form helper types its resolver by hand for a generic schema | Done 2026-12-01 |
| postcss advisory (via Next) | differently | It is Next's build-time CSS tooling | — | Not in the deployed Worker | When Next updates it |
| Console CSP allows inline scripts | partial | Next's runtime inlines its bootstrap | Nonce-based script CSP | Self-only scripts, no eval, no plugins, no framing | Later, with a nonce middleware |

## Security (OWASP review of PW5–PW10, PW11)

| Gap | Status | Why | What is missing | What was done instead | Lands |
|---|---|---|---|---|---|
| Signer code brute force | closed (PW-57) | The per-code count reset with each code | — | Atomic tries; 10 wrong and 10 sent per link | Done |
| MCP self-confirmation | closed (PW-58) | The token went back to the agent | — | A person approves in the console; the agent's token waits until then. MCP elicitation was considered and declined by the owner (2026-12-01): approval stays outside the agent's own client | Done |
| Lower findings 3–10 | closed (PW-60, PW-63–PW-66, PW-74) | — | — | #3, #6, #7, #8 (expiry), #9 in PW-60; #4 idempotency replay keyed by caller (PW-63); #5 revoked room sockets dropped (PW-64, at once on a document change in PW-74); #8 share re-check on a visit (PW-65); #10 invocation logs off (PW-66) | Done 2026-12-01 |

## Outside the code

| Gap | Status | Why | What is missing | What was done instead | Lands |
|---|---|---|---|---|---|
| Docker on the build machine | closed (W2) | — | Local runs of the `pdf-runner` image | CI builds images | User turns on Docker Desktop's WSL integration; needed for PW4 |
| Product domain | open | None at bootstrap (D3) | A domain with a shared cookie | workers.dev origins per environment | PW11 |
| Cloudflare Containers (and Queues) grant | closed for Containers (W4, 2026-11-30); Queues still not granted | The parent token already held Containers Edit; `workers-containers-deploy` (orun-cloud #2431) mints from it | A Queue (the Durable Object per job stands in) | Project-level `CLOUDFLARE_API_TOKEN` from that template | — |
| One deploy token per lane | closed (PW-76) | — | — | stack-tectonic 0.24.0's `deployTokenEnv` (sourceplane/stack-tectonic #27): pdf-jobs-worker deploys with its own `CLOUDFLARE_CONTAINERS_TOKEN` (workers-containers-deploy); every other worker keeps the workspace's `workers-deploy` once the project-level override is removed after this deploys | Done 2026-12-01 |
| Cold start after a rollout | measured (PW-75) | Every job starts its own instance (no shared state between jobs) | Sub-second jobs | 16 jobs on stage, 0 failed: total p50 7.7–8.5 s, p95 up to 17.8 s with two at once; run ≈ container start 5–6 s, queue ≈ 2 s (ledger, Measured budgets) | Reuse an instance per org within `sleepAfter`, if latency matters |
| Office → PDF | deferred (decided 2026-12-01) | The drive takes only PDFs, so Office files need a new, quarantined intake; LibreOffice's import filters parse untrusted files with a long CVE history and must not share a container with the signing ID; a LibreOffice image with fonts is ~1 GB with slow cold starts, and quality depends on font licensing | Uploading .docx/.xlsx/.pptx and getting a PDF | Nothing yet | When asked for: its own `OfficeConverter` Container (no internet, no secrets), an intake route that stores only the converted PDF, a fonts decision |
| Signed-in prod smoke | differently | Prod sends sign-in codes by email only (no inline codes) and has no email provider yet | Drive, sharing, review, sign, MCP, Ask, spaces flows run against prod | `prod-smoke.mjs` checks every public surface of prod; signed-in flows are verified on stage on the same commit before prod deploys | A prod test account with an email inbox, or an API key for a smoke org (PW11) |
| `orun/compliance` check | blocked | Never reports on this repo | The provenance check on PRs | Branch, trailer, manifest and `orun task check` kept by hand on every PR | User side |
| Lockfile advisories (pnpm audit) | closed (PW-86) | Old vitest 2 in three packages, an old turbo, and transitive releases parents still pinned | — | vitest 4.1.12 (with vite 6.4.6), turbo 2.11.13, and `overrides` floors in pnpm-workspace.yaml; `pnpm audit` clean on 2026-12-01 (was 61: 4 critical, 22 high) | Drop each override when its parent ships the fix |
