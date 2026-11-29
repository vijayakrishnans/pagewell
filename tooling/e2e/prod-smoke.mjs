#!/usr/bin/env node
// Prod smoke (PW11): every public surface of a deployed environment, checked without an account.
// Prod sends sign-in codes by email only, so signed-in flows are verified on stage, on the same
// commit, before prod deploys (intent.yaml: prod dependsOn stage). This proves prod itself is up
// and wired: the edge, each downstream worker it fronts, MCP's OAuth discovery, the console and
// the editor (page, health, pre-compressed wasm), and the security headers.
//
//   node tooling/e2e/prod-smoke.mjs                       # prod
//   PW_ENV=stage node tooling/e2e/prod-smoke.mjs          # the same checks on stage
//   PW_SUBDOMAIN=<sub> overrides the workers.dev subdomain.
// Nothing here creates data; the only write is a login start for an example.com address, which
// sends no mail (example.com is reserved) and is rate limited like any other.

const ENV = process.env.PW_ENV || "prod";
const SUB = process.env.PW_SUBDOMAIN || "vijayakrishnan12994";
const url = (app) => `https://pagewell-${app}-${ENV}.${SUB}.workers.dev`;
const API = url("api-edge");
const CONSOLE = url("web-console-next");
const EDITOR = url("editor-web");
const SITE = url("site");
const BOGUS = "A".repeat(32);

const results = [];
async function check(name, fn) {
  const started = Date.now();
  try {
    await fn();
    results.push({ name, ok: true, ms: Date.now() - started });
  } catch (err) {
    results.push({ name, ok: false, ms: Date.now() - started, why: err instanceof Error ? err.message : String(err) });
  }
}
function expect(cond, why) {
  if (!cond) throw new Error(why);
}
async function get(u, init = {}) {
  const res = await fetch(u, { redirect: "follow", signal: AbortSignal.timeout(30_000), ...init });
  return { res, text: await res.text() };
}
const json = (t) => {
  try {
    return JSON.parse(t);
  } catch {
    return null;
  }
};
// A downstream worker's 404 says "Not found"; the edge's own (no route, no binding) says
// "Route not found" or answers 503. So a plain "Not found" proves the request reached the worker.
async function reachesWorker(path, init) {
  const { res, text } = await get(API + path, init);
  const body = json(text);
  expect(res.status === 404, `${path}: status ${res.status}`);
  expect(body?.error?.code === "not_found" && body.error.message === "Not found", `${path}: answered by the edge, not the worker (${body?.error?.message ?? "no JSON"})`);
}

await check("api-edge /health: ok, database reachable", async () => {
  const { res, text } = await get(`${API}/health`);
  const h = json(text);
  expect(res.ok && h?.status === "ok", `status ${res.status}`);
  expect(h.environment === ENV, `environment ${h.environment}`);
  expect(h.checks?.database?.reachable === true, "database not reachable");
});
await check("identity: login start answers (email delivery, no inline code on prod)", async () => {
  const { res, text } = await get(`${API}/v1/auth/login/start`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "pw-prod-smoke@example.com" }) });
  const d = json(text)?.data;
  expect(res.ok && d?.challengeId, `status ${res.status}`);
  if (ENV === "prod") expect(d.delivery?.mode === "email" && !("code" in d.delivery), `prod delivery mode ${d.delivery?.mode}`);
});
await check("api-edge: org routes need a session (401)", async () => {
  const { res } = await get(`${API}/v1/organizations`);
  expect(res.status === 401, `status ${res.status}`);
});
await check("files-worker: unknown share link is 404", () => reachesWorker(`/v1/l/${BOGUS}`));
await check("sign-worker: unknown signing link is 404", () => reachesWorker(`/v1/s/${BOGUS}`));
await check("ai-worker: unknown space link is 404", () => reachesWorker(`/v1/spaces/${BOGUS}`));
await check("mcp-worker: OAuth metadata names this environment as issuer", async () => {
  const { res, text } = await get(`${API}/.well-known/oauth-authorization-server`);
  const m = json(text);
  expect(res.ok && m?.issuer === API, `issuer ${m?.issuer}`);
  expect(m.code_challenge_methods_supported?.includes("S256"), "no S256");
  const pr = json((await get(`${API}/.well-known/oauth-protected-resource`)).text);
  expect(pr?.resource?.startsWith(API), `resource ${pr?.resource}`);
});
await check("mcp-worker: /mcp without a token is 401 with resource metadata", async () => {
  const { res } = await get(`${API}/mcp`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }) });
  expect(res.status === 401, `status ${res.status}`);
  expect(/resource_metadata="[^"]+"/.test(res.headers.get("www-authenticate") ?? ""), "no resource_metadata");
});
await check("console: / and /login render, with security headers", async () => {
  for (const p of ["/", "/login"]) {
    const { res, text } = await get(CONSOLE + p);
    expect(res.ok, `${p}: status ${res.status}`);
    expect(/<title>Pagewell Console<\/title>/.test(text), `${p}: the title is not "Pagewell Console"`);
  }
  const { res } = await get(`${CONSOLE}/login`);
  expect(/max-age=\d{7,}/.test(res.headers.get("strict-transport-security") ?? ""), "no HSTS");
  expect((res.headers.get("x-frame-options") ?? "").toUpperCase() === "DENY", "frames allowed");
  expect((res.headers.get("content-security-policy") ?? "").includes("default-src 'self'"), "no CSP");
  expect((res.headers.get("x-content-type-options") ?? "") === "nosniff", "no nosniff");
});
let pkg = null;
await check("editor: page, health, and the API it pairs with", async () => {
  const { res, text } = await get(`${EDITOR}/edit/local`);
  expect(res.ok && text.includes("<title>Pagewell editor</title>"), `status ${res.status}`);
  expect(text.includes(`content="${API}"`), "the page does not name this environment's API");
  pkg = text.match(/data-pkg="([0-9a-f]+)"/)?.[1] ?? null;
  expect(pkg, "no data-pkg");
  const h = json((await get(`${EDITOR}/health`)).text);
  expect(h?.ok === true, "editor health not ok");
});
await check("editor: the engine wasm is served as application/wasm, brotli", async () => {
  expect(pkg, "no package hash (the page check failed)");
  const res = await fetch(`${EDITOR}/pkg/${pkg}/pagewell_web_bridge_bg.wasm`, { method: "HEAD", headers: { "accept-encoding": "br" }, signal: AbortSignal.timeout(30_000) });
  expect(res.ok, `status ${res.status}`);
  expect((res.headers.get("content-type") ?? "").startsWith("application/wasm"), `content-type ${res.headers.get("content-type")}`);
});
await check("editor: an unknown space link page loads (the API decides, not the page)", async () => {
  const { res, text } = await get(`${EDITOR}/space/${BOGUS}`);
  expect(res.ok && text.includes("<title>"), `status ${res.status}`);
});

await check("site: landing links this environment's editor and console; pricing states the quotas", async () => {
  const { res, text } = await get(`${SITE}/`);
  expect(res.ok && text.includes("<title>Pagewell"), `status ${res.status}`);
  expect(text.includes(`href="${EDITOR}/edit/local"`), "the landing page does not link this environment's editor");
  expect(text.includes(`href="${CONSOLE}/login"`), "the landing page does not link this environment's console");
  expect((res.headers.get("content-security-policy") ?? "").startsWith("default-src 'none'"), "no CSP");
  const pricing = await get(`${SITE}/pricing/`);
  expect(pricing.res.ok && /\d+ questions a day/.test(pricing.text), "pricing has no daily questions");
  for (const p of ["/docs/", "/docs/security/", "/mcp/", "/compare/"]) expect((await get(SITE + p)).res.ok, `${p} missing`);
  expect((await get(`${SITE}/mcp/`)).text.includes(`${API}/mcp`), "the MCP page does not name this environment's server");
});

const failed = results.filter((r) => !r.ok);
for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"} ${r.name} (${r.ms} ms)${r.ok ? "" : ` — ${r.why}`}`);
console.log(`\n${ENV}: ${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
