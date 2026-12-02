# Pagewell ledger

Read this first on every resume. Then the notes file
(`~/openproduct/pagewell-factory-notes.md`, outside the repo), `~/openproduct/pagewell-WAITING.md`,
`task_get pagewell-pdf-workspace`, `specs/epics/pagewell-pdf-workspace/IMPLEMENTATION-STATUS.md`,
`feature-matrix.md` and `gh pr list --state all`.

## Status (2026-12-01)

Phase A done: workspace `ws_52SNF622` in `openproduct-6ny98czp` (the user's
decision, superseding `openproduct-sms84q22`), cirrus-baseline bootstrapped
in ~6 min, stage and prod healthy. Epic EP-2 minted with PW0–PW11.
PW0 ✅, PW1 ✅, PW2 ✅ (#11–#18), PW3 ✅ (#19–#25, gaps register #26), PW4 ✅ (#27–#30; runner on Cloudflare Containers #71, capacity #72), PW5 ✅ (#33–#37), PW6 ✅ (#38–#43; sealed on stage after W4), PW7 ✅ (#44–#48; pdf_run on stage), PW8 ✅ (#49–#51), PW9 ✅ (#52–#56; MCP jobs on stage #72), PW10 ✅ (#56–#58). PW11 in progress (#59–#79): W4 closed 2026-11-30; review findings #4 #5 #8 #10 fixed and #12 found and fixed; Ask works without the editor (PW-67). Left for the owner: a product domain, an email provider.

## Inputs actually used

| Input | Value |
|---|---|
| Account | `openproduct-6ny98czp` / `ws_6NY98CZP` (user's choice 2026-11-27; the brief's `ws_SMS84Q22` was not accessible) |
| Workspace | `Pagewell` / `pagewell` = `ws_52SNF622` (`org_36c20281c4bd4c5aae5ddb672ccb83bf`), public |
| Cloudflare connection | `int_4da7181983a946dbbc3bb62a9aae9a6c` (Vijayakrishnan12994's account); `nexo` is revoked in this account |
| workers.dev subdomain | `vijayakrishnan12994` (verified against a live product on the same connection) |
| GitHub connection | `int_e4aad5421dea4f2c85f65f75f05e9faf` → `GITHUB_OWNER=vijayakrishnans` |
| Repo | `vijayakrishnans/pagewell` (public) |
| Baseline | `cirrus-baseline` `baseline-v28` (successor of retired `cirrus`; PW-K) |
| `PDFCRAFT_REF` | `storytold/pdfcraft` `v0.22.0` = `ac140f809d554981a5276d748e6193fcf4d4bdfa` |
| Domain | `pagewell.app` not registered; not passed to the build (workers.dev until it exists) |
| Epic | `pagewell-pdf-workspace` = EP-2 (`epc_AVSWKTJE`), cluster `PW` (PW0–PW11) |

## Skill revisions run under (skills_list, 2026-11-27)

| Skill | rev |
|---|---|
| orunbase | `sha256:fe17c72a27677ad7935fb59f4e74076038d5bf6f95639eebcbaf175087f32404` |
| software-factory | `sha256:ac5be0858451337cddf64fe65be336be119dd17a5d11aff776c918b73af1dc35` (same as the prompt's pin) |
| orun-cli | `sha256:8c475ab27e312b0f7bf78453bab1ee64d9c8f77d033a3c9986a654b85ec229d9` |
| planning | `sha256:6caf76f6fc7099f355761e45d23afcaf59ccc7b8458af81def0b4d95f49c0f63` |
| design-authoring | `sha256:e6ed5ba1b93ec7d9f2900fcae69b7e7b54db92094f4f1a60f746f38c1c3ed975` |
| initiative-lifecycle | `sha256:9ed675c8927140e4aee5f64cc21521cf1889af9d45b86b89dee68d92b3a13085` |
| milestone-loop | `sha256:8a814c285a9f30d0a4d2c91521ac513aed0f532ff18bdc3fb4e30ccf840c2293` |
| task-branch-pr | `sha256:83c7d906a21d7919290364e9e5fa429b84947cab4f70c7083f456c80f1f6ebfd` |
| pr-provenance | `sha256:ea0af746b15ef259878c1573ea57faf427f160a43f7cfcbf94516a434f682b43` |
| mcp-tools | `sha256:d070d616a00b1fe03e17062e1daf4c95d05509090b2b563f9a511f268938e73a` |

## Decisions

- 2026-11-27: milestone table pre-approved by the user in the prompt.
- 2026-11-27: build on `cirrus-baseline` v28, not retired `cirrus` (PW-K).
- 2026-11-27: `PDFCRAFT_REF = v0.22.0`, the latest release; licence taken under Apache-2.0.
- 2026-11-27: the editor bridge drives upstream's host hooks (`startup_inbox`, `host_save`, `host_dirty`, the `ui.command` control channel) from its own wasm entry, plus two small upstream patches (P1, P2) (PW-B).
- 2026-11-27: the editor bundle is built by the Rust lane and pinned by `apps/editor-web` (D6); deploys never compile Rust.
- 2026-11-27: the editor's wasm is built with `profile.web` (opt-level z, rendering crates at 3, fat LTO); `wasm-opt` is not used (D7).
- 2026-11-27: e2e runs on `ubuntu-24.04` (Playwright has no 26.04 build yet), with Firefox headed under Xvfb on Mesa's software GL; the page tells users without WebGL2 why the editor can't start.

## Live URLs

- api-edge: https://pagewell-api-edge-stage.vijayakrishnan12994.workers.dev/health · https://pagewell-api-edge-prod.vijayakrishnan12994.workers.dev/health
- console: https://pagewell-web-console-next-stage.vijayakrishnan12994.workers.dev · https://pagewell-web-console-next-prod.vijayakrishnan12994.workers.dev
- repo: https://github.com/vijayakrishnans/pagewell (public)
- editor: https://pagewell-editor-web-stage.vijayakrishnan12994.workers.dev/edit/local · https://pagewell-editor-web-prod.vijayakrishnan12994.workers.dev/edit/local (prod from PW-49)
- site: https://pagewell-site-stage.vijayakrishnan12994.workers.dev · https://pagewell-site-prod.vijayakrishnan12994.workers.dev (from PW-53)
- prod smoke: `node tooling/e2e/prod-smoke.mjs` (12 checks, no account; `PW_ENV=stage` for stage); daily in `.github/workflows/prod-smoke.yml`

## Milestones (Orunbase ids)

PW0 mls_QNVAF2QE · PW1 mls_3F6D2YPV · PW2 mls_3QY0GJGR · PW3 mls_48B1ECZE · PW4 mls_G729QMCQ · PW5 mls_Q1Q8HG96 · PW6 mls_MWFCYFNF (holds PW-31…34; mls_NM1NY4M0 is an empty duplicate made at PW6's start, kept: milestones are never deleted) · PW7 mls_YZMHHDSE · PW8 mls_SEGB59V2 · PW9 mls_SF91KF9R · PW10 mls_BBXA7RVH · PW11 mls_50PQVMYE

## Tasks

| Key | Milestone | PR | Rung |
|---|---|---|---|
| PW-1 | PW0 | #3 (4c85ae9) | done |
| PW-2 | PW0 | #4 (c5a3f5a) | done |
| PW-3 | PW1 | #5 (8727aaa) | done |
| PW-5 | PW1 | #6 (3607bcb) | done |
| PW-6 | PW1 | #7 (2903a69) | done |
| PW-4 | PW1 | #8 (8dcfcf0) | done |
| PW-7 | PW1 | #9 (452de5d) | done |
| PW-8 | PW1 | #10 (0769a17) | done |
| PW-9 | PW2 | #11 (10ae82d) | done |
| PW-10 | PW2 | #12 (c640fa8) | done |
| PW-12 | PW2 | #13 (1263c94) | done |
| PW-13 | PW2 | #14 (83f1947) | done |
| PW-14 | PW2 | #15 (29da24b) | done |
| PW-11 | PW2 | #16 (1126f77) | done: buckets pagewell-files-stage/prod created |
| PW-15 | PW2 | #17 (a653a9c), #18 (1f4cb30) | done: files-worker live; stage e2e 44 + editor green |
| PW-16 | PW3 | #19 (4a6969e) | done: sharing data + access rules |
| PW-17 | PW3 | #20 (c9b527d) | done: files-worker sharing API |
| PW-18 | PW3 | #21 (6034fc7) | done: team profile (Solo off) |
| PW-19 | PW3 | #22 (f593d3d) | done: edge, SDK, invitations |
| PW-20 | PW3 | #23 (1de97a8) | done: console sharing UI |
| PW-21 | PW3 | #24 (f58b0af), #25 (6b17656) | done: link viewer; stage sharing 47 + live link green |
| PW-22 | PW3 | #26 (9e455a7) | done: gaps register (GAPS.md) |
| PW-23 | PW4 | #27 | done on merge: pdf-runner image + CI (19 checks inside the image, no network); deploy waits on W4 |
| PW-24 | PW4 | #28 (2ac6b65) | done: pdf-jobs-worker, migration 220, edge, SDK (live; 503 runner_unavailable until W4); jobs-stage.mjs 9 green |
| PW-25 | PW4 | #29 (121ea28), #30 | done: console Run a tool + jobs tray, editor Print |
| PW-23 | PW4 | #27 (d681efc) | done: pdf-runner image + CI |
| PW-26 | — | #31 (021dbe3) | done: OWASP hardening (headers, link lockout, thumbnail bytes, pinned images) |
| PW-27 | — | #32 (07ee0e9) | done: console Next 15.5.29 / OpenNext 1.20.19; audit 86→5; stage checks green |
| PW-28 | PW5 | #33 (911597c) | done: review data + anchor rule |
| PW-29 | PW5 | #34 (347fc56) | done: review-worker + DocRoom live on stage; review-stage.mjs 23 green (real WebSockets) |
| PW-30 | PW5 | #36 (3bffbff), #37 | done: editor review panel, presence, lease; two-browser live test green; review-stage 30 green |
| PW-31 | PW6 | #38 (4cfeca0) | done: e-sign data + evidence chain; migration with triggers on stage/prod |
| PW-32 | PW6 | #39 (4122247) | done: runner sign_complete; pdfsig valid in CI; tamper caught |
| PW-33 | PW6 | #40 (235ec7d), #41 | done: sign-worker live on stage/prod; sign-stage.mjs 39 green (completion waits on W4) |
| PW-34 | PW6 | #42 (3be54a4), #43 | done: signing page + console envelopes; live two-signer test (one at 390 px) green |
| PW-35 | PW7 | #44 (010719f) | done: mcp-worker live on stage/prod; mcp-stage.mjs 22 green (API keys) |
| PW-36 | PW7 | #45 (ed0bb2e) | done: OAuth live on stage/prod; mcp-stage.mjs 43 green (API keys + whole OAuth flow) |
| PW-37 | PW7 | #46 | done: Settings → MCP live on stage |
| PW-38 | PW7 | #47, #48 | done: conformance 6/6, mcp-stage 43, mcp-live 3× green on stage; PW7 built (pdf_run on stage waits W4). #48 fixes the live test's race and corrects a misdiagnosed "stale read" |
| PW-39 | PW8 | #49 | done: ai-worker live on stage/prod; a real ask cites the right page |
| PW-40 | PW8 | #50 | done: editor Ask panel live; golden eval 30/30 (median 7.3 s) |
| PW-41 | PW8 | #51 | done on merge: ask-live green on stage; PW8 ✅ |
| PW-42 | PW9 | #52 (e9a7e05) | done: agent step live on stage/prod |
| PW-43 | PW9 | #53 | done: editor assistant live on stage |
| PW-44 | PW9 | #54 | done: live scenarios 18/18 on stage; quoted-field fix |
| PW-45 | PW9 | #55 | done: runner move/fill/redact-terms live; migration 280 on stage/prod; PW9 built (MCP jobs wait W4) |
| PW-46 | PW10 | #56 (5a63aff) | done: spaces API live on stage/prod |
| PW-47 | PW10 | #57 (e642708) | done: visitor page + console Spaces live; bundle 513e8684 |
| PW-48 | PW10 | #58 | done on merge: spaces-live 3× green on stage; PW10 ✅ |
| PW-49 | PW11 | #59 (5987782) | done: editor in prod; prod-smoke 12/12 on prod after the deploy (first prod smoke step hit a fresh workers.dev 404; re-run green, retry added in PW-50) |
| PW-50 | PW11 | #60 (d31deb3) | done: engine.spec 9/9 in Chromium, Firefox, WebKit; view/search/organize and forms verified |
| PW-51 | PW11 | #61 (5abb781) | done: on stage a pwe_ token reads its document (200) and gets 404 on another document, the list, trash, members, the org, minting and the session; 401 after logout; cloud-live 4/4 through the console's Open |
| PW-52 | PW11 | #62 (35cbf9a) | done: ask-live + assistant-live inject a pwe_ token, 7/7 on stage |
| PW-53 | PW11 | #63 (b5db893) | done: site live on stage and prod; prod-smoke 13/13 on both |
| PW-54 | PW11 | #64 (892632c) | done: load-stage.mjs 10/10 on stage; numbers in Measured budgets |
| PW-55 | PW11 | #65 (d532ae1) | done: on stage after deploy (load-stage 10/10, 891 req at 14.7 req/s, 0 errors): threads p50 888→484 ms, comment under load p50 2,343→1,876 ms, comment alone p50 1,974→1,427 ms; the rest is the D1 write |
| PW-56 | PW11 | #66 (c1c5354) | done: console says Pagewell |
| PW-57 | PW11 | #67 (465dbb3) | done: OWASP review recorded; signer OTP limits live (migration 301) |
| PW-58 | PW11 | #68 (1dec2df) | merged; mcp-worker live; the console deploy failed its smoke (see PW-59) |
| PW-59 | PW11 | #69 (5684b57) | done: console deploys again; prod-smoke 13/13; mcp-stage 48 checks and mcp-live 2/2 on stage with approvals |
| PW-60 | PW11 | #70 (74485c7) | review #3 space cap, #6 no redirect before consent, #7 add_comment confirms, #8 30-day links, #9 code reuse ends the grant (migration 303) |
| PW-61 | PW4 | #71 (0118851) | done: PdfRunner Container on stage and prod; pinned tested image (runner-artifacts release, pushed to Cloudflare's registry on pre-deploy); project CLOUDFLARE_API_TOKEN from workers-containers-deploy; signing IDs as orun secrets; jobs-stage 22/22, sign-stage completed |
| PW-62 | PW4 | #72 (3c6bba0) | done: instances stop 10 s after their job, stage max 5 (back-to-back jobs had failed runner_unavailable); sign-stage 43/43 with seal check, mcp-stage 51/51, new mcp-jobs-stage 24/24 |
| PW-63 | PW11 | #73 (9917968) | done: review #4, the platform's H3 idempotency fix ported (replay only to the caller) |
| PW-64 | PW11 | #74 (49a08a0) | done: review #5, DocRoom re-checks access every 5 min; revoked → 4003, downgraded → no edit/lease |
| PW-65 | PW11 | #75 (234115e) | done: review #8, space visitors see only what the creator may still share |
| PW-66 | PW11 | #76 (b2bc9d2) | done: review #10, invocation logs off on 21 workers (editor-web in PW-68) |
| PW-67 | PW11 | #77 (abde2df) | done: text jobs with store; Ask starts one for documents without text |
| PW-68 | PW11 | #78 | editor-web: invocation logs off (split from #76: batched CI lacks Rust sources for editor-artifact) |
| PW-69 | PW11 | #79 | review #12 (new): editor token bodies may name only its document (jobs, ask, agent, envelopes); merge in the editor decided against |
| PW-70 | PW4 | #80 | W4 close-out: PW4, PW6, PW7, PW9 ✅; GAPS, BACKLOG, ledger; Office → PDF deferred with a reason |
| PW-71…PW-116 | PW11 | #81–#126 | features and fixes recorded in BACKLOG.md and GAPS.md by PW |
| PW-117 | PW11 | (this PR) | every feature-matrix row verified on stage 2026-12-02 (jobs 22, sign 43, MCP 51, MCP jobs 24) or deferred; mcp-stage names its 13 tools; review findings 4–10 closed in GAPS |

## Measured budgets

**First load (budget ≤ 8 MB compressed): missed.** The editor wasm, brotli-11, by build (PW-8,
Rust lane size job and dispatch builds, 2026-11-27):

| Build | raw | gzip -9 | brotli 11 | 10 pages rendered, 150 dpi* |
|---|---:|---:|---:|---:|
| release (opt 3, thin LTO), names stripped | 58,032,959 | 19,993,055 | 13,019,492 | ~930 ms |
| release + `wasm-opt -Oz` | 50,154,027 | 20,168,361 | 13,390,143 | — |
| opt-level z, fat LTO | 42,164,107 | 14,592,289 | 10,272,580 | ~1,790 ms |
| opt-level z, fat LTO + `wasm-opt -Oz` | 34,763,643 | 15,299,051 | 10,726,418 | — |
| **`profile.web`: z, rendering crates at 3, fat LTO (ships)** | 44,091,794 | — | **10,666,672** | ~1,040 ms |

\* headless Chromium on SwiftShader, factory box, medians of 3 fresh contexts; interleaved runs
for the last row. `wasm-opt -Oz` shrinks the raw module but grows the compressed one, so it is
not used. The shipping profile is 2.35 MB smaller than release and ready ~0.5 s sooner, at ~10%
slower rendering. Plus 176,904 B of JS glue (26,137 gzip) and the page (< 10 KB).

**First page (budget ≤ 2 s for the 100-page fixture): missed on a first visit.** Stage, release
bundle, headless Chromium from the factory box (2026-11-27): first page 7.5 s from navigation,
13.16 MB transferred (the wasm took ~2.4 s to download). Locally (no network) the size-profile
bundle shows page 1 in ~2.3 s. A repeat visit uses the immutable cache.

Stage, size-profile bundle (`editor · stage` job of `editor-e2e` on main after #10, GitHub
runner, first visit, nothing cached):

| Browser | First page | Transferred |
|---|---:|---:|
| Chromium | 1.62 s | 10.81 MB |
| Firefox (headed, Mesa software GL) | 2.43 s | 10.81 MB |
| WebKit | 2.39 s | 10.82 MB |

Chromium is inside 2 s from a datacenter link; Firefox and WebKit are not, and a home
connection adds the download time of ~10.8 MB. Risk PW-C keeps the remaining options.

Build times: wasm release build 30m34s at `-j 2` on the factory box, ~10 min on GitHub's runner
(release), ~15 min (`profile.web`); pdfcraft-cli v0.22.0 cold release build 85m38s user time.

**Load test on stage (PW-54, 2026-11-29, `tooling/e2e/load-stage.mjs`).** From one client
machine (WSL; 9 connect retries on the client side, none on the server):

| Part | Load | Result |
|---|---|---|
| A. Mixed drive load | 4 people × 4 paced lanes, 60 s: 839 requests, 13.6 req/s | 0 errors, 0 × 429. p50/p95/p99 ms — list 482/1,064/2,334 · get 481/1,431/2,127 · threads 888/1,340/2,314 · content (1–100 pages) 1,003/1,494/3,008 · **comment 2,343/2,929/2,982** |
| B. Write burst | 200 room-ticket POSTs, 30 in flight, one person | 130 × 201, 70 × 429, every 429 with Retry-After, no 5xx (durable DO limiter, review family 120/min) |
| C. Live comments | 15 sockets, 10 comments | every socket got every comment; after the comment's POST answers: p50 195 ms, p95 440 ms. The POST itself p50 1,974 ms |
| D. Ask | 8 questions at once, one 20-page document | 8/8 answered, 8/8 cite it; p50 6.8 s, p95 10.5 s |

Findings: a comment takes ~2.3 s because review-worker makes five calls one after another (access,
document, write, audit, broadcast) — fixed in PW-55. A read burst is not throttled: reads are
limited per isolate by design (PERF5), only writes are limited exactly.

### pdf-runner job latency on stage (PW-75, 2026-12-01)

`node tooling/e2e/runner-cold-stage.mjs`: a 3-page `text` job (the work itself is milliseconds, so
"run" is almost all container start), 16 jobs, **0 failed** (no `runner_unavailable` after PW-62).

| pattern | n | run p50 | run max | total p50 | total p95 |
|---|---:|---:|---:|---:|---:|
| idle (45 s apart, pool stopped) | 5 | 5.4 s | 5.6 s | 7.7 s | 7.9 s |
| back-to-back | 5 | 6.0 s | 7.2 s | 8.1 s | 9.2 s |
| two at once (free plan limit) | 6 | 6.3 s | 15.6 s | 8.5 s | 17.8 s |

Queue (created → started) is ~2 s in every pattern: the JobRunner alarm and the first poll. A
warm pool would not help much here (each job gets its own instance by design); the next lever is
reusing an instance for the same org within its `sleepAfter`, if latency matters.

## Upstream patches

See `vendor/UPSTREAM-PATCHES.md`. P1 `Automation::open_bytes` (storytold/pdfcraft#8536, PR #8537);
P2 host brand (storytold/pdfcraft#8538, no PR: upstream `main` has moved its UI).

## Open risks and deferred items

See `risks-and-open-questions.md`: PW-A…PW-M; open blocker PW-M (Docker on the build machine); PW-L resolved.
