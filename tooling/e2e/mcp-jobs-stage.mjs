#!/usr/bin/env node
// PW9's MCP half, end to end on a deployed environment: an agent with an API key reorders, rotates,
// fills a form and redacts a term with `pdf_run`, and each job runs in the pdf-runner container
// (PW-61). Each result is checked in the saved version: page order and the redacted term in the
// extracted text (a `text` job's text.json), rotation and the form value with qpdf.
// Redaction asks first: a person approves it in the console, as for any confirmed MCP call. The
// jobs keep no form values or redaction terms once they end. Generated PDFs only.
//
//   node tooling/e2e/mcp-jobs-stage.mjs [--api https://pagewell-api-edge-stage.<sub>.workers.dev]
//   QPDF=/path/to/qpdf (default: qpdf on PATH)
//
// Signs in with the magic-link codes stage returns inline (refuses elsewhere). The key and tokens
// stay in memory and are never printed; the API key is revoked at the end.
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const arg = (n, f) => {
  const i = process.argv.indexOf(`--${n}`);
  return i >= 0 ? process.argv[i + 1] : f;
};
const API = arg("api", "https://pagewell-api-edge-stage.vijayakrishnan12994.workers.dev").replace(/\/$/, "");
const QPDF = process.env.QPDF || "qpdf";
const run = Date.now().toString(36);
let passed = 0;
function check(label, ok, detail = "") {
  if (!ok) {
    console.error(`✗ ${label}${detail ? ` — ${detail}` : ""}`);
    process.exit(1);
  }
  passed++;
  console.log(`✓ ${label}`);
}

// Four pages, "Acme" on page 2 only, and one text field ("Full name") on page 1.
function formPdf() {
  const pages = 4;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [12 0 R] /DA (/Helv 0 Tf 0 g) /DR << /Font << /Helv 3 0 R >> >> >> >>",
    `<< /Type /Pages /Kids [${Array.from({ length: pages }, (_, i) => `${4 + i * 2} 0 R`).join(" ")}] /Count ${pages} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
  ];
  for (let i = 0; i < pages; i++) {
    const extra = i === 1 ? " Acme Corp account 4417." : "";
    const text = `BT /Helv 18 Tf 72 700 Td (Generated mcpjobs page ${i + 1}.${extra}) Tj ET`;
    const annots = i === 0 ? " /Annots [12 0 R]" : "";
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /Helv 3 0 R >> >> /Contents ${5 + i * 2} 0 R${annots} >>`);
    objects.push(`<< /Length ${text.length} >>\nstream\n${text}\nendstream`);
  }
  objects.push("<< /Type /Annot /Subtype /Widget /FT /Tx /T (Full name) /Rect [72 600 372 630] /P 4 0 R /F 4 /DA (/Helv 12 Tf 0 g) >>");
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
  return fetch(API + path, { method, headers: h, body, redirect: "manual" });
}
const data = async (res) => (await res.json()).data;

let rpcId = 0;
async function tool(bearer, name, args = {}) {
  const res = await call(bearer, "POST", "/mcp", {
    json: { jsonrpc: "2.0", id: ++rpcId, method: "tools/call", params: { name, arguments: args } },
    headers: { accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18" },
  });
  return (await res.json())?.result?.structuredContent;
}

const email = `pw-mcpjobs-owner-${run}@example.com`;
const start = await data(await call(null, "POST", "/v1/auth/login/start", { json: { email } }));
if (start?.delivery?.mode !== "local_debug") {
  console.error("This environment does not return login codes inline (not stage?); stopping.");
  process.exit(2);
}
const owner = await data(await call(null, "POST", "/v1/auth/login/complete", { json: { challengeId: start.challengeId, code: start.delivery.code } }));
const orgId = (await data(await call(owner.token, "POST", "/v1/organizations", { json: { name: "McpJobs", slug: `mcpjobs-${run}` } }))).organization.id;
check("sign in an owner with an org", Boolean(owner.token && orgId));
const A = `/v1/organizations/${orgId}`;
const key = (await data(await call(owner.token, "POST", `${A}/api-keys`, { json: { label: `mcp-jobs-${run}`, role: "builder" } })))?.apiKey;
check("create an API key for the agent", typeof key?.secret === "string");
const doc = (await data(await call(owner.token, "POST", `${A}/documents?name=${encodeURIComponent(`Form Acme ${run}.pdf`)}`, { body: formPdf(), headers: { "content-type": "application/pdf", "x-pagewell-page-count": "4" } }))).document;
check("upload a generated four-page form", Boolean(doc?.id));

const approvalPath = (url) => {
  const u = new URL(url);
  return `/v1/organizations/${u.searchParams.get("org")}/mcp/approvals/${u.pathname.split("/").pop()}`;
};

// pdf_run as the agent; when the server asks for a confirmation, the owner approves it in the console.
async function runJob(operation, options) {
  const args = { operation, documentIds: [doc.id], options };
  let r = await tool(key.secret, "pdf_run", args);
  if (r?.error?.code === "confirmation_required") {
    const ok = (await call(owner.token, "POST", approvalPath(r.error.approvalUrl), { json: { approve: true } })).status === 200;
    check(`${operation}: asks first, and the owner approves`, ok);
    r = await tool(key.secret, "pdf_run", { ...args, confirmation: r.error.confirmation });
  }
  let job = r?.job;
  check(`${operation}: queued`, job?.status === "queued", JSON.stringify(r ?? {}).slice(0, 300));
  for (let i = 0; i < 80 && !["succeeded", "failed", "canceled"].includes(job.status); i++) {
    await new Promise((res) => setTimeout(res, 3000));
    job = (await tool(key.secret, "job_status", { jobId: job.id }))?.job ?? job;
  }
  check(`${operation}: succeeded in the runner`, job.status === "succeeded", JSON.stringify(job).slice(0, 300));
  return job;
}

// The current version's text: a `text` job's text.json (kept a day), pages joined in order.
async function textNow() {
  const job = await runJob("text", {});
  const res = await call(owner.token, "GET", `${A}/jobs/${job.id}/files/text.json`);
  const raw = await res.json().catch(() => null);
  const pages = Array.isArray(raw?.pages) ? raw.pages : Array.isArray(raw) ? raw : [];
  return pages.map((p, i) => `[page ${p.page ?? i + 1}]\n${p.text ?? ""}`).join("\n\n") || JSON.stringify(raw ?? {}).slice(0, 300);
}

function qpdfJson() {
  const dir = mkdtempSync(join(tmpdir(), "pw-mcpjobs-"));
  try {
    return (async () => {
      const res = await call(owner.token, "GET", `${A}/documents/${doc.id}/content`);
      writeFileSync(join(dir, "d.pdf"), Buffer.from(await res.arrayBuffer()));
      const q = spawnSync(QPDF, ["--json", join(dir, "d.pdf")], { encoding: "utf8" });
      if (q.status !== 0 && q.status !== 3) throw new Error(`qpdf exited ${q.status}: ${q.stderr}`);
      return JSON.parse(q.stdout);
    })().finally(() => rmSync(dir, { recursive: true, force: true }));
  } catch (e) {
    rmSync(dir, { recursive: true, force: true });
    throw e;
  }
}

// Reorder: page 4 to the front.
await runJob("move", { pages: [4], to: 1 });
let text = await textNow();
const firstPage = text.split("[page 2]")[0];
check("move: page 4 is now first", /mcpjobs page 4\./.test(firstPage) && !/mcpjobs page 1\./.test(firstPage), firstPage.slice(0, 120));

// Rotate: the page that is now second (the original page 1, with the form) by 90 degrees.
await runJob("rotate", { pages: [2], degrees: 90 });
let q = await qpdfJson();
// qpdf's JSON v2 lists each page's object; its /Rotate is on that object (or inherited, here none).
const objects = (q.qpdf ?? [])[1] ?? {};
const rotations = (q.pages ?? []).map((p) => Number(objects[`obj:${p.object}`]?.value?.["/Rotate"] ?? 0) % 360);
check("rotate: page 2 turns 90°, the others stay", rotations[1] === 90 && rotations.filter((r, i) => i !== 1).every((r) => r === 0), JSON.stringify(rotations));

// Fill the form.
const fillJob = await runJob("fill", { values: { "Full name": "Ann Example" } });
q = await qpdfJson();
const field = (q.acroform?.fields ?? []).find((f) => f.fullname === "Full name");
check("fill: the field holds the value", /Ann Example/.test(String(field?.value ?? "")), JSON.stringify(field ?? {}).slice(0, 200));
check("fill: the finished job keeps no form values", !JSON.stringify(await tool(key.secret, "job_status", { jobId: fillJob.id })).includes("Ann Example"));

// Redact a term (asks first).
const redactJob = await runJob("redact", { terms: ["Acme"] });
text = await textNow();
check("redact: the term is gone from the text", !/acme/i.test(text) && /4417/.test(text), text.slice(0, 200));
check("redact: the finished job keeps no terms", !JSON.stringify(await tool(key.secret, "job_status", { jobId: redactJob.id })).includes("Acme"));

const versions = (await tool(key.secret, "doc_versions", { documentId: doc.id }))?.versions ?? [];
check("each change is its own version (upload + move, rotate, fill, redact)", versions.length >= 5, String(versions.length));

check("revoke the API key", (await call(owner.token, "DELETE", `${A}/api-keys/${key.id}`)).ok);
console.log(`\n${passed} checks passed on ${API}`);
