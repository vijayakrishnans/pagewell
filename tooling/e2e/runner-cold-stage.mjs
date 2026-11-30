#!/usr/bin/env node
// How long a job takes in the pdf-runner container on a deployed environment (PW-75): every job
// gets its own PdfRunner instance, so each one pays a container start; this measures what a
// person waits for, in three patterns:
//   idle         after the pool has gone quiet (instances stop 10 s after their job), --idle-wait s apart
//   back-to-back one job right after another
//   two at once  the free plan's concurrency
// For each job: queue (created → started), run (started → finished: container start + the work)
// and total (created → finished, as the person polling sees it). Generated PDFs only; a throwaway
// owner and org. Tokens stay in memory and are never printed.
//
//   node tooling/e2e/runner-cold-stage.mjs [--api https://pagewell-api-edge-stage.<sub>.workers.dev] [--runs 5] [--idle-wait 45]

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
};
const API = arg("api", "https://pagewell-api-edge-stage.vijayakrishnan12994.workers.dev").replace(/\/$/, "");
const RUNS = Number(arg("runs", "5"));
const IDLE_WAIT_S = Number(arg("idle-wait", "45"));
const run = Date.now().toString(36);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function fixturePdf(pages) {
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", `<< /Type /Pages /Kids [${Array.from({ length: pages }, (_, i) => `${4 + i * 2} 0 R`).join(" ")}] /Count ${pages} >>`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  for (let i = 0; i < pages; i++) {
    const text = `BT /F1 18 Tf 72 700 Td (Generated cold-start page ${i + 1}. Nothing here is a real document.) Tj ET`;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`);
    objects.push(`<< /Length ${text.length} >>\nstream\n${text}\nendstream`);
  }
  let out = "%PDF-1.7\n";
  const offsets = [];
  objects.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}

async function call(token, method, path, { body, headers = {}, json } = {}) {
  const h = new Headers(headers);
  if (token) h.set("authorization", `Bearer ${token}`);
  if (json !== undefined) {
    h.set("content-type", "application/json");
    body = JSON.stringify(json);
  }
  return fetch(API + path, { method, headers: h, body });
}
const data = async (res) => (await res.json()).data;

const email = `pw-cold-${run}@example.com`;
const start = await data(await call(null, "POST", "/v1/auth/login/start", { json: { email } }));
if (start?.delivery?.mode !== "local_debug") {
  console.error("This environment does not return login codes inline (not stage?); stopping.");
  process.exit(2);
}
const owner = await data(await call(null, "POST", "/v1/auth/login/complete", { json: { challengeId: start.challengeId, code: start.delivery.code } }));
const orgId = (await data(await call(owner.token, "POST", "/v1/organizations", { json: { name: "Cold", slug: `cold-${run}` } }))).organization.id;
const A = `/v1/organizations/${orgId}`;
const doc = (await data(await call(owner.token, "POST", `${A}/documents?name=${encodeURIComponent(`Cold ${run}.pdf`)}`, { body: fixturePdf(3), headers: { "content-type": "application/pdf", "x-pagewell-page-count": "3" } }))).document;

/** Start a text job and follow it; the timings in ms, or a failure. */
async function timedJob() {
  const t0 = Date.now();
  const res = await call(owner.token, "POST", `${A}/jobs`, { json: { operation: "text", documentIds: [doc.id] } });
  if (res.status !== 202) return { failed: `HTTP ${res.status} ${(await res.json().catch(() => ({})))?.error?.code ?? ""}` };
  let job = (await res.json()).data.job;
  while (["queued", "running"].includes(job.status) && Date.now() - t0 < 300_000) {
    await sleep(500);
    job = (await data(await call(owner.token, "GET", `${A}/jobs/${job.id}`))).job;
  }
  if (job.status !== "succeeded") return { failed: `${job.status} ${job.error?.code ?? ""}` };
  const c = Date.parse(job.createdAt), s = Date.parse(job.startedAt), f = Date.parse(job.finishedAt);
  return { queue: s - c, run: f - s, total: f - c, seen: Date.now() - t0 };
}

const results = {};
const record = (pattern, r) => {
  (results[pattern] ??= []).push(r);
  console.log(`${pattern.padEnd(12)} ${r.failed ? `FAILED ${r.failed}` : `queue ${r.queue} ms · run ${r.run} ms · total ${r.total} ms (seen ${r.seen} ms)`}`);
};

// Let any job the upload itself started (text on upload) finish first.
await sleep(30_000);
for (let i = 0; i < RUNS; i++) {
  await sleep(IDLE_WAIT_S * 1000);
  record("idle", await timedJob());
}
for (let i = 0; i < RUNS; i++) record("back-to-back", await timedJob());
await sleep(IDLE_WAIT_S * 1000);
for (let i = 0; i < Math.ceil(RUNS / 2); i++) for (const r of await Promise.all([timedJob(), timedJob()])) record("two at once", r);

const pct = (xs, p) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)] : null;
};
console.log("\npattern       n  failed  run p50  run max  total p50  total p95");
for (const [pattern, rs] of Object.entries(results)) {
  const ok = rs.filter((r) => !r.failed);
  console.log(
    `${pattern.padEnd(13)} ${String(rs.length).padStart(2)}  ${String(rs.length - ok.length).padStart(6)}  ${String(pct(ok.map((r) => r.run), 50)).padStart(7)}  ${String(pct(ok.map((r) => r.run), 100)).padStart(7)}  ${String(pct(ok.map((r) => r.total), 50)).padStart(9)}  ${String(pct(ok.map((r) => r.total), 95)).padStart(9)}`,
  );
}
console.log(`\nagainst ${API}`);
