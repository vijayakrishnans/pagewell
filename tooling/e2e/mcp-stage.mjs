#!/usr/bin/env node
// The remote MCP server, end to end on a deployed environment (PW7): an API key and (when the
// OAuth endpoints are there) a scripted OAuth client that registers, is approved through the
// console's consent API as a person, calls tools with its access token, refreshes (rotation),
// has a reused refresh token end the grant, and revokes. Generated PDFs only.
//
//   node tooling/e2e/mcp-stage.mjs [--api https://pagewell-api-edge-stage.<sub>.workers.dev]
//
// Signs in with the magic-link codes stage returns inline (refuses elsewhere). Keys, codes and
// tokens stay in memory and are never printed; the API key is revoked at the end.
import { createHash, randomBytes } from "node:crypto";

const arg = (n, f) => {
  const i = process.argv.indexOf(`--${n}`);
  return i >= 0 ? process.argv[i + 1] : f;
};
const API = arg("api", "https://pagewell-api-edge-stage.vijayakrishnan12994.workers.dev").replace(/\/$/, "");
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

function fixturePdf(pages, tag) {
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", `<< /Type /Pages /Kids [${Array.from({ length: pages }, (_, i) => `${4 + i * 2} 0 R`).join(" ")}] /Count ${pages} >>`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  for (let i = 0; i < pages; i++) {
    const text = `BT /F1 20 Tf 72 700 Td (Generated ${tag} page ${i + 1}. Nothing here is a real document.) Tj ET`;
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
  return fetch(API + path, { method, headers: h, body, redirect: "manual" });
}
const data = async (res) => (await res.json()).data;

async function signIn(who) {
  const email = `pw-mcp-${who}-${run}@example.com`;
  const s = await data(await call(null, "POST", "/v1/auth/login/start", { json: { email } }));
  if (s?.delivery?.mode !== "local_debug") {
    console.error("This environment does not return login codes inline (not stage?); stopping.");
    process.exit(2);
  }
  const done = await data(await call(null, "POST", "/v1/auth/login/complete", { json: { challengeId: s.challengeId, code: s.delivery.code } }));
  const orgId = (await data(await call(done.token, "POST", "/v1/organizations", { json: { name: `Mcp${who}`, slug: `mcp-${who}-${run}` } }))).organization.id;
  check(`sign in ${who} with an org`, Boolean(done.token && orgId));
  return { token: done.token, email, orgId };
}

let rpcId = 0;
async function mcp(bearer, method, params, headers = {}) {
  const res = await call(bearer, "POST", "/mcp", { json: { jsonrpc: "2.0", id: ++rpcId, method, ...(params ? { params } : {}) }, headers: { accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18", ...headers } });
  const text = await res.text();
  let body = null;
  try {
    body = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  return { status: res.status, headers: res.headers, body };
}
const tool = async (bearer, name, args = {}) => (await mcp(bearer, "tools/call", { name, arguments: args })).body?.result;

const owner = await signIn("owner");
const other = await signIn("other");
const A = `/v1/organizations/${owner.orgId}`;
const invoice = (await data(await call(owner.token, "POST", `${A}/documents?name=${encodeURIComponent(`Invoice Acme ${run}.pdf`)}`, { body: fixturePdf(4, "invoice"), headers: { "content-type": "application/pdf", "x-pagewell-page-count": "4" } }))).document;
await call(owner.token, "POST", `${A}/documents?name=${encodeURIComponent(`Contract Globex ${run}.pdf`)}`, { body: fixturePdf(1, "contract"), headers: { "content-type": "application/pdf", "x-pagewell-page-count": "1" } });
check("upload generated PDFs", Boolean(invoice?.id));

// ── API keys ────────────────────────────────────────────────────────────────
const keyRes = await call(owner.token, "POST", `${A}/api-keys`, { json: { label: `mcp-stage-${run}`, role: "builder" } });
const key = (await data(keyRes))?.apiKey;
check("create an API key (builder)", keyRes.status === 201 && typeof key?.secret === "string", `status ${keyRes.status}`);
const otherKey = (await data(await call(other.token, "POST", `/v1/organizations/${other.orgId}/api-keys`, { json: { label: `mcp-stage-other-${run}`, role: "builder" } })))?.apiKey;

const noAuth = await mcp(null, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "mcp-stage", version: "1" } });
check("no bearer → 401 with the resource metadata hint", noAuth.status === 401 && /resource_metadata=/.test(noAuth.headers.get("www-authenticate") ?? ""));
check("a console session token is refused", (await mcp(owner.token, "ping")).status === 401);
const init = await mcp(key.secret, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "mcp-stage", version: "1" } });
check("initialize with an API key", init.status === 200 && init.body?.result?.protocolVersion === "2025-06-18" && init.body.result.serverInfo?.name === "pagewell", JSON.stringify(init.body?.error ?? {}));
const session = init.headers.get("mcp-session-id");
check("a session id comes back", Boolean(session));
const list = await mcp(key.secret, "tools/list", {}, { "mcp-session-id": session });
// Named, not counted: a new tool should fail this until the list here says it is meant (PW-117).
const TOOLS = ["comment_add", "comment_list", "doc_ask", "doc_get", "doc_share", "doc_versions", "drive_list", "drive_search", "job_status", "pdf_run", "sign_request", "tool_call", "tool_search"];
const listed = (list.body?.result?.tools ?? []).map((t) => t.name).sort();
check(`tools/list: the ${TOOLS.length} tools`, JSON.stringify(listed) === JSON.stringify(TOOLS), listed.join(" "));
const found = await tool(key.secret, "drive_search", { query: "acme" });
check("drive_search finds the Acme invoice only", found?.structuredContent?.documents?.length === 1 && found.structuredContent.documents[0].id === invoice.id);
check("doc_get", (await tool(key.secret, "doc_get", { documentId: invoice.id }))?.structuredContent?.document?.pageCount === 4);
const comment = await tool(key.secret, "comment_add", { documentId: invoice.id, page: 2, text: "Generated comment from an API key" });
check("comment_add", /^thr_/.test(comment?.structuredContent?.threadId ?? ""));
const ask = await tool(key.secret, "doc_share", { documentId: invoice.id, email: `pw-mcp-rahul-${run}@example.com`, role: "viewer" });
check("doc_share asks for a confirmation first", ask?.structuredContent?.error?.code === "confirmation_required");
// PW-58: the token alone is not enough; a person (for a key, an admin) approves in the console.
const shareArgs = { documentId: invoice.id, email: `pw-mcp-rahul-${run}@example.com`, role: "viewer" };
check("the approval link points at the console, without the token", /\/mcp\/approve\/mca_[0-9a-f]{32}\?org=org_/.test(ask?.structuredContent?.error?.approvalUrl ?? "") && !ask.structuredContent.error.approvalUrl.includes(ask.structuredContent.error.confirmation));
check("before approval the call waits", (await tool(key.secret, "doc_share", { ...shareArgs, confirmation: ask.structuredContent.error.confirmation }))?.structuredContent?.error?.code === "confirmation_pending");
const approvalPath = (url) => {
  const u = new URL(url);
  return `/v1/organizations/${u.searchParams.get("org")}/mcp/approvals/${u.pathname.split("/").pop()}`;
};
const seen = await data(await call(owner.token, "GET", approvalPath(ask.structuredContent.error.approvalUrl)));
check("the owner sees what the key asks to do", seen?.approval?.tool === "doc_share" && seen.approval.args?.email === shareArgs.email && seen.approval.status === "pending");
check("an API key cannot approve its own call", (await call(key.secret, "POST", approvalPath(ask.structuredContent.error.approvalUrl), { json: { approve: true } })).status === 404);
check("the owner approves", (await call(owner.token, "POST", approvalPath(ask.structuredContent.error.approvalUrl), { json: { approve: true } })).status === 200);
const shared = await tool(key.secret, "doc_share", { ...shareArgs, confirmation: ask.structuredContent.error.confirmation });
check("doc_share goes ahead with the confirmation", shared?.structuredContent?.shared === true);
check("the confirmation is single-use", (await tool(key.secret, "doc_share", { documentId: invoice.id, email: `pw-mcp-rahul-${run}@example.com`, role: "viewer", confirmation: ask.structuredContent.error.confirmation }))?.structuredContent?.error?.code === "confirmation_invalid");
check("sign_request is refused for an API key", (await tool(key.secret, "sign_request", { documentId: invoice.id, signers: [{ name: "X", email: "x@example.com" }] }))?.structuredContent?.error?.code === "person_required");
const job = await tool(key.secret, "pdf_run", { operation: "extract", documentIds: [invoice.id], options: { pages: [2, 3] } });
check("pdf_run queues the job", job?.structuredContent?.job?.status === "queued", JSON.stringify(job?.structuredContent ?? {}));
// The pdf-runner runs it (PW-61): follow it with job_status until it ends.
let jobEnd = job?.structuredContent?.job;
for (let i = 0; jobEnd?.id && i < 60 && !["succeeded", "failed", "canceled"].includes(jobEnd.status); i++) {
  await new Promise((r) => setTimeout(r, 3000));
  jobEnd = (await tool(key.secret, "job_status", { jobId: jobEnd.id }))?.structuredContent?.job ?? jobEnd;
}
check("job_status follows pdf_run to succeeded", jobEnd?.status === "succeeded", JSON.stringify(jobEnd ?? {}).slice(0, 300));
const theirs = await tool(otherKey.secret, "doc_get", { documentId: invoice.id });
check("another org's key gets not_found", theirs?.structuredContent?.error?.code === "not_found");
check("another org's key finds nothing", (await tool(otherKey.secret, "drive_search", { query: "acme" }))?.structuredContent?.documents?.length === 0);
const activity = await data(await call(owner.token, "GET", `${A}/documents/${invoice.id}/activity`));
check("the calls are in the document's activity", JSON.stringify(activity ?? {}).includes("comment_add") || JSON.stringify(activity ?? {}).includes("agent.tool_called"), "activity shows the tool calls");

// ── OAuth (when deployed) ───────────────────────────────────────────────────
const meta = await call(null, "GET", "/.well-known/oauth-authorization-server");
if (meta.status !== 200) {
  console.log("· OAuth endpoints not deployed here yet; skipping the OAuth part");
} else {
  const as = await meta.json();
  check("MCP answers any origin, exposing the session id", init.headers.get("access-control-allow-origin") === "*" && (init.headers.get("access-control-expose-headers") ?? "").includes("mcp-session-id"));
  check("authorization server metadata (S256, public clients)", as.code_challenge_methods_supported?.includes("S256") && as.token_endpoint_auth_methods_supported?.includes("none"));
  const pr = await (await call(null, "GET", "/.well-known/oauth-protected-resource/mcp")).json();
  check("protected resource metadata points at the issuer", pr.resource === `${API}/mcp` && pr.authorization_servers?.[0] === as.issuer);
  const redirect = "http://localhost:8976/callback";
  const reg = await call(null, "POST", "/oauth/register", { json: { client_name: "mcp-stage client", redirect_uris: [redirect] } });
  const client = await reg.json();
  check("register a public client", reg.status === 201 && /^mcc_/.test(client.client_id ?? ""));
  check("a javascript: redirect is refused", (await call(null, "POST", "/oauth/register", { json: { redirect_uris: ["javascript:alert(1)"] } })).status === 400);
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const state = randomBytes(8).toString("hex");
  const params = { response_type: "code", client_id: client.client_id, redirect_uri: redirect, code_challenge: challenge, code_challenge_method: "S256", state, scope: "pagewell", resource: `${API}/mcp` };
  const authz = await call(null, "GET", `/oauth/authorize?${new URLSearchParams(params)}`);
  check("authorize sends the person to the console's consent page", authz.status === 302 && /\/mcp\/authorize\?/.test(authz.headers.get("location") ?? ""));
  const req = await data(await call(owner.token, "GET", `/v1/mcp/oauth/request?${new URLSearchParams(params)}`));
  check("the consent page learns the client's name", req?.client?.name === "mcp-stage client" && req.redirectHost === "localhost:8976");
  const strangerApprove = await call(other.token, "POST", "/v1/mcp/oauth/approve", { json: { params, orgId: owner.orgId } });
  check("a person cannot approve for an org they are not in", strangerApprove.status === 404);
  const approved = await data(await call(owner.token, "POST", "/v1/mcp/oauth/approve", { json: { params, orgId: owner.orgId } }));
  const back = new URL(approved.redirectTo);
  check("approve → back to the client with a code, the state and the issuer", back.origin + back.pathname === redirect && back.searchParams.get("state") === state && back.searchParams.get("iss") === as.issuer && Boolean(back.searchParams.get("code")));
  const form = (o) => ({ body: new URLSearchParams(o).toString(), headers: { "content-type": "application/x-www-form-urlencoded" } });
  const bad = await call(null, "POST", "/oauth/token", form({ grant_type: "authorization_code", code: back.searchParams.get("code"), redirect_uri: redirect, client_id: client.client_id, code_verifier: randomBytes(32).toString("base64url") }));
  check("a wrong PKCE verifier is refused", bad.status === 400 && (await bad.json()).error === "invalid_grant");
  // That attempt spent the code (single use): approve again for a fresh one.
  const again = new URL((await data(await call(owner.token, "POST", "/v1/mcp/oauth/approve", { json: { params, orgId: owner.orgId } }))).redirectTo);
  const tok = await call(null, "POST", "/oauth/token", form({ grant_type: "authorization_code", code: again.searchParams.get("code"), redirect_uri: redirect, client_id: client.client_id, code_verifier: verifier }));
  const tokens = await tok.json();
  check("exchange the code with PKCE", tok.status === 200 && /^pwo_at_/.test(tokens.access_token ?? "") && /^pwo_rt_/.test(tokens.refresh_token ?? "") && tokens.expires_in === 3600);
  // The replay check comes at the end of this section: since PW-60 a replayed code ends its grant.
  const asPerson = await mcp(tokens.access_token, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "mcp-stage", version: "1" } });
  check("initialize with the OAuth access token", asPerson.status === 200);
  // The invoice and, since the runner is live, the pages pdf_run extracted from it ("… (pages 2, 3)").
  const asPersonFound = (await tool(tokens.access_token, "drive_search", { query: "acme" }))?.structuredContent?.documents ?? [];
  check("drive_search as the person", asPersonFound.some((d) => d.id === invoice.id) && asPersonFound.some((d) => /\(pages 2, 3\)/.test(d.name ?? "")), asPersonFound.map((d) => d.name).join(" | "));
  const signAsk = await tool(tokens.access_token, "sign_request", { documentId: invoice.id, signers: [{ name: "Ann Example", email: `pw-mcp-ann-${run}@example.com` }] });
  check("sign_request is open to a person (asks for a confirmation)", signAsk?.structuredContent?.error?.code === "confirmation_required");
  const refreshed = await (await call(null, "POST", "/oauth/token", form({ grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: client.client_id }))).json();
  check("refresh rotates both tokens", /^pwo_at_/.test(refreshed.access_token ?? "") && refreshed.refresh_token !== tokens.refresh_token);
  check("the new access token works", (await mcp(refreshed.access_token, "ping")).status === 200);
  const reuse = await call(null, "POST", "/oauth/token", form({ grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: client.client_id }));
  check("reusing the old refresh token is refused…", reuse.status === 400);
  check("…and ends the whole grant", (await mcp(refreshed.access_token, "ping")).status === 401);
  // A code works once, and replaying it ends the grant it issued (PW-60, RFC 6749 §4.1.2).
  const fourth = new URL((await data(await call(owner.token, "POST", "/v1/mcp/oauth/approve", { json: { params, orgId: owner.orgId } }))).redirectTo);
  const codeForm = form({ grant_type: "authorization_code", code: fourth.searchParams.get("code"), redirect_uri: redirect, client_id: client.client_id, code_verifier: verifier });
  const t4 = await (await call(null, "POST", "/oauth/token", codeForm)).json();
  check("a fresh code's token works", (await mcp(t4.access_token, "ping")).status === 200);
  check("the code works once", (await call(null, "POST", "/oauth/token", codeForm)).status === 400);
  check("replaying the code ends the grant it issued", (await mcp(t4.access_token, "ping")).status === 401);
  // A fresh grant, then revoke it.
  const third = new URL((await data(await call(owner.token, "POST", "/v1/mcp/oauth/approve", { json: { params, orgId: owner.orgId } }))).redirectTo);
  const t3 = await (await call(null, "POST", "/oauth/token", form({ grant_type: "authorization_code", code: third.searchParams.get("code"), redirect_uri: redirect, client_id: client.client_id, code_verifier: verifier }))).json();
  check("revoke answers 200", (await call(null, "POST", "/oauth/revoke", form({ token: t3.refresh_token, client_id: client.client_id }))).status === 200);
  check("a revoked grant's access token stops working", (await mcp(t3.access_token, "ping")).status === 401);
}

// ── clean up ────────────────────────────────────────────────────────────────
check("revoke the API keys", (await call(owner.token, "DELETE", `${A}/api-keys/${key.id}`)).ok && (await call(other.token, "DELETE", `/v1/organizations/${other.orgId}/api-keys/${otherKey.id}`)).ok);
check("a revoked key is refused", (await mcp(key.secret, "ping")).status === 401);
console.log(`\n${passed} checks passed on ${API}`);
