import { createHash, randomBytes } from "node:crypto";
import { toPublic } from "@mcp-worker/ids";
import { fetchMetadata, metadataUrl, redirectAllowed } from "@mcp-worker/oauth";
import { fixturePdf, mcpWorld, type McpWorld } from "./harness.js";

// OAuth 2.1 for MCP clients (PW7): metadata, registration, the authorize redirect, the console's
// consent routes, the code with PKCE, MCP calls as the person, refresh rotation, a reused refresh
// token ending the grant, revocation, and the refusals.

const ORG_A = "aaaaaaaa-0000-4000-8000-00000000000a";
const ORG_B = "bbbbbbbb-0000-4000-8000-00000000000b";
const ORG_A_PUB = toPublic("org", ORG_A);
const ALICE = "usr_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"; // owner of A
const BOB = "usr_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"; // owner of B only
const REDIRECT = "http://localhost:8976/callback";

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const form = (o: Record<string, string>) => ({ headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(o).toString() });

function setup(): McpWorld {
  const w = mcpWorld({ realOAuth: true });
  w.files.directory.add(ALICE, ORG_A, "owner");
  w.files.directory.add(BOB, ORG_B, "owner");
  return w;
}

async function registerClient(w: McpWorld, uris = [REDIRECT]) {
  const r = await w.raw("POST", "/oauth/register", { headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "Claude", redirect_uris: uris }) });
  expect(r.status).toBe(201);
  return (await r.json()) as Json;
}

function pkce() {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
}

async function approve(w: McpWorld, params: Record<string, string>, user = ALICE, orgId = ORG_A_PUB) {
  return w.raw("POST", "/v1/mcp/oauth/approve", { user, email: "alice@example.com", headers: { "content-type": "application/json" }, body: JSON.stringify({ params, orgId }) });
}

async function connect(w: McpWorld) {
  const client = await registerClient(w);
  const { verifier, challenge } = pkce();
  const params = { response_type: "code", client_id: client.client_id, redirect_uri: REDIRECT, code_challenge: challenge, code_challenge_method: "S256", state: "st8", scope: "pagewell" };
  const to = new URL(((await (await approve(w, params)).json()) as Json).data.redirectTo);
  const tok = await w.raw("POST", "/oauth/token", form({ grant_type: "authorization_code", code: to.searchParams.get("code")!, redirect_uri: REDIRECT, client_id: client.client_id, code_verifier: verifier }));
  expect(tok.status).toBe(200);
  return { client, params, verifier, tokens: (await tok.json()) as Json };
}

describe("mcp-worker OAuth: metadata and registration", () => {
  it("publishes protected-resource and authorization-server metadata", async () => {
    const w = setup();
    for (const p of ["/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/mcp"]) {
      const pr = (await (await w.raw("GET", p)).json()) as Json;
      expect(pr).toMatchObject({ resource: "https://api.example.com/mcp", authorization_servers: ["https://api.example.com"], scopes_supported: ["pagewell"] });
    }
    const as = (await (await w.raw("GET", "/.well-known/oauth-authorization-server")).json()) as Json;
    expect(as).toMatchObject({
      issuer: "https://api.example.com",
      authorization_endpoint: "https://api.example.com/oauth/authorize",
      token_endpoint: "https://api.example.com/oauth/token",
      registration_endpoint: "https://api.example.com/oauth/register",
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
    });
  });

  it("registers public clients with safe redirects only", async () => {
    const w = setup();
    const c = await registerClient(w, [REDIRECT, "https://claude.ai/api/mcp/auth_callback", "com.example.app:/oauth"]);
    expect(c.client_id).toMatch(/^mcc_[0-9a-f]{32}$/);
    expect(c.token_endpoint_auth_method).toBe("none");
    expect(c).not.toHaveProperty("client_secret");
    for (const bad of ["javascript:alert(1)", "http://evil.example/cb", "https://a.example/cb#frag", "https://user:pw@a.example/cb", "data:text/html,x", "file:///etc/passwd", "myapp:/cb"]) expect(redirectAllowed(bad)).toBe(false);
    for (const good of ["http://127.0.0.1:3000/cb", "http://[::1]/cb", "https://claude.ai/api/mcp/auth_callback", "cursor.anysphere:/cb"]) expect(redirectAllowed(good)).toBe(true);
    const refused = await w.raw("POST", "/oauth/register", { headers: { "content-type": "application/json" }, body: JSON.stringify({ redirect_uris: ["http://evil.example/cb"] }) });
    expect([refused.status, ((await refused.json()) as Json).error]).toEqual([400, "invalid_redirect_uri"]);
    const secret = await w.raw("POST", "/oauth/register", { headers: { "content-type": "application/json" }, body: JSON.stringify({ redirect_uris: [REDIRECT], token_endpoint_auth_method: "client_secret_basic" }) });
    expect(secret.status).toBe(400);
  });
});

describe("mcp-worker OAuth: authorize and consent", () => {
  it("sends a good request to the console; shows (never redirects) any bad request before consent", async () => {
    const w = setup();
    const c = await registerClient(w);
    const { challenge } = pkce();
    const good = { response_type: "code", client_id: c.client_id, redirect_uri: REDIRECT, code_challenge: challenge, code_challenge_method: "S256", state: "s1" };
    const ok = await w.raw("GET", `/oauth/authorize?${new URLSearchParams(good)}`);
    expect(ok.status).toBe(302);
    expect(ok.headers.get("location")).toBe(`https://console.example.com/mcp/authorize?${new URLSearchParams(good)}`);

    const unknown = await w.raw("GET", `/oauth/authorize?${new URLSearchParams({ ...good, client_id: `mcc_${"0".repeat(32)}` })}`);
    expect([unknown.status, unknown.headers.get("location")]).toEqual([400, null]);
    const otherRedirect = await w.raw("GET", `/oauth/authorize?${new URLSearchParams({ ...good, redirect_uri: "http://localhost:9999/evil" })}`);
    expect([otherRedirect.status, otherRedirect.headers.get("location")]).toEqual([400, null]);
    expect(await otherRedirect.text()).not.toContain("<script");

    // PW-60: a registered client's bad request is a page too, never a redirect to its address, so
    // this endpoint cannot bounce people to any site that registered a client (RFC 9700 §4.11.2).
    for (const bad of [{ code_challenge_method: "plain" }, { scope: "admin" }, { response_type: "token" }]) {
      const r = await w.raw("GET", `/oauth/authorize?${new URLSearchParams({ ...good, ...bad })}`);
      expect([r.status, r.headers.get("location")]).toEqual([400, null]);
    }
  });

  it("the consent routes: the client's name, deny, approve only for an org the person can use", async () => {
    const w = setup();
    const c = await registerClient(w);
    const { challenge } = pkce();
    const params = { response_type: "code", client_id: c.client_id, redirect_uri: REDIRECT, code_challenge: challenge, code_challenge_method: "S256", state: "s2" };
    const info = (await (await w.raw("GET", `/v1/mcp/oauth/request?${new URLSearchParams(params)}`, { user: ALICE })).json()) as Json;
    expect(info.data).toMatchObject({ client: { id: c.client_id, name: "Claude" }, redirectHost: "localhost:8976", scope: "pagewell" });
    expect((await w.raw("GET", `/v1/mcp/oauth/request?${new URLSearchParams(params)}`)).status).toBe(404);

    const denied = new URL(((await (await w.raw("POST", "/v1/mcp/oauth/deny", { user: ALICE, headers: { "content-type": "application/json" }, body: JSON.stringify({ params }) })).json()) as Json).data.redirectTo);
    expect([denied.searchParams.get("error"), denied.searchParams.get("state"), denied.searchParams.get("code")]).toEqual(["access_denied", "s2", null]);

    expect((await approve(w, params, BOB)).status).toBe(404);
    expect((await approve(w, params, ALICE, "org_nonsense")).status).toBe(404);
    const okBody = ((await (await approve(w, params)).json()) as Json).data;
    const to = new URL(okBody.redirectTo);
    expect(to.searchParams.get("code")).toMatch(/^pwo_ac_/);
    expect(to.searchParams.get("state")).toBe("s2");
    // Only the code's hash is stored.
    const rows = w.files.db.prepare("SELECT id FROM mcp_oauth_codes").all() as Array<{ id: string }>;
    expect(rows.every((r) => /^[0-9a-f]{64}$/.test(r.id))).toBe(true);
    expect(JSON.stringify(rows)).not.toContain(to.searchParams.get("code")!);
  });
});

describe("mcp-worker OAuth: tokens", () => {
  it("exchanges a code once with the right verifier, and the access token is an MCP session as the person in that org", async () => {
    const w = setup();
    const c = await registerClient(w);
    const { verifier, challenge } = pkce();
    const params = { response_type: "code", client_id: c.client_id, redirect_uri: REDIRECT, code_challenge: challenge, code_challenge_method: "S256" };
    const code = () => approve(w, params).then(async (r) => new URL(((await r.json()) as Json).data.redirectTo).searchParams.get("code")!);

    const c1 = await code();
    const wrong = await w.raw("POST", "/oauth/token", form({ grant_type: "authorization_code", code: c1, redirect_uri: REDIRECT, client_id: c.client_id, code_verifier: pkce().verifier }));
    expect([wrong.status, ((await wrong.json()) as Json).error]).toEqual([400, "invalid_grant"]);

    const c2 = await code();
    const otherClient = await registerClient(w);
    expect((await w.raw("POST", "/oauth/token", form({ grant_type: "authorization_code", code: c2, redirect_uri: REDIRECT, client_id: otherClient.client_id, code_verifier: verifier }))).status).toBe(400);

    const c3 = await code();
    const tok = await w.raw("POST", "/oauth/token", form({ grant_type: "authorization_code", code: c3, redirect_uri: REDIRECT, client_id: c.client_id, code_verifier: verifier }));
    expect(tok.status).toBe(200);
    expect(tok.headers.get("cache-control")).toBe("no-store");
    const first = (await tok.json()) as Json;
    expect(first).toMatchObject({ token_type: "Bearer", expires_in: 3600, scope: "pagewell" });
    expect(first.access_token).toMatch(/^pwo_at_/);
    expect(first.refresh_token).toMatch(/^pwo_rt_/);
    expect((await w.post(first.access_token, { jsonrpc: "2.0", id: 1, method: "ping" })).status).toBe(200);
    // The same code again: refused, and the grant it made ends — whoever holds it now may have
    // stolen it (OAuth 2.1 §4.1.3; PW-60).
    expect((await w.raw("POST", "/oauth/token", form({ grant_type: "authorization_code", code: c3, redirect_uri: REDIRECT, client_id: c.client_id, code_verifier: verifier }))).status).toBe(400);
    expect((await w.post(first.access_token, { jsonrpc: "2.0", id: 1, method: "ping" })).status).toBe(401);
    expect((await w.raw("POST", "/oauth/token", form({ grant_type: "refresh_token", refresh_token: first.refresh_token, client_id: c.client_id }))).status).toBe(400);
    // A fresh grant for the rest.
    const t = (await (await w.raw("POST", "/oauth/token", form({ grant_type: "authorization_code", code: await code(), redirect_uri: REDIRECT, client_id: c.client_id, code_verifier: verifier }))).json()) as Json;
    expect(t.access_token).toMatch(/^pwo_at_/);

    // A code expires after five minutes.
    const c4 = await code();
    w.files.now = new Date(w.files.now.getTime() + 6 * 60_000);
    expect((await w.raw("POST", "/oauth/token", form({ grant_type: "authorization_code", code: c4, redirect_uri: REDIRECT, client_id: c.client_id, code_verifier: verifier }))).status).toBe(400);

    // As the person, in org A: their documents, people-only tools, and the client named in the audit log.
    const up = await w.files.request("POST", `/v1/organizations/${ORG_A_PUB}/documents?name=Invoice%20Acme.pdf`, { user: ALICE, body: fixturePdf(2), headers: { "content-type": "application/pdf", "x-pagewell-page-count": "2" } });
    const docId = ((await up.json()) as Json).data.document.id;
    expect((await w.call(t.access_token, "drive_search", { query: "acme" })).structuredContent.documents[0].id).toBe(docId);
    expect((await w.call(t.access_token, "sign_request", { documentId: docId, signers: [{ name: "Ann", email: "ann@example.com" }] })).structuredContent.error.code).toBe("confirmation_required");
    const audit = w.files.db.prepare("SELECT description, actor_id FROM events_audit_entries WHERE category = 'mcp' ORDER BY rowid").all() as Array<Json>;
    expect(audit.at(-1)).toMatchObject({ description: 'Agent "Claude" called sign_request (confirmation_required)', actor_id: ALICE });

    // An hour later the access token is gone.
    w.files.now = new Date(w.files.now.getTime() + 61 * 60_000);
    expect((await w.post(t.access_token, { jsonrpc: "2.0", id: 1, method: "ping" })).status).toBe(401);
  });

  it("rotates refresh tokens; a reused one ends the whole grant; revoke ends it too", async () => {
    const w = setup();
    const { client, tokens } = await connect(w);
    const refresh = (rt: string, clientId = client.client_id) => w.raw("POST", "/oauth/token", form({ grant_type: "refresh_token", refresh_token: rt, client_id: clientId }));
    const ping = async (at: string) => (await w.post(at, { jsonrpc: "2.0", id: 1, method: "ping" })).status;

    expect(await ping(tokens.access_token)).toBe(200);
    const other = await registerClient(w);
    expect((await refresh(tokens.refresh_token, other.client_id)).status).toBe(400);
    const r1 = (await (await refresh(tokens.refresh_token)).json()) as Json;
    expect(r1.refresh_token).not.toBe(tokens.refresh_token);
    expect(await ping(r1.access_token)).toBe(200);
    const reused = await refresh(tokens.refresh_token);
    expect([reused.status, ((await reused.json()) as Json).error]).toEqual([400, "invalid_grant"]);
    // The whole family is gone: the old access token, the new access token, the new refresh token.
    expect(await ping(tokens.access_token)).toBe(401);
    expect(await ping(r1.access_token)).toBe(401);
    expect((await refresh(r1.refresh_token)).status).toBe(400);

    const again = await connect(w);
    const rv = await w.raw("POST", "/oauth/revoke", form({ token: again.tokens.access_token, client_id: again.client.client_id }));
    expect(rv.status).toBe(200);
    expect(await ping(again.tokens.access_token)).toBe(401);
    expect((await refresh(again.tokens.refresh_token, again.client.client_id)).status).toBe(400);
    expect((await w.raw("POST", "/oauth/revoke", form({ token: "pwo_rt_unknown", client_id: again.client.client_id }))).status).toBe(200);
    expect((await w.raw("POST", "/oauth/token", form({ grant_type: "password", client_id: again.client.client_id }))).status).toBe(400);
    expect((await w.raw("POST", "/oauth/token", form({ grant_type: "refresh_token", refresh_token: "x", client_id: "mcc_nope" }))).status).toBe(401);
  });

  it("a person removed from the org loses access through a live token at once (the drive rechecks every call)", async () => {
    const w = setup();
    const { tokens } = await connect(w);
    const up = await w.files.request("POST", `/v1/organizations/${ORG_A_PUB}/documents?name=Plan.pdf`, { user: ALICE, body: fixturePdf(1), headers: { "content-type": "application/pdf", "x-pagewell-page-count": "1" } });
    const docId = ((await up.json()) as Json).data.document.id;
    expect((await w.call(tokens.access_token, "doc_get", { documentId: docId })).isError).toBeUndefined();
    w.files.directory.add(ALICE, ORG_A, "viewer");
    (w.files.directory as unknown as { roles: Map<string, Map<string, string>> }).roles.get(ALICE)!.delete(ORG_A);
    expect((await w.call(tokens.access_token, "doc_get", { documentId: docId })).structuredContent.error.code).toBe("not_found");
  });
});


describe("client ID metadata documents (PW-109)", () => {
  const CID = "https://app.example.com/oauth/client.json";
  const doc = (over: Record<string, unknown> = {}) => ({ client_id: CID, client_name: "Example Agent", redirect_uris: [REDIRECT], token_endpoint_auth_method: "none", ...over });
  const serve = (body: unknown, init: ResponseInit = {}) => (async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" }, ...init })) as unknown as typeof fetch;

  it("only https URLs with a path on a public host name are fetched", () => {
    expect(metadataUrl(CID)).toBe(true);
    for (const bad of [
      "http://app.example.com/client.json",
      "https://app.example.com/",
      "https://app.example.com",
      "https://127.0.0.1/client.json",
      "https://[::1]/client.json",
      "https://localhost/client.json",
      "https://printer.local/client.json",
      "https://api.internal/client.json",
      "https://user:pw@app.example.com/client.json",
      "https://app.example.com/client.json#x",
      "https://app.example.com:8443/client.json",
      "https://app.example.com/a/../client.json",
      `mcc_${"0".repeat(32)}`,
    ]) expect(metadataUrl(bad)).toBe(false);
  });

  it("a document is used only when it names itself and its redirects are allowed", async () => {
    expect(await fetchMetadata(CID, serve(doc()))).toEqual({ name: "Example Agent", redirectUris: [REDIRECT] });
    expect(await fetchMetadata(CID, serve(doc({ client_id: "https://evil.example.com/client.json" })))).toBeNull();
    expect(await fetchMetadata(CID, serve(doc({ redirect_uris: ["javascript:alert(1)"] })))).toBeNull();
    expect(await fetchMetadata(CID, serve(doc({ token_endpoint_auth_method: "client_secret_basic" })))).toBeNull();
    expect(await fetchMetadata(CID, serve(doc(), { status: 302, headers: { location: "https://evil.example.com/" } }))).toBeNull();
    expect(await fetchMetadata(CID, serve({ ...doc(), padding: "x".repeat(6000) }))).toBeNull();
    expect(await fetchMetadata(CID, serve("not json"))).toBeNull();
    expect(await fetchMetadata(CID, (async () => { throw new Error("offline"); }) as unknown as typeof fetch)).toBeNull();
  });

  it("an app identified by its document connects end to end; the console sees where it is described", async () => {
    const w = setup();
    const real = globalThis.fetch;
    let fetches = 0;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === CID) {
        fetches++;
        return new Response(JSON.stringify(doc()), { status: 200, headers: { "content-type": "application/json" } });
      }
      return real(input, init);
    }) as typeof fetch;
    try {
      const { verifier, challenge } = pkce();
      const params = { response_type: "code", client_id: CID, redirect_uri: REDIRECT, code_challenge: challenge, code_challenge_method: "S256", state: "c1", scope: "pagewell" };
      expect((await w.raw("GET", `/oauth/authorize?${new URLSearchParams(params)}`)).status).toBe(302);
      const info = (await (await w.raw("GET", `/v1/mcp/oauth/request?${new URLSearchParams(params)}`, { user: ALICE })).json()) as Json;
      expect(info.data.client).toEqual({ id: CID, name: "Example Agent" });
      const to = new URL(((await (await approve(w, params)).json()) as Json).data.redirectTo);
      const tok = await w.raw("POST", "/oauth/token", form({ grant_type: "authorization_code", code: to.searchParams.get("code")!, redirect_uri: REDIRECT, client_id: CID, code_verifier: verifier }));
      expect(tok.status).toBe(200);
      const access = ((await tok.json()) as Json).access_token as string;
      expect((await w.post(access, { jsonrpc: "2.0", id: 1, method: "ping" })).status).toBe(200);
      // Fetched once, then kept for the hour.
      expect(fetches).toBe(1);
      // A redirect the document does not list is refused before the person is involved.
      const evil = await w.raw("GET", `/oauth/authorize?${new URLSearchParams({ ...params, redirect_uri: "https://evil.example.com/cb" })}`);
      expect(evil.status).toBe(400);
    } finally {
      globalThis.fetch = real;
    }
  });

  it("the server says it supports metadata documents", async () => {
    const w = setup();
    const meta = (await (await w.raw("GET", "/.well-known/oauth-authorization-server")).json()) as Json;
    expect(meta.client_id_metadata_document_supported).toBe(true);
  });
});
