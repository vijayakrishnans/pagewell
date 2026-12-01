import { createHash, randomBytes } from "node:crypto";
import { toPublic } from "@mcp-worker/ids";
import { fixturePdf, mcpWorld, type McpWorld } from "./harness.js";

// The console's MCP page (PW7): the tool list, a person's connected apps and Disconnect, and API
// keys an admin trusts to act without confirmations.

const ORG_A = "aaaaaaaa-0000-4000-8000-00000000000a";
const A = toPublic("org", ORG_A);
const ALICE = "usr_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"; // owner of A
const VERA = "usr_cccccccccccccccccccccccccccccccc"; // viewer of A
const SP_A = "sp_a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1";
const KEY_A = "pwk_test_aaaaaaaaaaaaaaaaaaaaaaaa";
const REDIRECT = "http://localhost:8976/callback";

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

function setup(): McpWorld {
  const w = mcpWorld({ realOAuth: true });
  w.files.directory.add(ALICE, ORG_A, "owner");
  w.files.directory.add(VERA, ORG_A, "viewer");
  w.files.directory.add(SP_A, ORG_A, "builder");
  w.keys.set(KEY_A, { actorType: "service_principal", actorId: SP_A, orgId: ORG_A });
  return w;
}

const as = (user: string) => ({ user, email: `${user.slice(4, 8)}@example.com` });

async function connectAs(w: McpWorld, user: string) {
  const reg = (await (await w.raw("POST", "/oauth/register", { headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "Cursor", redirect_uris: [REDIRECT] }) })).json()) as Json;
  const verifier = randomBytes(32).toString("base64url");
  const params = { response_type: "code", client_id: reg.client_id, redirect_uri: REDIRECT, code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256" };
  const ap = await w.raw("POST", "/v1/mcp/oauth/approve", { ...as(user), headers: { "content-type": "application/json" }, body: JSON.stringify({ params, orgId: A }) });
  const code = new URL(((await ap.json()) as Json).data.redirectTo).searchParams.get("code")!;
  const tok = await w.raw("POST", "/oauth/token", { headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: REDIRECT, client_id: reg.client_id, code_verifier: verifier }).toString() });
  return (await tok.json()) as Json;
}

describe("mcp-worker settings", () => {
  it("lists the tools for anyone signed in", async () => {
    const w = setup();
    const r = (await (await w.raw("GET", `/v1/organizations/${A}/mcp/tools`, as(VERA))).json()) as Json;
    expect(r.data.tools).toHaveLength(11);
    expect(r.data.tools.find((t: Json) => t.name === "sign_request")).toMatchObject({ needsConfirmation: true, personOnly: true, readOnly: false });
    expect((await w.raw("GET", `/v1/organizations/${A}/mcp/tools`)).status).toBe(404);
  });

  it("a person sees and disconnects only their own connected apps", async () => {
    const w = setup();
    const alice = await connectAs(w, ALICE);
    await connectAs(w, VERA);
    const list = (await (await w.raw("GET", `/v1/organizations/${A}/mcp/connections`, as(ALICE))).json()) as Json;
    expect(list.data.connections).toHaveLength(1);
    expect(list.data.connections[0]).toMatchObject({ client: { name: "Cursor" } });
    const id = list.data.connections[0].id as string;
    expect(id).toMatch(/^mcg_[0-9a-f]{32}$/);
    // Vera cannot end Alice's connection.
    expect((await w.raw("DELETE", `/v1/organizations/${A}/mcp/connections/${id}`, as(VERA))).status).toBe(404);
    expect((await w.post(alice.access_token, { jsonrpc: "2.0", id: 1, method: "ping" })).status).toBe(200);
    expect((await w.raw("DELETE", `/v1/organizations/${A}/mcp/connections/${id}`, as(ALICE))).status).toBe(204);
    expect((await w.post(alice.access_token, { jsonrpc: "2.0", id: 1, method: "ping" })).status).toBe(401);
    expect(((await (await w.raw("GET", `/v1/organizations/${A}/mcp/connections`, as(ALICE))).json()) as Json).data.connections).toHaveLength(0);
    expect(((await (await w.raw("GET", `/v1/organizations/${A}/mcp/connections`, as(VERA))).json()) as Json).data.connections).toHaveLength(1);
  });

  it("an owner sees everyone's connected apps and can end one, which is audited; a viewer cannot (PW-103)", async () => {
    const w = setup();
    await connectAs(w, ALICE);
    const vera = await connectAs(w, VERA);
    const all = (await (await w.raw("GET", `/v1/organizations/${A}/mcp/connections?all=1`, as(ALICE))).json()) as Json;
    expect(all.data.connections).toHaveLength(2);
    const verasConn = all.data.connections.find((c: Json) => c.person.userId === VERA);
    expect(verasConn).toMatchObject({ client: { name: "Cursor" }, person: { userId: VERA, email: "cccc@example.com" } });
    // A viewer may not list everyone's, or end someone else's.
    expect((await w.raw("GET", `/v1/organizations/${A}/mcp/connections?all=1`, as(VERA))).status).toBe(404);
    const alicesId = all.data.connections.find((c: Json) => c.person.userId === ALICE).id;
    expect((await w.raw("DELETE", `/v1/organizations/${A}/mcp/connections/${alicesId}`, as(VERA))).status).toBe(404);
    // The owner ends Vera's: her app stops at once, and the audit log says so.
    expect((await w.post(vera.access_token, { jsonrpc: "2.0", id: 1, method: "ping" })).status).toBe(200);
    expect((await w.raw("DELETE", `/v1/organizations/${A}/mcp/connections/${verasConn.id}`, as(ALICE))).status).toBe(204);
    expect((await w.post(vera.access_token, { jsonrpc: "2.0", id: 1, method: "ping" })).status).toBe(401);
    const audit = w.files.db.prepare(`SELECT description FROM events_audit_entries WHERE source = 'mcp-worker' AND category = 'mcp'`).all() as Array<{ description: string }>;
    expect(audit.map((a) => a.description)).toContain("Disconnected Cursor for cccc@example.com");
    // A plain list still shows only your own.
    expect(((await (await w.raw("GET", `/v1/organizations/${A}/mcp/connections`, as(ALICE))).json()) as Json).data.connections[0].person).toBeUndefined();
  });

  it("an owner trusts a key to skip confirmations; a viewer cannot; people always confirm", async () => {
    const w = setup();
    const up = await w.files.request("POST", `/v1/organizations/${A}/documents?name=Plan.pdf`, { user: ALICE, body: fixturePdf(1), headers: { "content-type": "application/pdf", "x-pagewell-page-count": "1" } });
    const doc = ((await up.json()) as Json).data.document.id;
    const share = (email: string) => ({ documentId: doc, email, role: "viewer" });
    expect((await w.call(KEY_A, "doc_share", share("a@example.com"))).structuredContent.error.code).toBe("confirmation_required");

    const put = (user: string, body: unknown) => w.raw("PUT", `/v1/organizations/${A}/mcp/keys/${SP_A}`, { ...as(user), headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    expect((await put(VERA, { confirmations: false })).status).toBe(404);
    expect((await w.raw("GET", `/v1/organizations/${A}/mcp/keys`, as(VERA))).status).toBe(404);
    expect((await put(ALICE, { confirmations: "no" })).status).toBe(422);
    expect((await put(ALICE, { confirmations: false })).status).toBe(200);
    expect(((await (await w.raw("GET", `/v1/organizations/${A}/mcp/keys`, as(ALICE))).json()) as Json).data.trusted.map((k: Json) => k.servicePrincipalId)).toEqual([SP_A]);

    const direct = await w.call(KEY_A, "doc_share", share("b@example.com"));
    expect(direct.isError).toBeUndefined();
    expect(direct.structuredContent.shared).toBe(true);

    // A person's OAuth connection always confirms, whatever the keys say.
    const alice = await connectAs(w, ALICE);
    expect((await w.call(alice.access_token, "doc_share", share("c@example.com"))).structuredContent.error.code).toBe("confirmation_required");

    expect((await put(ALICE, { confirmations: true })).status).toBe(200);
    expect((await w.call(KEY_A, "doc_share", share("d@example.com"))).structuredContent.error.code).toBe("confirmation_required");
    expect(((await (await w.raw("GET", `/v1/organizations/${A}/mcp/keys`, as(ALICE))).json()) as Json).data.trusted).toEqual([]);
  });
});

describe("mcp-worker reads from the primary", () => {
  it("asks D1 for a first-primary session, so a revocation is seen at once", async () => {
    const { primaryDb } = await import("@mcp-worker/db");
    const seen: string[] = [];
    const session = { prepare: () => null };
    const db = { withSession: (c: string) => (seen.push(c), session) };
    expect(primaryDb({ ENVIRONMENT: "test", PLATFORM_DB: db as unknown as D1Database })).toBe(session);
    expect(seen).toEqual(["first-primary"]);
    const plain = { prepare: () => null } as unknown as D1Database;
    expect(primaryDb({ ENVIRONMENT: "test", PLATFORM_DB: plain })).toBe(plain);
    expect(primaryDb({ ENVIRONMENT: "test" })).toBeNull();
  });
});
