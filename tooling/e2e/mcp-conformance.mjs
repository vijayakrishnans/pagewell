#!/usr/bin/env node
// Stage MCP through the official MCP Inspector CLI and the MCP conformance suite (PW7).
//
//   node tooling/e2e/mcp-conformance.mjs [--api https://pagewell-api-edge-stage.<sub>.workers.dev]
//
// Installs the two tools at pinned versions into a temporary folder, makes a throwaway org, a
// generated document and an API key on stage (login codes come back inline there), runs:
//   Inspector CLI: tools/list, tools/call (a result, and an isError result)
//   conformance:   server-initialize, ping, tools-list (the scenarios that need the suite's own
//                  test tools, prompts or resources do not apply to this server)
// The suite has no header option, so it talks to a local proxy that adds the key. The key is
// never printed and is revoked at the end.
import { spawn, spawnSync } from "node:child_process";
import http from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const arg = (n, f) => {
  const i = process.argv.indexOf(`--${n}`);
  return i >= 0 ? process.argv[i + 1] : f;
};
const API = arg("api", "https://pagewell-api-edge-stage.vijayakrishnan12994.workers.dev").replace(/\/$/, "");
const INSPECTOR = "@modelcontextprotocol/inspector@2.15.0";
const CONFORMANCE = "@modelcontextprotocol/conformance@0.1.16";
const tools = mkdtempSync(join(tmpdir(), "pw-mcp-tools-"));
const install = spawnSync("npm", ["install", "--silent", "--no-audit", "--no-fund", "--prefix", tools, INSPECTOR, CONFORMANCE], { encoding: "utf8" });
if (install.status !== 0) {
  console.error("could not install the MCP tools");
  process.exit(2);
}
const run = Date.now().toString(36);
const call = async (token, method, path, json) => {
  const h = { "content-type": "application/json" };
  if (token) h.authorization = `Bearer ${token}`;
  const r = await fetch(API + path, { method, headers: h, body: json === undefined ? undefined : JSON.stringify(json) });
  return (await r.json()).data;
};
const s = await call(null, "POST", "/v1/auth/login/start", { email: `pw-mcp-insp-${run}@example.com` });
if (s?.delivery?.mode !== "local_debug") {
  console.error("This environment does not return login codes inline (not stage?); stopping.");
  process.exit(2);
}
const done = await call(null, "POST", "/v1/auth/login/complete", { challengeId: s.challengeId, code: s.delivery.code });
const org = (await call(done.token, "POST", "/v1/organizations", { name: "McpInspector", slug: `mcp-insp-${run}` })).organization.id;
const pdf = new TextEncoder().encode("%PDF-1.7\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n");
await fetch(`${API}/v1/organizations/${org}/documents?name=Invoice%20Acme%20${run}.pdf`, { method: "POST", headers: { authorization: `Bearer ${done.token}`, "content-type": "application/pdf", "x-pagewell-page-count": "1" }, body: pdf });
const key = (await call(done.token, "POST", `/v1/organizations/${org}/api-keys`, { label: `inspector-${run}`, role: "builder" })).apiKey;
const bin = join(tools, "node_modules", ".bin") + "/";
const mask = (t) => t.split(key.secret).join("<key>");
const inspector = (...args) => {
  const r = spawnSync(bin + "mcp-inspector", ["--cli", `${API}/mcp`, "--transport", "http", "--header", `Authorization: Bearer ${key.secret}`, ...args], { encoding: "utf8", timeout: 120000 });
  return { code: r.status, out: mask((r.stdout ?? "") + (r.stderr ?? "")) };
};
const results = [];
let r = inspector("--method", "tools/list");
results.push(["inspector tools/list", r.code === 0 && (r.out.match(/"name":/g) ?? []).length >= 10, r.out.slice(0, 300)]);
r = inspector("--method", "tools/call", "--tool-name", "drive_search", "--tool-arg", "query=acme");
results.push(["inspector tools/call drive_search", r.code === 0 && r.out.includes("Invoice Acme"), r.out.slice(0, 300)]);
r = inspector("--method", "tools/call", "--tool-name", "doc_get", "--tool-arg", `documentId=doc_${"0".repeat(32)}`);
// The Inspector exits non-zero when a tool answers isError, by design: check the result itself.
results.push(["inspector tools/call error is a tool result (isError, not_found)", r.out.includes('"isError": true') && r.out.includes("not_found: Not found"), r.out.slice(0, 300)]);

// Conformance through a local proxy that adds the bearer (the suite has no header option).
const proxy = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const headers = { ...req.headers, authorization: `Bearer ${key.secret}` };
  delete headers.host;
  delete headers["content-length"];
  const up = await fetch(API + req.url, { method: req.method, headers, body: ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(chunks) });
  res.writeHead(up.status, Object.fromEntries([...up.headers].filter(([k]) => !["content-encoding", "content-length", "transfer-encoding"].includes(k))));
  const buf = Buffer.from(await up.arrayBuffer());
  if (process.env.DEBUG_PROXY) console.error(`proxy ${req.method} ${req.url} ${JSON.stringify({accept: req.headers.accept, v: req.headers["mcp-protocol-version"], ct: req.headers["content-type"]})} -> ${up.status} ${up.headers.get("content-type")} ${buf.toString().slice(0, 120)}`);
  res.end(buf);
});
await new Promise((ok) => proxy.listen(8799, "127.0.0.1", ok));
for (const scenario of ["server-initialize", "ping", "tools-list"]) {
  const c = await new Promise((ok) => {
    const p = spawn(bin + "conformance", ["server", "--url", "http://127.0.0.1:8799/mcp", "--scenario", scenario]);
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (out += d));
    p.on("close", (code) => ok({ code, out }));
  });
  results.push([`conformance ${scenario}`, c.code === 0, mask(c.out).slice(-600)]);
}
proxy.close();
await fetch(`${API}/v1/organizations/${org}/api-keys/${key.id}`, { method: "DELETE", headers: { authorization: `Bearer ${done.token}` } });
for (const [label, ok, out] of results) console.log(`${ok ? "✓" : "✗"} ${label}${ok ? "" : `\n${out}`}`);
const failed = results.filter(([, ok]) => !ok).length;
console.log(`\n${results.length - failed}/${results.length} passed on ${API}`);
process.exit(failed ? 1 : 0);
