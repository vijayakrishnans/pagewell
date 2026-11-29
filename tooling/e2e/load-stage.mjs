#!/usr/bin/env node
// Load test on stage (PW11). Never against prod (risk PW-E: load tests run against stage only).
//
//   node tooling/e2e/load-stage.mjs            # USERS=4 SECONDS=60 RPS_PER_USER=4 SOCKETS=15 ASKS=8
//
// What it does, with generated documents and accounts (example.com addresses):
//   A. Mixed drive load: USERS people, each in their own organization, run a closed loop for
//      SECONDS at about RPS_PER_USER requests a second — list documents, open one, read its bytes,
//      read its threads, add a comment. Latency per route (p50/p95/p99), errors, 429s.
//   B. The rate limiter: one person bursts writes (room tickets: cheap, nothing stored) past the
//      review family's per-identity cap; the durable limiter must answer 429 with Retry-After, and
//      never a 5xx. Reads are limited per isolate by design (approximate), so a read burst is
//      reported, not judged.
//   C. Live comments: SOCKETS sockets join one document's room; comments are posted and the time
//      until every socket has the thread is measured.
//   D. Ask: ASKS questions at once about one document; latency, and every answer cites it.
// Session tokens stay in this process and are never printed. Exits 1 if any check fails.
import dns from "node:dns";
import { fixturePdf } from "../../apps/editor-web/scripts/fixture.mjs";

// This client: prefer IPv4 (some runners have no IPv6 route), and retry a request that never
// connected. A connect failure happens before anything is sent, so a retry cannot repeat a write;
// retries are counted and reported, never hidden.
dns.setDefaultResultOrder("ipv4first");
let clientRetries = 0;
const connectFailed = (err) => err instanceof TypeError && /ETIMEDOUT|ECONNREFUSED|ENETUNREACH|EAI_AGAIN|ECONNRESET/.test(String(err.cause?.code ?? err.cause?.errors?.map((e) => e.code).join(",") ?? ""));

const SUB = process.env.PW_SUBDOMAIN || "vijayakrishnan12994";
const API = `https://pagewell-api-edge-stage.${SUB}.workers.dev`;
const WS = API.replace(/^http/, "ws");
const USERS = Number(process.env.USERS || 4);
const SECONDS = Number(process.env.SECONDS || 60);
const RPS_PER_USER = Number(process.env.RPS_PER_USER || 4);
const SOCKETS = Number(process.env.SOCKETS || 15);
const ASKS = Number(process.env.ASKS || 8);
const run = Date.now().toString(36);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function call(token, method, path, { json, body, headers = {} } = {}) {
  const h = { ...headers };
  if (token) h.authorization = `Bearer ${token}`;
  if (json !== undefined) h["content-type"] = "application/json";
  for (let attempt = 0; ; attempt++) {
    const t0 = performance.now();
    try {
      const res = await fetch(API + path, { method, headers: h, body: json !== undefined ? JSON.stringify(json) : body, signal: AbortSignal.timeout(60_000) });
      return { res, ms: performance.now() - t0 };
    } catch (err) {
      if (attempt >= 3 || !connectFailed(err)) throw err;
      clientRetries++;
      await sleep(500 * (attempt + 1));
    }
  }
}
const data = async (r) => (await r.res.json()).data;

const pct = (xs, p) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return Math.round(s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]);
};
const summary = (xs) => ({ n: xs.length, p50: pct(xs, 50), p95: pct(xs, 95), p99: pct(xs, 99), max: xs.length ? Math.round(Math.max(...xs)) : null });

const checks = [];
const check = (name, ok, detail = "") => checks.push({ name, ok: !!ok, detail });

// --- Setup: people, organizations, documents -------------------------------------------------
async function person(i) {
  const s = await data(await call(null, "POST", "/v1/auth/login/start", { json: { email: `pw-load-${run}-${i}@example.com` } }));
  if (s.delivery?.mode !== "local_debug") throw new Error("stage must return login codes inline");
  const token = (await data(await call(null, "POST", "/v1/auth/login/complete", { json: { challengeId: s.challengeId, code: s.delivery.code } }))).token;
  const org = (await data(await call(token, "POST", "/v1/organizations", { json: { name: `Load ${i}`, slug: `load-${run}-${i}` } }))).organization;
  const A = `/v1/organizations/${org.id}`;
  const docs = [];
  for (const [name, pages] of [["Short.pdf", 1], ["Report.pdf", 20], ["Manual.pdf", 100]]) {
    const up = await call(token, "POST", `${A}/documents?name=${encodeURIComponent(name)}`, { body: fixturePdf(pages), headers: { "content-type": "application/pdf", "x-pagewell-page-count": String(pages) } });
    if (up.res.status !== 201) throw new Error(`upload ${name}: ${up.res.status}`);
    docs.push((await data(up)).document.id);
  }
  return { token, A, docs };
}

console.log(`setting up ${USERS} people on ${API} …`);
const people = [];
for (let i = 0; i < USERS; i++) {
  people.push(await person(i));
  await sleep(1500); // sign-in is rate limited per address; space the logins out
}

// --- A. Mixed drive load ---------------------------------------------------------------------
const lat = {};
const errors = [];
let throttled = 0;
const record = (route, r) => {
  (lat[route] ??= []).push(r.ms);
  if (r.res.status === 429) throttled++;
  else if (r.res.status >= 400) errors.push(`${route} ${r.res.status}`);
};
// Each person runs RPS_PER_USER paced loops of one request a second, so slow answers do not
// lower the offered load (an open-ish model, bounded by the per-identity caps).
async function loop(p, lane) {
  const end = Date.now() + SECONDS * 1000;
  const gap = 1000;
  let n = lane * 5;
  while (Date.now() < end) {
    const started = Date.now();
    const doc = p.docs[n % p.docs.length];
    const roll = n++ % 20;
    let r;
    if (roll < 4) r = ["list", await call(p.token, "GET", `${p.A}/documents`)];
    else if (roll < 8) r = ["get", await call(p.token, "GET", `${p.A}/documents/${doc}`)];
    else if (roll < 14) r = ["content", await call(p.token, "GET", `${p.A}/documents/${doc}/content`)];
    else if (roll < 19) r = ["threads", await call(p.token, "GET", `${p.A}/documents/${doc}/threads`)];
    else r = ["comment", await call(p.token, "POST", `${p.A}/documents/${doc}/threads`, { json: { anchor: { page: 1, rect: [0, 0, 0, 0] }, body: `Load comment ${n}` } })];
    if (r[0] === "content") await r[1].res.arrayBuffer();
    else await r[1].res.text();
    record(r[0], r[1]);
    await sleep(Math.max(0, gap - (Date.now() - started)));
  }
}
console.log(`A. mixed drive load: ${USERS} × ~${RPS_PER_USER} req/s for ${SECONDS} s …`);
const tA = Date.now();
await Promise.all(people.flatMap((p) => Array.from({ length: RPS_PER_USER }, (_, lane) => loop(p, lane))));
const total = Object.values(lat).reduce((a, x) => a + x.length, 0);
const resultA = { seconds: Math.round((Date.now() - tA) / 1000), requests: total, rps: Math.round((total / ((Date.now() - tA) / 1000)) * 10) / 10, routes: Object.fromEntries(Object.entries(lat).map(([k, v]) => [k, summary(v)])), errors: errors.length, throttled };
check("A: no errors under mixed load", errors.length === 0, errors.slice(0, 5).join(", "));
check("A: nothing throttled below the caps", throttled === 0, `${throttled} × 429`);
check("A: reads p95 under 1.5 s", ["list", "get", "threads"].every((k) => (resultA.routes[k]?.p95 ?? 0) < 1500), JSON.stringify(resultA.routes));

// --- B. The rate limiter under a burst -------------------------------------------------------
console.log("B. a burst of writes past the per-identity cap …");
await sleep(5000);
const b = people[0];
// At most 30 in flight: the point is the server's cap, not this machine's socket limit.
const burst = [];
let next = 0;
await Promise.all(
  Array.from({ length: 30 }, async () => {
    while (next < 200) {
      next++;
      try {
        const r = await call(b.token, "POST", `${b.A}/documents/${b.docs[0]}/room/ticket`);
        await r.res.text();
        burst.push({ status: r.res.status, retryAfter: r.res.headers.get("retry-after") });
      } catch {
        burst.push({ status: "client-network-error", retryAfter: null });
      }
    }
  }),
);
const counts = burst.reduce((m, x) => ((m[x.status] = (m[x.status] ?? 0) + 1), m), {});
const resultB = { route: "POST …/room/ticket (review family, durable limiter)", sent: burst.length, counts };
check("B: the burst is throttled with 429", (counts[429] ?? 0) > 0, JSON.stringify(counts));
check("B: every 429 says when to retry", burst.filter((x) => x.status === 429).every((x) => x.retryAfter), "");
check("B: no 5xx under the burst", !Object.keys(counts).some((s) => Number(s) >= 500), JSON.stringify(counts));

// --- C. Live comments to many sockets -------------------------------------------------------
console.log(`C. ${SOCKETS} sockets in one room …`);
const c = people[1 % people.length];
const roomDoc = c.docs[1];
const sockets = [];
const seen = new Map(); // thread id → array of arrival times
let socketRetries = 0;
async function join() {
  for (let attempt = 0; ; attempt++) {
    const t = await data(await call(c.token, "POST", `${c.A}/documents/${roomDoc}/room/ticket`));
    const ws = new WebSocket(`${WS}${c.A}/documents/${roomDoc}/room?ticket=${encodeURIComponent(t.ticket)}`);
    const opened = await new Promise((ok) => {
      ws.addEventListener("open", () => ok(true), { once: true });
      ws.addEventListener("error", () => ok(false), { once: true });
    });
    if (opened) return ws;
    if (attempt >= 2) throw new Error("a socket would not open after 3 tries");
    socketRetries++;
    await sleep(1000);
  }
}
for (let i = 0; i < SOCKETS; i++) {
  const ws = await join();
  ws.addEventListener("message", (e) => {
    let ev;
    try {
      ev = JSON.parse(String(e.data));
    } catch {
      return;
    }
    if (ev.type === "thread" && ev.thread?.id) (seen.get(ev.thread.id) ?? seen.set(ev.thread.id, []).get(ev.thread.id)).push(performance.now());
  });
  sockets.push(ws);
}
const fanout = [];
for (let k = 0; k < 10; k++) {
  const t0 = performance.now();
  const r = await call(c.token, "POST", `${c.A}/documents/${roomDoc}/threads`, { json: { anchor: { page: 2, rect: [0, 0, 0, 0] }, body: `Fan-out ${k}` } });
  const saved = t0 + r.ms;
  const id = (await data(r)).thread.id;
  const until = Date.now() + 10_000;
  while ((seen.get(id)?.length ?? 0) < SOCKETS && Date.now() < until) await sleep(20);
  const arrivals = seen.get(id) ?? [];
  // From the moment the comment's POST answered: the broadcast happens before the answer, so
  // this is what a reader waits beyond the writer (≤ 0 means they had it first).
  fanout.push({ reached: arrivals.length, postMs: Math.round(r.ms), afterSaveMs: arrivals.length === SOCKETS ? Math.round(Math.max(...arrivals) - saved) : null });
  await sleep(300);
}
for (const ws of sockets) ws.close();
const resultC = { sockets: SOCKETS, socketRetries, comments: fanout.length, everyoneGotEvery: fanout.every((f) => f.reached === SOCKETS), post: summary(fanout.map((f) => f.postMs)), toAllAfterSave: summary(fanout.map((f) => f.afterSaveMs).filter((x) => x !== null)) };
check("C: every socket got every comment", resultC.everyoneGotEvery, JSON.stringify(fanout.map((f) => f.reached)));
check("C: every socket has a comment within 1 s of its save (p95)", (resultC.toAllAfterSave.p95 ?? Infinity) < 1000, JSON.stringify(resultC.toAllAfterSave));

// --- D. Ask, concurrently --------------------------------------------------------------------
console.log(`D. ${ASKS} questions at once …`);
const d = people[2 % people.length];
const askDoc = d.docs[1];
const text = Array.from({ length: 20 }, (_, i) => ({ page: i + 1, text: `Section ${i + 1}. The renewal fee for region ${i + 1} is ${100 + i * 7} euros a year. Generated test document.` }));
await call(d.token, "PUT", `${d.A}/documents/${askDoc}/versions/1/text`, { json: { pages: text } });
const asks = await Promise.all(
  Array.from({ length: ASKS }, async (_, i) => {
    const r = await call(d.token, "POST", `${d.A}/ask`, { json: { question: `What is the renewal fee for region ${(i % 20) + 1}?`, documentIds: [askDoc] } });
    const body = await r.res.json();
    return { status: r.res.status, ms: r.ms, cites: (body.data?.citations ?? []).some((x) => x.documentId === askDoc) };
  }),
);
const resultD = { asked: ASKS, ok: asks.filter((a) => a.status === 200).length, cited: asks.filter((a) => a.cites).length, latency: summary(asks.map((a) => a.ms)), statuses: asks.map((a) => a.status) };
check("D: every concurrent question answered", resultD.ok === ASKS, JSON.stringify(resultD.statuses));
check("D: every answer cites the document", resultD.cited === ASKS, `${resultD.cited}/${ASKS}`);

// --- Report ----------------------------------------------------------------------------------
console.log(JSON.stringify({ stage: API, run, clientRetries, A: resultA, B: resultB, C: resultC, D: resultD }, null, 1));
for (const x of checks) console.log(`${x.ok ? "PASS" : "FAIL"} ${x.name}${x.ok || !x.detail ? "" : ` — ${x.detail}`}`);
const failed = checks.filter((x) => !x.ok).length;
console.log(`\n${checks.length - failed}/${checks.length} checks passed`);
process.exit(failed ? 1 : 0);
