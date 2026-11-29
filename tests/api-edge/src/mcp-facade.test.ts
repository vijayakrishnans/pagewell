import { isMcpRoute, isOpenCorsPath, handleMcpRoute } from "@api-edge/mcp-facade";
import { handlePreflight } from "@api-edge/cors";

// Pagewell's remote MCP facade (PW7): only /mcp goes to mcp-worker, with the bearer and MCP's
// own headers and nothing else (no cookie, no actor headers: mcp-worker authenticates itself).
describe("api-edge MCP facade", () => {
  it("routes /mcp only", () => {
    expect(isMcpRoute("/mcp")).toBe(true);
    for (const p of ["/mcp/", "/mcp/x", "/v1/mcp", "/mcpx"]) expect(isMcpRoute(p)).toBe(false);
  });

  it("forwards the bearer and MCP headers, drops cookies and spoofed actor headers, keeps the answer's session id", async () => {
    const calls: Array<{ url: string; init: RequestInit; body: string }> = [];
    const mcp = {
      fetch: async (url: string, init: RequestInit) => {
        calls.push({ url, init, body: await new Response(init.body).text() });
        return Response.json({ jsonrpc: "2.0", id: 1, result: {} }, { headers: { "mcp-session-id": "mcs_x.y" } });
      },
    } as unknown as Fetcher;
    const res = await handleMcpRoute(
      new Request("https://api.example.com/mcp", {
        method: "POST",
        headers: {
          authorization: "Bearer sk_live_example_example",
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          "mcp-protocol-version": "2025-06-18",
          "mcp-session-id": "mcs_a.b",
          cookie: "s=1",
          "x-actor-subject-id": "usr_spoofed",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
      }),
      { MCP_WORKER: mcp, ENVIRONMENT: "test" },
      "req",
      "/mcp",
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("mcp-session-id")).toBe("mcs_x.y");
    expect(calls[0]!.url).toBe("https://mcp.internal/mcp");
    const h = new Headers(calls[0]!.init.headers as HeadersInit);
    expect([h.get("authorization"), h.get("mcp-protocol-version"), h.get("mcp-session-id"), h.get("cookie"), h.get("x-actor-subject-id")]).toEqual(["Bearer sk_live_example_example", "2025-06-18", "mcs_a.b", null, null]);
    expect(JSON.parse(calls[0]!.body).method).toBe("ping");
  });

  it("refuses a body over 1 MiB and answers 503 when mcp-worker is not bound", async () => {
    const big = await handleMcpRoute(new Request("https://api.example.com/mcp", { method: "POST", headers: { "content-length": String(2 * 1024 * 1024) }, body: "x" }), { MCP_WORKER: {} as Fetcher, ENVIRONMENT: "test" }, "req", "/mcp");
    expect(big.status).toBe(413);
    const none = await handleMcpRoute(new Request("https://api.example.com/mcp", { method: "POST", body: "{}" }), { ENVIRONMENT: "test" }, "req", "/mcp");
    expect(none.status).toBe(503);
  });
});

describe("api-edge MCP OAuth routes and CORS", () => {
  it("routes the OAuth endpoints and the consent routes, nothing nearby", () => {
    for (const p of ["/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/mcp", "/.well-known/oauth-authorization-server", "/oauth/register", "/oauth/authorize", "/oauth/token", "/oauth/revoke", "/v1/mcp/oauth/request", "/v1/mcp/oauth/approve", "/v1/mcp/oauth/deny"]) expect(isMcpRoute(p)).toBe(true);
    for (const p of ["/oauth/admin", "/.well-known/openid-configuration", "/v1/mcp/oauth/codes"]) expect(isMcpRoute(p)).toBe(false);
    expect(isOpenCorsPath("/oauth/token")).toBe(true);
    expect(isOpenCorsPath("/v1/mcp/oauth/approve")).toBe(false);
  });

  it("answers any origin's preflight on /mcp and OAuth without credentials, and keeps the console's CORS elsewhere", () => {
    const pre = handlePreflight(new Request("https://api.example.com/mcp", { method: "OPTIONS", headers: { origin: "https://inspector.example" } }), { ENVIRONMENT: "test" })!;
    expect([pre.status, pre.headers.get("access-control-allow-origin"), pre.headers.get("access-control-allow-credentials")]).toEqual([204, "*", null]);
    expect(pre.headers.get("access-control-allow-headers")).toContain("mcp-protocol-version");
    const other = handlePreflight(new Request("https://api.example.com/v1/mcp/oauth/approve", { method: "OPTIONS", headers: { origin: "https://inspector.example" } }), { ENVIRONMENT: "test" })!;
    expect(other.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("passes the token endpoint through with open CORS and no authorization header; redirects are not followed", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const mcp = {
      fetch: async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return url.includes("/oauth/authorize") ? new Response(null, { status: 302, headers: { location: "https://console.example.com/mcp/authorize?x=1" } }) : Response.json({ access_token: "t" });
      },
    } as unknown as Fetcher;
    const tok = await handleMcpRoute(new Request("https://api.example.com/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", authorization: "Basic eA==", cookie: "s=1" }, body: "grant_type=x" }), { MCP_WORKER: mcp, ENVIRONMENT: "test" }, "req", "/oauth/token");
    expect(tok.headers.get("access-control-allow-origin")).toBe("*");
    const h = new Headers(calls[0]!.init.headers as HeadersInit);
    expect([h.get("authorization"), h.get("cookie"), h.get("content-type")]).toEqual([null, null, "application/x-www-form-urlencoded"]);
    const authz = await handleMcpRoute(new Request("https://api.example.com/oauth/authorize?client_id=mcc_1&state=s"), { MCP_WORKER: mcp, ENVIRONMENT: "test" }, "req", "/oauth/authorize");
    expect([authz.status, authz.headers.get("location")]).toEqual([302, "https://console.example.com/mcp/authorize?x=1"]);
    expect(calls[1]!.url).toBe("https://mcp.internal/oauth/authorize?client_id=mcc_1&state=s");
    expect(calls[1]!.init.redirect).toBe("manual");
  });

  it("the consent routes need a signed-in person and pass them down as actor headers", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const mcp = { fetch: async (url: string, init: RequestInit) => (calls.push({ url, init }), Response.json({ data: { redirectTo: "http://localhost/cb" } })) } as unknown as Fetcher;
    const identity = (actor: Record<string, string>) => ({ fetch: async () => Response.json({ data: { actor } }) }) as unknown as Fetcher;
    const req = () => new Request("https://api.example.com/v1/mcp/oauth/approve", { method: "POST", headers: { authorization: `Bearer sps_ses_${"a".repeat(40)}`, "content-type": "application/json", "x-actor-subject-id": "usr_spoofed" }, body: "{}" });
    const unauth = await handleMcpRoute(new Request("https://api.example.com/v1/mcp/oauth/approve", { method: "POST", body: "{}" }), { MCP_WORKER: mcp, ENVIRONMENT: "test" }, "req", "/v1/mcp/oauth/approve");
    expect(unauth.status).toBe(401);
    const asKey = await handleMcpRoute(req(), { MCP_WORKER: mcp, IDENTITY_WORKER: identity({ actorType: "service_principal", actorId: "sp_x", orgId: "org_x" }), ENVIRONMENT: "test" }, "req", "/v1/mcp/oauth/approve");
    expect(asKey.status).toBe(404);
    const ok = await handleMcpRoute(req(), { MCP_WORKER: mcp, IDENTITY_WORKER: identity({ actorType: "user", actorId: "usr_alice", email: "alice@example.com" }), ENVIRONMENT: "test" }, "req", "/v1/mcp/oauth/approve");
    expect(ok.status).toBe(200);
    const h = new Headers(calls.at(-1)!.init.headers as HeadersInit);
    expect([h.get("x-actor-subject-id"), h.get("x-actor-subject-type"), h.get("x-actor-email"), h.get("authorization")]).toEqual(["usr_alice", "user", "alice@example.com", null]);
    const wrongMethod = await handleMcpRoute(new Request("https://api.example.com/v1/mcp/oauth/approve"), { MCP_WORKER: mcp, ENVIRONMENT: "test" }, "req", "/v1/mcp/oauth/approve");
    expect(wrongMethod.status).toBe(405);
  });
});

describe("api-edge MCP settings routes", () => {
  it("routes the org's MCP page paths with the person as actor, and nothing else under /mcp", async () => {
    const ORG = "org_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    for (const p of [`/v1/organizations/${ORG}/mcp/tools`, `/v1/organizations/${ORG}/mcp/connections`, `/v1/organizations/${ORG}/mcp/connections/mcg_${"1".repeat(32)}`, `/v1/organizations/${ORG}/mcp/keys`, `/v1/organizations/${ORG}/mcp/keys/sp_${"2".repeat(32)}`]) expect(isMcpRoute(p)).toBe(true);
    for (const p of [`/v1/organizations/${ORG}/mcp`, `/v1/organizations/${ORG}/mcp/keys/usr_x`, `/v1/organizations/${ORG}/mcp/connections/../keys`]) expect(isMcpRoute(p)).toBe(false);
    const calls: Array<{ url: string; init: RequestInit; body: string }> = [];
    const mcp = { fetch: async (url: string, init: RequestInit) => (calls.push({ url, init, body: await new Response(init.body).text() }), Response.json({ data: {} })) } as unknown as Fetcher;
    const identity = { fetch: async () => Response.json({ data: { actor: { actorType: "user", actorId: "usr_alice", email: "alice@example.com" } } }) } as unknown as Fetcher;
    const path = `/v1/organizations/${ORG}/mcp/keys/sp_${"2".repeat(32)}`;
    const res = await handleMcpRoute(new Request(`https://api.example.com${path}`, { method: "PUT", headers: { authorization: `Bearer sps_ses_${"b".repeat(40)}`, "content-type": "application/json" }, body: JSON.stringify({ confirmations: false }) }), { MCP_WORKER: mcp, IDENTITY_WORKER: identity, ENVIRONMENT: "test" }, "req", path);
    expect(res.status).toBe(200);
    expect(calls[0]!.url).toBe(`https://mcp.internal${path}`);
    expect(JSON.parse(calls[0]!.body)).toEqual({ confirmations: false });
    expect(new Headers(calls[0]!.init.headers as HeadersInit).get("x-actor-subject-id")).toBe("usr_alice");
    expect((await handleMcpRoute(new Request(`https://api.example.com${path}`, { method: "POST" }), { MCP_WORKER: mcp, ENVIRONMENT: "test" }, "req", path)).status).toBe(405);
  });

  it("routes a person's approval of an agent's call (PW-58): GET and POST only, the person as actor", async () => {
    const ORG = "org_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const path = `/v1/organizations/${ORG}/mcp/approvals/mca_${"3".repeat(32)}`;
    expect(isMcpRoute(path)).toBe(true);
    for (const p of [`/v1/organizations/${ORG}/mcp/approvals`, `/v1/organizations/${ORG}/mcp/approvals/mca_x`, `${path}/extra`]) expect(isMcpRoute(p)).toBe(false);
    const calls: Array<{ url: string; init: RequestInit; body: string }> = [];
    const mcp = { fetch: async (url: string, init: RequestInit) => (calls.push({ url, init, body: await new Response(init.body).text() }), Response.json({ data: {} })) } as unknown as Fetcher;
    const identity = { fetch: async () => Response.json({ data: { actor: { actorType: "user", actorId: "usr_alice", email: "alice@example.com" } } }) } as unknown as Fetcher;
    const env = { MCP_WORKER: mcp, IDENTITY_WORKER: identity, ENVIRONMENT: "test" };
    const auth = { authorization: `Bearer sps_ses_${"c".repeat(40)}`, "content-type": "application/json" };
    expect((await handleMcpRoute(new Request(`https://api.example.com${path}`, { method: "POST", headers: auth, body: JSON.stringify({ approve: true }) }), env, "req", path)).status).toBe(200);
    expect(JSON.parse(calls[0]!.body)).toEqual({ approve: true });
    expect(new Headers(calls[0]!.init.headers as HeadersInit).get("x-actor-subject-id")).toBe("usr_alice");
    expect((await handleMcpRoute(new Request(`https://api.example.com${path}`, { method: "PUT", headers: auth }), env, "req", path)).status).toBe(405);
  });
});
