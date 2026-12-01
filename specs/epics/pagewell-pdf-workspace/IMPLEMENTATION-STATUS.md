# pagewell-pdf-workspace (PW) — Implementation status

As-built ≠ intent. This file records what actually shipped, and every place
the code departed from `design.md`.

| Milestone | State | PR |
|---|---|---|
| PW0 — the spec | ✅ done 2026-11-27 (PW-1 doc set; PW-2 public, listing-ready repo) | #3, #4 |
| PW1 — editor on the web | ✅ done 2026-11-28: vendor subtree (PW-3), upstream hooks P1/P2 (PW-5, PW-6), Rust workspace + bridge (PW-4), editor-web on stage (PW-7), three browsers, budgets, brand check (PW-8). Both budgets missed and recorded (risk PW-C) | #5, #6, #7, #8, #9, #10 |
| PW2 — drive | ✅ done 2026-11-28: data layer (PW-9), files worker (PW-10), R2 buckets (PW-11), api-edge facade (PW-12), the drive in the console (PW-13), the editor opens and saves drive documents (PW-14), files worker live on stage and prod (PW-15). Verified on stage: 44 API checks and the real editor (see "PW2 on stage") | #11–#18 |
| PW3 — orgs and sharing | ✅ done 2026-11-28: sharing data and the access rules with the permission matrix (PW-16), files-worker enforces sharing with links, guests, activity and audit (PW-17), team profile on (PW-18), sharing at the edge, in the SDK and by email (PW-19), sharing in the console (PW-20), the share-link viewer and the stage run (PW-21). Verified on stage: 47 sharing checks and the real editor on a link (see "PW3 on stage") | #19–#25 |
| PW4 — heavy jobs | ✅ done 2026-11-30: the runner image (PW-23), pdf-jobs-worker, its data, the edge and the SDK (PW-24), tools in the console and Print in the editor (PW-25), the runner in Cloudflare Containers behind `PdfRunner` (PW-61) and its capacity fix (PW-62). Verified on stage: `jobs-stage.mjs` 22/22, every operation run in the container | #27–#30, #71, #72 |
| PW5 — review | ✅ done 2026-11-28: review data and the anchor rule (PW-28), review-worker with the DocRoom (PW-29), the editor's panel, presence and lease (PW-30). Verified on stage: 30 review checks over real WebSockets and the two-browser editor test (see "PW5 on stage") | #33–#37 |
| PW6 — e-sign | ✅ done 2026-11-30: data and evidence chain (PW-31), the runner's `sign_complete` (PW-32), sign-worker (PW-33), signing page and console envelopes (PW-34), the production signing IDs and the runner on stage (PW-61). Verified on stage: `sign-stage.mjs` 43/43 to completed, the sealed PDF valid under poppler's `pdfsig` | #38–#43, #71, #72 |
| PW7 — remote MCP | ✅ done 2026-11-30: mcp-worker with API keys and ten tools (PW-35), OAuth 2.1 with the console's consent page (PW-36), Settings → MCP (PW-37), conformance and the live consent test (PW-38), `pdf_run` on the live runner (PW-61, PW-62). Verified on stage: `mcp-stage.mjs` 51/51, `pdf_run` to succeeded | #44–#48, #71, #72 |
| PW8 — chat with documents | ✅ done 2026-11-29: ai-worker — index, retrieval only from readable documents, Ask with page citations, quotas, metering (PW-39); Ask in the editor with highlighted citations, text on open, the golden eval (PW-40); the live Ask test (PW-41). All three done-when met (see "PW8 status") | #49–#51 |
| PW9 — edit by chat | ✅ done 2026-11-30: the agent step and catalog with version provenance (PW-42), the editor's assistant (PW-43), the live scenarios with the real model (PW-44), reorder / fill / redact-by-term as runner jobs for MCP (PW-45), and the MCP half on stage (PW-62). Verified on stage: `mcp-jobs-stage.mjs` 24/24 (move, rotate, fill, redact approved by a person) | #52–#56, #72 |
| PW10 — Spaces-lite | ✅ done 2026-11-29: spaces, links, guest Ask with citations, views (PW-46); the visitor's page and the console's Spaces page with the bridge `replace()` (PW-47). Both done-when met on stage (see "PW10 status") | #56–#58 |
| PW11 — prod, docs, launch | in progress: editor in prod, prod smoke, editor tokens, site, load test, OWASP review and fixes (PW-49 to PW-60); review findings #4, #5, #8, #10 fixed (PW-63 to PW-66, PW-68), #12 found and fixed (PW-69); Ask without the editor (PW-67); W4 closed out (PW-70). Left: a product domain and an email provider (the owner), a signed-in prod smoke, split in the editor | #59–#79 |

## Departures from the design

### D1 — Account and Cloudflare connection (2026-11-27)
The brief named account `openproduct-sms84q22` and the `nexo` Cloudflare
connection. The workspace was built in `openproduct-6ny98czp` (`ws_52SNF622`)
on its active Cloudflare connection, at the user's direction (risk PW-L).

### D2 — Baseline (2026-11-27)
Built from `cirrus-baseline` `baseline-v28`, the successor of the retired
`cirrus` (risk PW-K). The bootstrap's own PRs are #1 and #2.

### D3 — No product domain at bootstrap
`pagewell.app` is not registered, so the build was not given a domain; the
product answers on `*.vijayakrishnan12994.workers.dev` until a domain exists.

### D4 — The Pagewell brand lives in the bridge, not `crates/pagewell-brand` (PW-4)
The plan named a separate `crates/pagewell-brand`. The brand is two strings handed to
upstream patch P2's `HostBrand`, so it is `crates/pagewell-web-bridge/src/brand.rs`, and the
shell's wordmark and icon are in `apps/editor-web/public/`. A crate can be split out when a
second consumer (the console, PW2) needs the marks.

### D5 — The editor page is a plain module, not a React shell (PW-7)
The page around the editor is a header (open, save, undo, status) and a canvas; the editor
itself is egui. React would add a build step and bytes for no behaviour, so the shell is
`public/editor.{html,js,css}`. The drive and sharing UI live in the Next.js console (PW2+).

### D6 — The editor bundle is prebuilt and pinned (PW-7)
`apps/editor-web` does not compile Rust. The Rust lane publishes the bundle on the
`editor-artifacts` release, named by the hash of the Rust sources, and the app pins it by
sha256 (`editor-artifact.pin.json`), the same pattern as the baseline's console artifact.
The wasm ships as `.wasm.br` because Workers Static Assets refuse files over 25 MiB.

### D7 — The editor's wasm is built with a size profile, without wasm-opt (PW-8)
`profile.web` in `Cargo.toml`: opt-level z with fat LTO, except the PDF interpreter,
rasteriser, font, codec and image crates, which keep opt-level 3 (opt-level z everywhere
rendered pages 1.9x slower). `wasm-opt -Oz` was measured and rejected: it shrank the raw
module but grew the brotli one. The design's ≤ 8 MB budget is still missed (risk PW-C).

### D8 — Firefox in CI runs headed on software GL
GitHub's runners have no GPU and headless Firefox finds no GL driver, so the editor (WebGL2)
cannot start there. The e2e job runs Firefox headed under Xvfb on Mesa's llvmpipe. Users
whose browser has no WebGL2 now get a message saying so instead of a page stuck loading.

### D9 — Drive migration is `200_files_core`; version bytes get a fresh key per write (PW-9, PW-10)
- **Migration number.** The plan names `100_files_core`, but the baseline already uses 100
  (`100_metering_foundation`) and runs to 190. The drive's migration is `200_files_core`, in a
  new `files` bounded context; Pagewell's later migrations follow from 200.
- **R2 key for a version.** The design's `org/<orgId>/doc/<docId>/v/<version>.pdf` would let two
  writers racing on the same `baseVersion` write the same key before the database decides which
  one wins, so the loser could overwrite the winner's bytes. A version's bytes are stored at
  `org/<orgId>/doc/<docId>/blob/<blobId>.pdf`, a fresh id per write: a racing write never
  clobbers another, and a restore points the new version at the old object (storage counts it
  once). PW-9 keyed blobs by sha256; PW-10 changed that, because the key is needed before the
  body has streamed through the digest. The sha256 is still recorded on the version row. The
  helper in `packages/shared/src/r2-keys.ts` is the only place keys are built.

### D10 — Drive routes, quotas and uploads as built (PW-10)
- **Paths.** The drive lives under the baseline's `/v1/organizations/{org}/…`, not the design's
  `/v1/orgs/{org}/…`, so `api-edge` fronts it like every other worker. The folder listing is
  `GET /folders` (root) and `GET /folders/{fld}`, with a breadcrumb.
- **Quotas** come from the org's billing entitlements (`files.storage_bytes`,
  `files.max_file_bytes`, `files.versions_per_document`, quantity, null = unlimited), not
  from metering's usage rollups: storage is a level, not a sum of events. Usage is computed
  from the `files_*` tables. A plan that sets none, or billing being unreachable, gets the free
  tier (2 GiB, 100 MiB per file, 100 versions), never unlimited. Billing's internal-caller
  allowlist gains `files-worker`.
- **Rights.** `policy-engine` gains `files.read` (every org role but billing_admin),
  `files.write` and `files.delete` (owner, admin, builder). Folder and document grants come
  with sharing in PW3.
- **Uploads.** One request carries up to 95 MiB, streamed into R2 while it is hashed. Larger
  files use R2 multipart (10 MiB parts, 24 h to finish), and the completed object is checked
  against the sha256 the client sends.
- **The bucket (PW-11, PW-15).** `infra/terraform/cloudflare-r2` creates `pagewell-files-<env>`
  with the brokered `r2-data` token (W3), scoped to exactly those two names, so the bucket
  name drops the runner's `stg-`/`prod-` prefix that the other roots use. `files-worker`
  binds it from the `WIRING_CLOUDFLARE_R2` secret and deploys on push to `main`.
- **The edge (PW-12).** `api-edge` forwards the drive routes to `FILES_WORKER` with the actor
  headers, streaming bodies both ways; the drive has its own rate-limit family (300 per
  identity, 1,500 per org per minute: a multipart upload is a request per part). CORS admits
  the editor's workers.dev origin of the same environment, so the editor can open and save
  documents directly. Until files-worker deploys, the binding points at the fleet's
  placeholder Worker and the drive routes answer 503.

### D11 — The drive lives in the console; Open hands the editor a session by postMessage (PW-13)
- **Where.** The design's drive route `/o/:org/drive/:folder?` is `/orgs/:orgSlug/drive[/:folderId]` in
  the baseline console (plus `/drive/trash`), first in the sidebar in both profiles. It lists
  folders and documents with a breadcrumb, uploads by button or drop (multipart above 95 MiB,
  with progress), creates and renames folders, moves to trash, shows version history with
  download and restore, and shows storage used. Thumbnails in the listing come later: an
  `<img>` cannot carry the bearer token, so they need a fetch-to-blob path or signed URLs.
- **The editor's session.** The editor is its own origin (`apps/editor-web`) and cannot read the
  console's storage, and there is no shared cookie domain yet (D3). Open opens the editor in a
  new tab; when that tab posts `pagewell:hello`, the console answers that window only, at the
  editor's origin only, with the bearer token and the API base (`lib/drive.ts` `handoffReply`).
  The token never appears in a URL. It is the console's session token, not a narrower one:
  risk PW-N. A product domain with a shared cookie, or a short-lived editor token minted by
  identity-worker, replaces this.
- **The editor's side (PW-14).** `/edit/<doc_…>?org=<org_…>` asks the opener for the session as
  soon as the page loads, accepts it only from the console's origin and the opener window, for
  this org and this API, and keeps it in sessionStorage. The worker derives the paired API and
  console origins from its own host (`pagewell-editor-web-<env>` → `pagewell-api-edge-<env>`,
  `pagewell-web-console-next-<env>`), writes them into the page, and allows that API alone in
  `connect-src`. A stale save opens a dialog: save as a copy (it opens), reload, or keep
  editing. Each save sends a 36 dpi page-1 PNG and `text_extract`'s text, best-effort. The
  edit lease (`DocRoom`) is not built yet: concurrent editors are caught by `baseVersion` alone.

### D12 — The R2 bucket names drop the runner's prefix (PW-11)
The other Terraform roots name resources `${namespacePrefix}…` (`stg-`, `prod-`). The bucket is
`pagewell-files-<env>` with no prefix, because the brokered `CLOUDFLARE_R2_TOKEN` (`r2-data`,
created by the user, W3) is scoped to exactly those two names; the first plan named
`stg-pagewell-files-stage`, which the token could not have created.

### D13 — Sharing as built: one decision in policy, guests by verified email, plain token hashes (PW-16)
- **One decision.** `policy-engine` decides a folder or document action (`files.read`,
  `files.comment`, `files.write`, `files.delete`, `files.share`) from three facts files-worker
  gathers and sends in `context.attributes.files`: the principal (member, guest or link), the
  roles of the grants that reach the resource for that person, and the link's role. The org role
  is the floor (owner, admin, builder → editor; viewer → viewer; billing_admin → nothing); the
  widest of floor, grants and link wins. A link is read or comment only, whatever is stored;
  only members share. `tests/policy-engine` › permission matrix runs org role × grant set ×
  action (6 × 6 × 5) and link role × action against a table written from the design.
- **Inheritance at read time.** A folder grant is not copied down: `grantsReaching` walks the
  resource's folder chain in SQL, so a move changes inherited access with no rewrite.
- **Guests are people who sign in.** The design's guest "email verification" is the magic-link
  sign-in itself: a guest grant is matched to whoever signs in with that email (identity has
  proved it), and the first such sign-in is recorded (`verified_at`, `user_id`). There is no
  separate guest session or code.
- **Link tokens.** 32 random bytes, stored as plain SHA-256, without the design's pepper secret:
  a 256-bit token cannot be guessed from its hash, so the pepper would only add a secret to
  manage. Passwords are PBKDF2-SHA256 with a per-link salt.
- **`allow_download` is a viewer setting, not a control.** The bytes must reach the browser to be
  rendered; turning download off hides the button and nothing more.

### D14 — files-worker's sharing as built (PW-17)
- **Each route names what it needs.** Org-wide (`GET /folders`, recent, trash, quota, guests):
  members only, decided as before. On a folder or document: the grants that reach it for the
  caller (member id, or their verified email for guest grants) go to `policy-worker`'s
  effective-permissions with the org role; one call per resource per request, cached. An
  owner, admin or builder skips the grant read (no grant can widen an editor floor). Create,
  upload and move also check the destination folder (or the root, members only).
- **Uploads continue only for whoever started them**, and only while they may still write
  where the upload goes.
- **A guest's breadcrumb** starts at the highest folder shared with them; folders above it are
  never named.
- **Links** answer the linked document, or the linked folder's listing (`?folderId=` for a
  folder inside it, checked against the subtree), and `/content?documentId=`. Responses to a
  link holder blank the owner's user id. Opens are counted with day-salted hashes of the
  address and user agent; one `link.opened` audit entry per open of the link, not per folder
  browsed inside it.
- **Audit event ids are UUIDv7 with a counter inside the millisecond**, so two events written
  in one request (a guest invited, then granted) keep their order in the activity list, which
  is ordered by time and then id.
- **Invite emails (PW-19).** Sharing with a guest queues `files.shared` through
  notifications-worker (files-worker is an allowed internal caller): what was shared, the role,
  the sharer's message, and a button to the console's Shared with me. Once per share or role
  change; never for members (they find it in Shared with me); `notify: false` skips it.
- **At the edge (PW-19).** api-edge forwards the signed-in person's email (`x-actor-email`) to
  files-worker, routes `/guests`, the sharing sub-routes and `/v1/me/shared`, and serves
  `/v1/l/{token}[/content]` with no session in its own rate-limit family (`links`: 60 a minute
  per client address), forwarding only the link password and client hints. CORS allows the
  password header and exposes `x-pagewell-allow-download`. Reads use the edge's in-isolate
  limiter, so a determined guesser spread across colos gets more than 60 tries a minute at a
  link password: passwords are 8+ characters and PBKDF2-hashed (risk PW-O).

### D15 — The team profile is on (PW-18)
The bootstrap shipped the baseline's M0/Solo profile (`SOLO_MODE=true` in api-edge,
identity-worker, membership-worker and the console build): one invisible personal org per
user, no members, no invitations, a second org refused (`403 solo_profile`). Pagewell is
multi-org by the brief, so PW3 turns the team profile on everywhere. What changes:
- **Orgs have members, roles and invitations** (the baseline's console pages under Settings).
- **No org is created at sign-in any more**; a new user makes their first org at onboarding
  (always allowed). A second org follows the baseline's billing gate (`feature.multi_org`).
  Users who signed in under Solo keep the personal org they got then.
- **An org's home is its Drive** in both profiles (`orgHomePath`), and Pagewell's nav is Drive
  and Settings: the baseline's Projects and Usage are platform plumbing, still reachable by
  URL, not in the nav.

### D16 — Sharing in the console as built (PW-20)
- **Share dialog** (row menu → Share…, folders and documents): add people by email (a guest,
  unless the address is a member's) or by a member's user id from a list, with a role, an
  optional message and "email them"; people with access, the resource's own grants first (role
  change, remove) then inherited ones ("From <folder>", changed on that folder); links with
  role, expiry (never, 1, 7, 30 days), optional password and allow download. A new link's URL
  (the editor's `/l/<token>`) is shown once, to copy; existing links can only be turned off.
- **Gap: members have no names or emails in the console.** The baseline's members API returns
  user ids only, and its Members page shows them raw; the share dialog offers members the same
  way. Sharing by email always works (a member's email grant applies to them too).
- **Shared with me** (`/shared`, in the sidebar): items from any org, documents open in the
  editor, folders browse at `/shared/<org>/<folder>` with the path from the shared folder down.
  A person with no org of their own is not sent to onboarding on these pages, and after sign-in
  lands on Shared with me when something is shared with them.
- **Activity** (row menu, documents): the audit entries for the document, newest first, paged.
- **Guests** (Settings → Guests): list, with whether each has opened anything, and remove.

### D17 — The PDF runner as built (PW-23)
- **One route, no network.** `containers/pdf-runner` is `pdfcraft-cli` (built from
  `vendor/pdfcraft`, without its MCP server), the two OCR models named in PdfCraft's
  `ATTRIBUTION.toml` (downloaded and checked by SHA-256 at build), Tesseract (English) and qpdf,
  behind a small Node wrapper. `POST /run` takes the inputs **in the request body** and returns
  the outputs **in the response**, so the container needs no network at all, not even R2 (the
  design had it reach R2 through the wrapper); the Worker in front reads and writes R2.
- **Nothing from a request becomes a path.** Twelve fixed operations (OCR, compress, merge, split,
  extract, rotate, flatten, redact, sanitize, render, text, print), each a literal
  `pdfcraft-cli run --script` over files the wrapper names itself (`in-N.pdf`, `out/…`); options
  are validated into numbers, booleans and enums. The CLI also runs with `--root <jobdir>`.
- **Limits.** Pages are counted in a first pass and checked before the operation runs; CPU seconds
  and address space are capped with `prlimit`, wall time with a kill; each job gets a fresh
  directory, removed afterwards. Hard ceilings in the image; a request may ask for less.
- **Tested in its image in CI** (`.github/workflows/pdf-runner.yml`): run with no network, a
  read-only root, 3 GB and 256 processes; 19 checks, every PDF output through `qpdf --check` and
  a page count, a script naming paths outside `--root` refused with nothing written, and the
  page, memory and wall-clock limits each stopping a job. Also green locally against the same CLI
  and models (2026-11-28).
- **Deployed 2026-11-30 (PW-61; W4 closed).** The paragraph below is how it stood until then. A Cloudflare Container needs the Containers permission, which no
  declared token template grants.
### D18 — Jobs act through the drive; a Durable Object instead of a Queue (PW-24)
- **A job acts as the person who asked.** `apps/pdf-jobs-worker` keeps the job rows (migration
  `220_jobs_core`, with the actor's public id and verified email) and does every read and write
  through `files-worker` with that person's actor headers. The drive's rights, quotas, version
  conflicts and audit therefore apply to a job exactly as to the person: no second copy of the
  access rules. Creating a job checks read on the inputs and write where the result goes; a
  share removed before the job runs makes it fail with nothing written.
- **Results.** OCR, compress, rotate, flatten, redact and sanitize save the next version on the
  version the job read (a save in between: `version_conflict`, nothing written), or a new document
  beside it; merge, split and extract make new documents; render, text and print keep files for a
  day under `org/<orgId>/jobs/<jobId>/out/`.
- **A Durable Object per job, not a Queue.** The deploy token cannot create Queues (W4); a
  `JobRunner` Durable Object (SQLite-backed) runs the job from an alarm and retries an unreachable
  runner three times, backing off. The hourly sweep fails jobs running over 20 minutes and removes
  expired result files.
- **Limits** from billing entitlements (`jobs.pages_per_job`, `jobs.concurrent`,
  `jobs.cpu_seconds_per_job`; free tier 200 pages, 2 at a time, 120 CPU seconds), passed to the
  runner; a plan's unlimited is capped at the runner's ceilings.
- **Deploys without a runner.** `PDF_RUNNER` (the Container) is unbound until W4, so `POST /jobs`
  answers `503 runner_unavailable`; the rest of the API is live. api-edge routes `/jobs` (own
  rate-limit family) with the actor and email; the SDK has `client.jobs`.
- **Not yet:** progress through `DocRoom` (polling instead), metering container seconds.

### D19 — Tools and Print as built (PW-25)
- **Console:** row menu → Run a tool… (documents): the twelve operations with what each asks
  (pages as `1, 3-5`, degrees, every N pages, quality, documents to merge with from the same
  folder) and, for the versioning ones, next version or new document. Started jobs sit in a tray
  on the drive page, polled every 2 s until they end (toast, listing refreshed); a finished file
  result (print, text, page images) opens in a new tab through an authenticated fetch.
- **Editor:** Print (drive documents only) starts a `print` job on the version open in the editor,
  polls it, and opens the print-ready PDF in a tab opened by the click. Local files keep the
  browser's own print.
- **Without a runner** both say so ("Heavy tools aren't available here yet", "Printing from the
  server isn't available yet") instead of failing silently.

### D20 — Review data and anchors as built (PW-28)
- **Tables** (migration `240_review_core`, context `review`): `review_threads` (anchor JSON,
  version, open/resolved/outdated), `review_comments` (author, body, mentions; a deleted comment
  is blanked and keeps its place), `review_requests` and `review_request_reviewers` (by email; a
  request closes when every reviewer decided).
- **The server is the source of truth.** The editor's bridge emits no annotation-changed event,
  so the editor will not sync from the PDF: it shows server comments and sends new ones to the
  server (PW-30). This replaces the design's `annotationChanged` sync.
- **Anchors** (`packages/shared/src/anchors.ts`): a thread is carried to a newer version when its
  page still exists and its quote is still on that page (or, with no quote, the page's text is
  unchanged), else marked `outdated`, never moved to another page. It compares the text the editor
  stores with every save; without stored text, a thread is kept while its page exists. Carrying is
  conditional on the version it was at, so two readers carry it once.

### D21 — review-worker and the DocRoom as built (PW-29)
- **Acts through the drive**, like jobs: read to see, comment to write and resolve, write to remove
  another's comment, share to ask for a review or break a lease. The DocRoom is a class in
  review-worker, as designed; routes are org-scoped (`/v1/organizations/{org}/documents/{doc}/room`)
  rather than the design's `/v1/rooms/{doc}`.
- **Joining the room takes a ticket.** A browser cannot send an Authorization header on a WebSocket,
  so the editor asks `POST …/room/ticket` (with access) for a single-use ticket that lives 60
  seconds and opens the socket with it; the session token never goes in a URL. api-edge passes the
  upgrade straight through (a 101 is not re-wrapped) with only the WebSocket headers.
- **The lease** belongs to one connection, lasts 60 s unless renewed, ends on leave or by its
  alarm, and can be broken by anyone who may share the document (the design's "admin").
  New-version notices come from the lease holder's own save, not from files-worker.
- **Review requests share the document with each reviewer** as a commenter through the drive's
  share (guests invited as usual), email `review.requested`, close when everyone decided; a daily
  cron sends `review.reminder` to those who have not, near and after the due date.
- **Mentions email only people already in the conversation** (earlier commenters on the document,
  reviewers of an open request), so a mention cannot reveal a document's name to a stranger.
- **Threads and comments get time-ordered ids** (UUIDv7): two written in one millisecond keep
  their order. The frozen-clock tests caught it.
- **files-worker** gains `GET …/versions/{n}/text` (read) for carrying anchors.
- **On stage (2026-11-28), `tooling/e2e/review-stage.mjs`, 23 checks green** over real WebSockets
  through api-edge: ticketed joins (a used ticket refused, a stranger gets none), presence, the
  lease held by the owner and refused to a guest commenter, comments and replies live both ways,
  the new-version notice, a quoted thread carried to v2 and one on a changed page outdated, the
  reviewer's decision closing the request, the lease freed on leave, and the audit log.

### D22 — review in the editor as built (PW-30)
- **A side panel** in the editor for drive documents: the document's threads (as the server
  carried them), a comment on a page with the words it is about, replies, resolve and reopen.
  Every comment is rendered as text (`textContent`), never as HTML; the mocked test puts markup in
  a comment and checks it is shown, not run.
- **Comments are on a page, not a selection**: the editor's bridge does not report a selection or
  a click position yet, so the anchor is the page (`rect [0,0,0,0]`) plus the quoted words. The
  design's injection of server comments into the PDF view (with a marker stripped before save) is
  not built; the panel is the view.
- **The room from the browser**: a ticket per (re)connect, then a WebSocket to
  `wss://<api>/v1/organizations/{org}/documents/{doc}/room` (the editor's CSP allows the API's
  `wss:` origin). It reconnects with backoff and refreshes the threads on reconnect; a 404 on the
  ticket stops it.
- **The lease is a courtesy, not the guard.** The first person who may edit takes it and renews it
  every 20 s; Save is off for everyone else (a banner names the holder; "Take over" for those who
  may share). When the room cannot be reached, Save stays on and the drive's version check (409,
  save as a copy or reload) still stops one save overwriting another. The drive does not check the
  lease itself.
- **The room says hello** with who you are and what you may do, so the panel can leave you out of
  "Also here", and each lease event says whether it is this connection's (`mine`), so one person
  in two tabs edits in one.

### PW5 on stage (2026-11-28)
Every done-when of PW5, on the deployed stage:
- **Comments live in both browsers**: `tests/editor-e2e` › `cloud-live` › "two people in one
  document" (Chromium, two browser contexts, the real editor): the owner holds the lease, the
  second person (shared as an editor) has Save off and sees who is editing; a comment and a reply
  arrive live each way; the owner's save offers the other a reload; when the owner leaves, the
  other's editor takes the lease and Save comes back. The other two live editor tests still pass.
- **Lease handover and break**: the handover above, and `tooling/e2e/review-stage.mjs` (30 checks):
  an editor holds the lease, the owner (who may share) breaks it, the editor is told, the owner
  takes it; a commenter cannot take it; the lease is freed on leave.
- **Anchors on a changed page**: the same run saves version 2 with changed text: the quoted thread
  is carried to v2, the one on a page whose text changed is outdated and stays on its page.

### D23 — e-sign data as built (PW-31)
- **Migration `250_sign_core`** (context `sign`): `sign_envelopes`, `sign_envelope_documents`
  (version, SHA-256 and page count frozen at send), `sign_signers`, `sign_fields`, `sign_events`.
  Names follow the repo's `<context>_<table>` convention rather than the design's `sign.` schema.
- **Links and email codes are stored only as SHA-256 hashes.** A link lives 14 days (a resend or
  reminder issues a new one and kills the old), is spent when its signer signs or declines, and
  every link of an envelope dies when it is declined, voided or expires. An email code lives 10
  minutes and five wrong tries spend it.
- **Signing rules in the repository**: only a verified signer whose turn it is (sequential: the
  lowest routing order not yet signed), only their own fields, every required one; the field writes
  and the signer update are one atomic batch, conditional on the signer still being able to sign.
  One decline ends the envelope.
- **The evidence log is append-only twice over**: triggers refuse `UPDATE` and `DELETE` on
  `sign_events`, and each event's hash covers the previous one
  (`@saas/shared/evidence`: SHA-256 over prev hash, seq, kind, time and the canonical JSON payload),
  so `verifyChain` finds a changed payload, a broken link or a gap. Two writers of the same place
  are refused by the primary key (the second retries).
- **The migration splitter** (`D1ApiAdapter.splitStatements`, also what deploys use) now keeps a
  `CREATE TRIGGER … BEGIN … END` body whole; it split at every `;` before, which no earlier
  migration needed.

### D24 — completion in the runner as built (PW-32)
- **`sign_complete` is a runner operation**, as the design puts completion in the heavy-jobs
  path: the envelope's documents combined in order, each value placed with the engine's Fill &
  Sign (typed text and dates in Helvetica, typed signatures and initials in the script font, drawn
  ones from PNG/JPEG images sent with the job, checks), everything flattened into page content, a
  certificate page appended, then one invisible certification signature (no changes allowed)
  with the platform's digital ID: **PAdES B-B, SHA-256** (`ETSI.CAdES.detached`). The script
  reopens the signed file and lists its signature; the runner refuses to answer unless there is
  exactly one, covering the whole file, unchanged since.
- **The certificate page** names the envelope, title, completion time, each document with its
  version, page count and the SHA-256 of the bytes as sent, each signer with email, time and IP,
  the evidence log's head hash before completion, and the statement that this is a simple
  electronic signature. The **hash after** (of the signed file) cannot be on the file it hashes; it
  goes into the evidence log and the completion email instead (PW-33).
- **The digital ID never comes from a request**: the container reads `SIGN_P12_B64` and
  `SIGN_P12_PASSWORD` (Worker secrets, passed to the container), writes `sign.p12` into the job's
  directory for that job only, and masks the password in any error. No ID: `503
  signing_unavailable`. Text reaching the page is reduced to what the standard fonts draw.
- **Validated two ways, locally and in CI**: pdfcraft-cli's `sign_list` (one signature, not
  modified, certified) and poppler's `pdfsig` ("Signature is Valid", "Total document signed");
  one changed byte reads "Digest Mismatch" in pdfsig and `invalid` in pdfcraft. The CI job makes a
  throwaway self-signed test ID; the production ID is made when the runner is deployed (W4).

### D25 — sign-worker as built (PW-33)
- **Sender's API** under `/v1/organizations/{org}/envelopes` (the design's `/v1/orgs/…`, in the
  repo's own spelling): drafts, send, resend, void, evidence. Managing an envelope needs `share`
  on every document in it, asked of the drive as the person; seeing one: that, or being its
  sender. A list shows the caller's own envelopes.
- **Signer's API** under `/v1/s/{token}` with no account. Verification is an emailed six-digit
  code (the design's "email one-time code"); a signer sees only their own fields and the other
  signers' names and status, and opens a document only after verifying, always at its frozen
  version. The date field is set by the server to the day of signing. Explicit consent
  (`consent: true`) is required and recorded.
- **Completion goes through pdf-jobs-worker's internal route** (`POST /internal/sign-complete`, a
  service binding only; api-edge never forwards it) to the runner's `sign_complete`, so sign-worker
  never holds the digital ID. Hashes of the frozen versions are checked again before sealing. The
  sealed PDF is uploaded to the sender's drive as a new document, and a 30-day view-and-download
  share link goes to everyone with the sealed file's SHA-256 (the "hash after", D24).
- **Waiting is honest**: without a runner the envelope stays `completing`; the hourly run
  (`27 * * * *`) retries after five minutes, expires envelopes, and sends reminders with fresh links.
- **The sender's email** is kept on the envelope (`251_sign_sender`) for "from" and for the decline
  notice; signers' and sender's emails are six new templates (`sign.requested`, `.reminder`,
  `.code`, `.declined`, `.voided`, `.completed`).
- **Stage returns links and codes** in responses (`DEBUG_DELIVERY`, as login codes there); prod never.
- **On stage (2026-11-28), `tooling/e2e/sign-stage.mjs`, 39 checks green**: parallel and sequential
  envelopes signed through to `completing` by two signers with no account (codes inline on stage),
  the frozen hash, own-fields-only, documents only after verifying, spent links, the evidence chain
  verifying with every step, decline and void killing links, a stranger's 404s, and the audit log.
  Completion itself waits on the runner (W4).
- **Verified with the real runner locally**: a two-signer envelope (one drawn signature) went
  through the real `sign_complete`; the PDF in the sender's drive validates in poppler's pdfsig
  ("Signature is Valid", "Total document signed") with its certificate page.

### D26 — the signing page and the console's envelopes as built (PW-34)
- **The signing page is the editor's `/s/<token>`** (the design's `sign.<domain>/s/:token`, on the
  editor's origin for now): the document opens in the editor view-only, the signer's steps live
  in the side panel: email code, their fields (typed in a script face or drawn on a pad; drawn
  ones are sent as PNG), consent, sign or decline. At 390 px the panel sits under the document.
- **Request signatures… on a document in the drive**: signers (name, email), parallel or in the
  order listed, reminders every 3 days, and for each signer a page and a spot (bottom left,
  bottom right, middle left, top right) with an optional date under the signature. Spots are
  rectangles on a Letter page: **fields are not placed by drawing on the page yet** (the console
  does not render pages; the editor's bridge reports no click position). One document per
  request from the console; the API takes up to ten.
- **Envelopes** (new nav entry): the sender's envelopes with status, per-signer progress and
  times, the evidence chain's verdict, Resend, Void, and Open the signed PDF once completed.

### D27 — the remote MCP server as built (PW-35)
- **`apps/mcp-worker`, MCP over Streamable HTTP at `POST /mcp` on api-edge's origin.** Stateless:
  one JSON answer per request, no server stream (`GET`/`DELETE` are 405, which the transport
  allows); protocol versions 2025-11-25, 2025-06-18 and 2025-03-26; no batches. mcp-worker
  authenticates the bearer itself; the edge rate-limits per bearer (family `mcp`) and forwards.
- **A session is one org and one principal.** API keys (a service principal with a role in one
  org) now; OAuth tokens for a person in PW-36. A console session token is refused: MCP never
  guesses the org.
- **The compact surface is ten tools, not "ten plus `tool_search`/`tool_call` over
  pdf-tools.json".** `pdf_run` takes the heavy-job operations (the container executor), which
  covers the PDF work an agent does on stored documents; the full engine tool list reaches agents
  through the editor's in-browser chat (PW9). Drive search is by name (`?q=` on files-worker's
  recent list) until PW8's index.
- **Confirmations** are a tool result, not HTTP 428: `confirmation_required` with a single-use
  token (five minutes, bound to the principal, tool and canonical arguments; only its SHA-256 is
  stored, migration 260). Asked of `doc_share`, `sign_request` and `pdf_run` redact. An org
  switch to turn them off per key comes with the settings page (PW-37).
- **`sign_request` is for people only**: an envelope needs a sender with an email (signers are
  told who asked); an API key gets `person_required`.
- **Audit and metering per call**: `agent.tool_called` (category `mcp`; tool, client, outcome,
  document ids, never argument text) and one `mcp_calls` usage record.

### D28 — OAuth 2.1 for MCP clients as built (PW-36)
- **mcp-worker is its own authorization server**, not `workers-oauth-provider` (which needs a
  KV namespace and wraps the whole Worker): the same endpoints on D1 (migration 261), about 400
  lines. Protected-resource metadata (RFC 9728, also at `/mcp`'s path), authorization-server
  metadata (RFC 8414), dynamic registration of public clients (RFC 7591; PKCE only, no secrets),
  code with PKCE S256, refresh, revocation (RFC 7009), `iss` on the redirect (RFC 9207).
- **Cirrus identity signs the person in; the consent page is the console's** `/mcp/authorize`:
  `/oauth/authorize` checks the client and redirect (errors before that are shown, never
  redirected) and sends the person there; a person not signed in goes through `/login` and comes
  back. They choose the org; the approval is refused (404) unless files-worker lets them use the
  drive there, the same check every tool call meets.
- **Tokens**: codes 5 minutes and single use; access tokens 1 hour; refresh tokens 30 days, rotated
  on every use; a reused refresh token revokes the whole grant. All stored as SHA-256 hashes.
  Removing someone from the org cuts a live token off at once (the drive rechecks every call).
- **Redirect URIs**: https, http to loopback only, or a reverse-domain app scheme (RFC 8252).
- **CORS**: `/mcp` and the OAuth endpoints answer any origin without credentials (bearer tokens
  are never ambient), so browser-based clients such as the MCP Inspector work directly.

### D29 — the MCP settings page as built (PW-37)
- **Settings → MCP** (Developer group, after API keys): the server address; setup for Claude
  (custom connector), Claude Code (`claude mcp add --transport http`), Cursor (`mcp.json`) and
  API keys; **your connected apps** with Disconnect (ends every token of that connection); **API
  keys and confirmations** for whoever may manage keys (a switch per key, `mcp_key_settings`,
  migration 262; decided by policy-worker with the API-key rules); the tool list with
  read-only / asks-first / people-only marks.
- **Trust applies to API keys only.** A person's OAuth connection always confirms sharing,
  sending and redaction; the design's "confirmations off for that API key" is exactly this.
- **The guide** is `apps/mcp-worker/docs/connect.md`; the public docs site comes in PW11.

### D30 — chat with documents as built (PW-39)
- **The index is in D1, not Vectorize.** The workspace's deploy token cannot create a Vectorize
  index (the same scope gap as W4), and Ask always searches a known, small set of documents (the
  ones named, or the person's 30 most recent), so exact scoring over exactly those versions'
  chunks is fast and simpler to prove safe: no query ever reads a chunk outside the readable set.
  Vectors are 768-dim `bge-base-en-v1.5`, quantized to 8 bits (1 KB base64 per chunk); the score
  adds a small exact-word bonus for names and numbers. Swapping in Vectorize later changes only
  `chunksFor`.
- **Models are Workers Free plan models**: answers `@cf/google/gemma-4-26b-a4b-it`, embeddings
  `@cf/baai/bge-base-en-v1.5`, both through AI Gateway's `default` gateway (created on first use)
  with `collectLog: false`, so no prompt (document text) is stored in gateway logs. Model ids are
  vars.
- **Text comes from the drive's stored page text** (the editor stores it when a version is saved;
  PW-40 makes it store it on open too). A document without text is reported in `withoutText`;
  scanned PDFs need OCR (a runner job, W4).
- **Indexing is on first ask** per document version; a daily sweep drops replaced versions and
  deleted documents. Questions and answers are not stored (no chat history yet), so retention of
  conversations is moot; usage is metered (`ai_asks`, `ai_tokens`) and capped per org per day
  (`ai.asks_daily`, free tier 50).
- **BYOK is not built** (an org's own OpenAI/Anthropic key): it needs a per-org data-key wrapping
  secret and the AI settings page; recorded in GAPS.

### D31 — Ask in the editor as built (PW-40)
- **The Ask panel** (toolbar "Ask", drive documents): the open version's text is stored first if
  the server has none (extracted by the engine in the browser), then the question goes to `/ask`
  for this document. The answer is text; its [n] markers become citation buttons.
- **A citation shows its page in the panel, highlighted**: the engine renders the page
  (`page_render`, 72 dpi, one pixel per point) and finds the quote (`text_find` from that page),
  and the panel draws the match's rectangles over the picture. **The editor's canvas does not
  scroll to the page**: that needs a host hook into the engine's view (an upstream patch, which
  is a last resort); recorded in GAPS.
- **Reasoning off** for the answer model (`chat_template_kwargs.enable_thinking: false`; the var
  `AI_CHAT_THINKING=on` turns it back on).
- **Chunking fix**: a page's last sentence no longer starts an extra chunk (short pages were
  indexed twice and cited twice). The index key now carries a chunker version, so stage re-indexes;
  the sweep drops rows of an older key.
- **The golden eval** (`tooling/e2e/ai-eval.mjs`): five generated documents, thirty questions,
  asked across all five; a question passes when every citation is on the page holding the fact.
  Baseline on stage before this PR (reasoning on): **30/30 = 100%**, median 11.5 s per answer.

### D32 — the assistant's loop as built (PW-42)
- **The loop runs in the editor; the model runs in ai-worker.** `POST /agent` is one step: the
  editor sends the conversation (it keeps the history), ai-worker adds the system prompt and the
  document's name and page count, calls the model with the tool catalog, and returns text plus
  tool calls checked against the catalog (unknown tools and arguments that do not fit the schema
  are dropped). The editor runs each call and sends the results back as the next step. No
  conversation is stored server-side.
- **One tool catalog** (`@saas/contracts/agent`): twelve tools with compact schemas written for
  the model, each mapped to one engine tool (run in the browser on the open document) or an API
  call (comments, signature requests). `delete_pages`, `apply_redactions` and `request_signature`
  carry `confirm: true`: the editor asks the person before running them.
- **Provenance**: a save made with the assistant sends `x-pagewell-provenance` (the conversation id
  and the edit tools used); files-worker accepts it only from a person, records the version as
  `actor_kind = agent` with the provenance, and the audit entry says "with the assistant". It keeps
  numbers and names only: a redaction keeps its pages, not the words; a form fill keeps field names,
  not values.
- **Quota**: `ai.agent_steps_daily` per org (free tier 200), metered as `ai_agent_steps` (and
  `ai_tokens`); audit records the proposed tool names, never the conversation.

### D33 — the assistant in the editor as built (PW-43)
- **The panel is "Assistant", with two tabs: Ask (PW8) and Edit.** Edit runs the loop in the tab:
  the person's request → `/agent` → each tool call runs → results go back → until the assistant
  answers without tools (at most eight steps per request). The conversation lives in the tab.
- **Each change is a card**: what it does in words, its state, and **Undo** on the latest change
  only (the editor's history is a stack; the toolbar's Undo and the card's are the same step).
  Read tools show as done; failures show the engine's message and go back to the model.
- **Confirm cards** for `delete_pages`, `apply_redactions` and `request_signature`: the step waits
  for Yes/No; No goes back to the model as declined.
- **Engine tools run on the open document** through the bridge (the same executor as before);
  comments go to the review API, signature requests make and send an envelope (refused while the
  document has unsaved changes, so signers get what was saved).
- **Saving after assistant changes** sends the provenance (the conversation id and the edits not
  undone); the record starts again after the save. The console's versions list shows it ("Made
  with the assistant: rotated page 2 by 90°; filled 2 fields (Full name, Company)").

### D34 — spaces as built (PW-46)
- **In ai-worker**, beside Ask: a space is 1–20 documents, a name, an optional assistant prompt
  and a summary. Putting a document in a space shares it with anyone holding a link, so it needs
  `share` on it; only the creator manages the space.
- **Visitors read through the creator's access**: every read (the document list, a document's
  bytes, the text Ask searches) goes to files-worker as the creator, so a document the creator
  can no longer read (trashed, unshared) leaves the space at once. A visitor's ask is Ask limited
  to the space's documents, with the owner's prompt placed after the rules (it cannot replace
  them), counted against the org's daily ask quota.
- **Links** are random 256-bit tokens (only their SHA-256 is stored), optionally expiring, revoked
  one by one or all at once when the space is deleted.
- **Views** record what each visitor (a random id their browser keeps, and the name they give)
  did: opened the space, viewed a document, asked — with the pages the answer cited, **never the
  question's text**.
- **The summary** is written on request from the start of each document (indexed as Ask does).

### D35 — the space pages as built (PW-47)
- **The visitor's page is the editor's `/space/<token>`**: the space's name, who shared it, the
  summary and its documents beside the canvas; documents open read-only and **switch in place**
  through a new bridge call, `replace()` (closes the open document's tab, shows the next one; the
  bridge used to add a tab per open, and the engine kept working on the first). Questions go to
  the space; a citation opens its document and shows the cited page, rendered by the engine, with
  the sentence highlighted. The visitor's id is random and kept in the browser; a name is optional.
- **The console's Spaces page** (nav "Spaces"): make a space from up to 20 drive documents with an
  optional assistant prompt; a space's page writes the summary, edits the prompt, makes and turns
  off links (the link shows once, to copy), and lists visitors — name, opens, asks, documents
  read, pages cited.
- **The editor bundle was rebuilt** for the bridge change (the Rust lane, dispatched on the branch)
  and re-pinned.

### PW10 status (2026-11-29)
- **A space made from 3 documents is shared by link; a guest asks a question and gets cited
  answers only from those documents**: done. `tests/editor-e2e` › `spaces-live` on stage (3 runs
  green): the owner makes a space of three generated documents and a link; a fresh browser with no
  account opens `/space/<token>`, asks "How much does the Pro plan cost per seat?", and the answer
  cites Pricing.pdf page 1 with the page shown highlighted; a fourth document in the org with the
  same words ("Internal costs") is never cited. `tests/ai-worker` proves its text never reaches the
  model.
- **The owner sees the guest's view**: done. The same run checks the views API (opened, viewed a
  document, asked with the cited pages, all within the space) and the console's space page: the
  visitor "Gina", "Read: Pricing.pdf, Security.pdf", "Answers cited: Pricing.pdf p. 1". Questions
  themselves are never stored.

### PW9 status (2026-11-29)
- **The scripted scenarios pass in the editor**: done. Mocked, on the real engine in Chromium
  (`cloud.spec` › assistant: reorder and rotate with undo, form fill, comment, redact with No then
  Yes, signature with confirmation), and **with the real model on stage**
  (`assistant-live`: reorder, rotate, fill a form, comment on page 3, redact a term with
  confirmation then save, request a signature with confirmation): **6/6 in each of three runs**.
  The first live run found the model quoting form field names; the editor now strips the quotes.
- **…and via MCP**: partly. Through MCP an agent can comment (`comment_add`) and request a
  signature with a confirmation (`sign_request`, people over OAuth), both verified on stage
  (`mcp-stage.mjs`). Reorder, rotate, fill and redact-by-term are `pdf_run` jobs in the
  pdf-runner: built and tested on the runner (unit tests; the image tests run in CI, and against a
  local runner: move, fill and redact by term pass), reachable from `pdf_run` (`tests/mcp-worker`),
  with redaction terms and form values scrubbed from a job when it ends. They run on stage once
  **W4** clears.
- **Every agent-made version shows its provenance**: done. A save after assistant changes is
  recorded as the agent's with its tools (no document content); the console's versions list says
  what the assistant did; the live redact scenario checks the saved version on stage.
- PW9 gets its ✅ when the MCP job scenarios pass on stage after W4. **✅ 2026-11-30**: `tooling/e2e/mcp-jobs-stage.mjs` on stage, 24/24: an agent's API key moves, rotates, fills and redacts (a person approves the redaction in the console) through `pdf_run`; each result is checked in the saved version (page order and the redacted term in the text, rotation and the form value with qpdf), and the finished jobs keep no values or terms.

### PW8 status (2026-11-29)
- **The golden eval scores ≥ 90% citation correctness**: done. `tooling/e2e/ai-eval.mjs` on
  stage (five generated documents, thirty questions asked across all five; a question passes only
  when every citation is on the page holding the fact): **30/30 = 100%** with reasoning on
  (median 11.5 s) and again **30/30 = 100%** after PW-40 with reasoning off (median 7.3 s).
- **A test proves a user can never retrieve chunks from a document they cannot read**: done.
  `tests/ai-worker` records every prompt sent to the model: another org's document is a 404 and
  its text never appears in a prompt; a guest on one document can ask about that one only, even
  with the org's other documents indexed; a trashed document is a 404.
- **Usage is metered per org**: done. Every ask writes `ai_asks` and `ai_tokens` usage records for
  its org, and the org's daily quota (`ai.asks_daily`, free tier 50) is enforced from them (402).
- **In the real editor on stage** (`tests/editor-e2e` › `ask-live`): a document with no stored
  text is opened, the editor stores its text, the real model answers with a citation, and page 3
  shows with the quote highlighted.
- Recorded gaps: BYOK keys, AI on/off per org, Ask from the console, the canvas scrolling to a
  citation, streaming.

### PW7 status (2026-11-29)
- **MCP Inspector conformance passes**: done. `tooling/e2e/mcp-conformance.mjs` on stage, with an
  API key: the Inspector CLI (2.15.0) lists the ten tools, calls `drive_search`, and reads a
  `not_found` tool error as `isError`; the MCP conformance suite (0.1.16) passes
  `server-initialize`, `ping` and `tools-list` (6/6). The suite's other scenarios need its own
  test tools, prompts or resources, which this server does not have.
- **A client connects with OAuth on stage and completes "find the invoice from Acme, extract pages
  2–3, share with Rahul as viewer"**: partly. Through the real console in a real browser
  (`tests/editor-e2e` › `mcp-live`) a client registers, the person allows it on the consent
  page, and with its token it finds the Acme invoice and shares it with Rahul as viewer after a
  confirmation; `mcp-stage.mjs` (43 checks) covers the same flow by API with refresh, reuse and
  revocation. **Extract pages 2–3** runs as a job in the pdf-runner, which is not on stage until
  **W4**; locally the tool runs it end to end (`tests/mcp-worker`). Connecting the real Claude app
  is the owner's check (Settings → Connectors → the server address), not scriptable here.
- **Isolation tests pass per tool; every call is in the audit log**: done (`tests/mcp-worker`:
  each document tool answers `not_found` for another org's ids; one `agent.tool_called` audit
  entry and one `mcp_calls` usage record per call; on stage another org's key gets `not_found`).
- **Disconnect stops an app at once**: done; `mcp-live` checks it on stage (3 runs green). A
  first run looked like a ~4 s stale read after Disconnect; it was the test checking before the
  Disconnect request had finished (the page behind the confirm dialog is hidden from the
  accessibility tree, so "the list is gone" passed early). The test now waits for the outcome.
  mcp-worker also reads D1 through a `first-primary` session, a safeguard so revocations are seen
  at once if read replication is ever turned on; it was not the cause.
- PW7 gets its ✅ when the extract step passes on stage after W4. **✅ 2026-11-30**: `mcp-stage.mjs` 51/51 on stage; `pdf_run` extract is followed with `job_status` to succeeded.

### PW6 status (2026-11-28)
- **Two signers complete an envelope in both orders, end to end on stage**: partly. On stage, both
  orders run to `completing` through the API (`sign-stage.mjs`, 39 checks) and through the real
  signing page in two browsers, one at 390 px (`cloud-live` › "two signers sign…"). The seal
  itself runs in the pdf-runner, which is not on stage until **W4** (Workers Paid and a Containers
  token). Locally, a whole envelope through the real runner completes (`tests/sign-worker` with
  `RUNNER_URL`).
- **The completed PDF's signature validates with pdfcraft-cli and poppler**: done, locally and in
  CI on the runner image (`sign_list`: one certification signature, unmodified; `pdfsig`:
  "Signature is Valid", "Total document signed").
- **The evidence chain verifies, and a tampered PDF is detected**: done. `verifyChain` finds a
  changed payload, a broken link and a gap (`tests/db`); the table refuses changes; stage's
  evidence verifies; one changed byte in a sealed PDF reads "Digest Mismatch" (pdfsig) and
  `invalid` (pdfcraft).
- PW6 gets its ✅ when the first item passes on stage after W4. **✅ 2026-11-30**: `sign-stage.mjs` 43/43 on stage waits for completed and checks the sealed PDF (a certifying PAdES signature and the certificate page); poppler's `pdfsig` says "Signature is Valid", signed by *Pagewell Signing (stage)*, total document signed. The certificate issuer is unknown to poppler, as expected of a self-issued ID (a CA/AATL certificate is in the backlog).

## OWASP review of PW5–PW10 (PW11, 2026-11-29)
A review independent of the code's author read the comments and rooms, e-sign, MCP and its
OAuth server, Ask, the assistant, spaces and the editor's rendering. Findings and where each went:

| # | Finding | OWASP | Status |
|---|---|---|---|
| 1 | Signer email code: the per-code count reset with every new code, and a check-then-count let parallel guesses past five | A07 | **Fixed in PW-57**: tries reserved atomically; 10 wrong codes and 10 codes per link, reset only by a new link |
| 2 | MCP confirmations go back to the agent, so text in a document could make it confirm its own share or signature request | A04/A01 | **Fixed in PW-58**: a person approves each call in the console (OAuth: whoever connected; API key: an admin); the token waits until then |
| 3 | Space visitors spend the org's daily questions, so a link holder can use them all up | A04 | **Fixed in PW-60**: each space answers at most 25 visitor questions a day |
| 4 | The edge's idempotency replay is keyed by route shape, not by caller or link token | A01 | **Fixed in PW-63** (the platform's H3 fix, orun-cloud #2271): the replay is filed under the resolved caller (subject and editor scope, hashed); a request that resolves to no one (no bearer, a link token, a bad token) is never looked up or stored |
| 5 | A live-room socket keeps receiving after the person's access is revoked | A01 | **Fixed in PW-64**: while anyone is connected the DocRoom asks the drive, as each person, every 5 minutes; a revoked person is disconnected (4003) and loses the lease, a downgraded one loses edit and break rights in place. A change on the document itself (grant, role, move, trash) re-checks the room at once (PW-74); an org-wide change (a member removed, a folder grant revoked) within 5 minutes |
| 6 | The OAuth authorize endpoint redirects an unknown-but-registered client's errors without the person | A01 | **Fixed in PW-60**: an error page, never a redirect, before consent |
| 7 | The editor assistant's `add_comment` needs no confirmation | A04 | **Fixed in PW-60**: `add_comment` asks first |
| 8 | Space links never expire by default; the space is not re-checked against the creator's share right | A01 | **Fixed**: links default to 30 days (PW-60); a visitor sees, opens and asks about only the documents the creator may still share, checked on every request (PW-65) |
| 9 | A reused OAuth code does not revoke tokens already issued from it | A07 | **Fixed in PW-60**: a reused code ends the grant it made (migration 303) |
| 10 | Link tokens in URL paths reach Workers logs if observability is on | A09 | **Fixed in PW-66**: every worker sets observability explicitly with invocation logs off, so no request URL (and no link, space, signing or room token) is stored; our own logs stay on and name route families, never paths |
| 11 | The provenance header is the client's claim | — | Accepted: attribution only, sanitised |
| 12 | An editor token's routes were checked by path only: POST /jobs, /ask, /agent and /envelopes name their documents in the body, so a token for one document could run a text or render job on, or ask about, any other the user can read (found 2026-12-01) | A01 | **Fixed in PW-69**: for an editor token the edge reads those bodies (from a clone) and requires every documentId / documentIds entry to be the token's document, and at least one; otherwise 404 before any worker |
| 13 | identity-worker answered on its public workers.dev URL (every other internal worker sets `workers_dev: false`), and its API-key routes take the caller from `x-actor-*` headers that only api-edge may set: anyone knowing an org id and an owner's user id could forge them and mint an API key (found 2026-12-01; same baseline gap in BrokeCRM and Pixvault) | A01, A05 | **Fixed in PW-90**: `workers_dev: false` on stage and prod; a config test pins it for every internal worker |

Checked and sound: org scoping and 404s in every review, sign, MCP, AI and spaces handler;
single-use hashed tickets, links, codes and confirmations; PKCE S256 only, exact redirect URIs,
rotating refresh with family revocation; spaces read as the creator and only their documents;
no tool calls for visitors; questions not stored; editor rendering uses text nodes only; no
secrets or document text in logs; no fetches to URLs from input.

## OWASP review of PW2–PW4 (PW-26, 2026-11-28)
Asked for by the user for every build from now on; each PR states the areas it touches.
- **A01 Broken access control.** Every drive, sharing and jobs route decides from org role and
  grants through policy; another org's id, or no access, is the same 404. Covered by the route
  permission matrix, isolation tests in every worker, and the stage runs. Jobs act as the person
  through files-worker, so they cannot widen access. No change needed.
- **A02 Cryptographic failures.** Link tokens 256-bit random, stored as SHA-256; link passwords
  PBKDF2-SHA256 (100,000 iterations, per-link salt), compared in constant time. No change needed.
- **A03 Injection.** All SQL is parameterised; email templates escape names and messages and allow
  only plain https links; the editor's folder picker builds DOM with textContent; file names in
  Content-Disposition are percent-encoded; the runner turns no request value into a path or a tool.
- **A04 Insecure design / A07 Authentication.** Link-password guessing was limited per colo only
  (risk PW-O). **Fixed:** 10 wrong passwords in a row lock a link for 15 minutes, whoever guesses
  (migration `230_files_link_lockout`, `link.locked` audited). Open: the editor holds the console's
  token (risk PW-N, decide by PW11). **Closed in PW-51:** a document-scoped editor token.
- **A05 Security misconfiguration.** **Found:** the console sent no security headers; API
  responses had no CSP or nosniff. **Fixed:** every api-edge response gets
  `default-src 'none'; frame-ancestors 'none'; sandbox`, nosniff, DENY framing, HSTS and
  no-referrer; every console route gets a CSP (self-only scripts, no plugins, no framing), DENY
  framing, nosniff, HSTS, a permissions policy and `same-origin-allow-popups` (keeps the editor
  handoff). Thumbnails must now be real PNG or WebP by their magic bytes.
- **A06 Vulnerable components.** **Found:** the console's Next.js 15.0.3 has critical advisories
  (RCE in the React flight protocol, middleware authorization bypass) and @opennextjs/cloudflare
  1.0.4 high ones (SSRF). **Fixed in PW-27:** Next 15.5.29, React 19.2.9, @opennextjs/cloudflare
  1.20.19 (its own @opennextjs/aws 4.2.1; the direct 3.6.2 pin is gone), wrangler 4.150. `pnpm
  audit --prod` went from 86 advisories (6 critical, 32 high) to 5 (no critical; high: postcss
  inside Next's build-time CSS tooling, which does not run in the Worker, and zod 3's
  oversized-collection DoS, which needs a zod 4 migration, recorded in GAPS).
- **A08 Integrity.** pdf-runner's base images are now pinned by digest; the OCR models were already
  checked by SHA-256; the editor bundle is content-addressed and pinned.
- **A09 Logging.** Every drive change and share event is audited (including link opens and locks);
  logs never carry document text, names or keys.
- **A10 SSRF.** The runner has no network; the jobs worker reaches only bound services (and a
  configured RUNNER_URL); no user-supplied URL is fetched anywhere.

## PW3 on stage (2026-11-28)
- **API, `tooling/e2e/sharing-stage.mjs`, 47 checks green** (twice: before and after the viewer
  deployed). An owner, an org viewer joined by invitation, a guest outside the org, and a second
  org's owner, with a generated PDF:
  - team profile: nothing is made at sign-in; an invitation is sent and accepted;
  - the viewer reads but cannot write by role; an editor grant on a folder lets them edit inside
    it and nowhere else;
  - a guest shared with by email opens what is in the folder and nothing else, cannot edit, see
    the root or share; Shared with me and their access are right; they are verified on first open;
  - the access list shows both grants as inherited from the folder;
  - a password link: `401` without or with a wrong password, opens with it (owner blanked),
    content `no-store` with download off, read only; revoked, **the very next request is `404`**;
  - isolation: the guest's grant means nothing in org B; org B's owner gets `404` on five org-A
    routes; removing the guest cuts their access at once;
  - the document's activity and the org's audit log (`category=files`) hold every share event,
    and never the link token.
- **Editor, `specs/cloud-live.spec.mjs`, green in Chromium against stage:** the PW2 drive run
  (now making its own org under the team profile), and a real link: the viewer asks for the
  password, opens the document view only with Download offered, and after the link is turned off
  a reload says it no longer works.
- **The PW2 drive run** (`drive-stage.mjs`, 44 checks) is green again under the team profile.

## PW2 on stage (2026-11-28)
- **API, `tooling/e2e/drive-stage.mjs`, 44 checks green.** Two throwaway users in their
  provisioned orgs, a generated PDF:
  - upload into a folder → v1, bytes round-trip;
  - save on base 1 → v2; a second save on base 1 → `409 version_conflict` (current 2);
  - thumbnail and text stored and served;
  - restore v1 → v3 with v1's bytes, v2 still readable;
  - a 10 MiB + 4 KiB multipart upload completes intact;
  - a 101 MiB file → `402 quota_exceeded (file_size)`; a non-PDF → `415`;
  - ten cross-org probes (org A's routes as the other user, org A's ids under org B) → `404`, and
    the document is unchanged; no session → `401`;
  - trash a folder: its document is marked trashed and its content is not served; restore brings
    it back; the quota counts the bytes; CORS admits the editor origin.
- **Editor, `tests/editor-e2e/specs/cloud-live.spec.mjs`, green in Chromium.** Nothing faked but
  the console page that hands over the session, on the console's real origin:
  - the real editor opens the uploaded document at v1;
  - a page delete and Save → v2 on the drive with 4 pages, and a thumbnail;
  - another writer saves v3, the editor's next save shows the conflict dialog, and Reload opens v3;
  - restore v1 → v4 with v1's bytes.
- **Sign-in on stage.** The magic-link code comes back inline there (`DEBUG_DELIVERY=true`; prod
  sends email). New users get one organization at sign-in, and a second is refused without a
  plan (403), so the checks use the provisioned org.

## W4 closed (2026-11-30)

- **The grant.** The connection's parent token already held Workers Containers Edit; the platform
  template `workers-containers-deploy` (orun-cloud #2431) mints from it. The project has its own
  `CLOUDFLARE_API_TOKEN` from that template, shadowing the workspace's `workers-deploy` one: the
  stack binds one Cloudflare token per deploy lane and cannot give a single component its own, so
  every Pagewell worker deploy now also holds Containers Edit (GAPS). **Since PW-76** (stack-tectonic
  0.24.0, `deployTokenEnv`) only pdf-jobs-worker deploys with `CLOUDFLARE_CONTAINERS_TOKEN`; the
  project-level override is removed after that deploy, so the rest go back to `workers-deploy`.
- **The runner.** `PdfRunner` (Container class in pdf-jobs-worker, bound as `PDF_RUNNER`): one
  instance per job, `standard-1`, no internet, stopped 10 s after its job, at most 5 (stage) or 10
  (prod). The image is the tested one: the pdf-runner workflow publishes it to the
  `runner-artifacts` release named by its source hash; `runner/runner-image.pin.json` pins it by
  sha256 and pre-deploy pushes it to Cloudflare's registry (PW-61).
- **The signing IDs.** One per environment, made with `sign_id_create`, stored as orun secrets
  `SIGN_P12_B64` / `SIGN_P12_PASSWORD` on stage and prod, never printed or kept.
- **Capacity.** The first live runs failed back-to-back jobs with `runner_unavailable`: finished
  instances stayed awake 2 minutes and used up the instance cap. Fixed in PW-62.
- **Verified on stage:** jobs 22/22, e-sign 43/43 with a valid seal, MCP 51/51, MCP jobs 24/24.
