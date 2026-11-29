// The MCP client (PW7): the console's OAuth consent calls.
import { describe, expect, it, vi } from "vitest";
import { Pagewell } from "../index.js";

describe("McpClient", () => {
  it("asks about, approves and denies an authorization request", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), init: init ?? {} });
      return new Response(JSON.stringify({ data: { redirectTo: "http://localhost/cb?code=x" }, meta: { requestId: "r" } }), { headers: { "content-type": "application/json" } });
    }) as unknown as typeof globalThis.fetch;
    const pw = new Pagewell({ baseUrl: "https://api.example.com", auth: { kind: "bearer", token: "t" }, fetch });
    const params = { client_id: "mcc_1", redirect_uri: "http://localhost/cb", state: "a b" };
    await pw.mcp.authorizeRequest(params);
    expect((await pw.mcp.approve(params, "org_1")).redirectTo).toContain("code=");
    await pw.mcp.deny(params);
    expect(calls.map((c) => [c.init.method, c.url])).toEqual([
      ["GET", "https://api.example.com/v1/mcp/oauth/request?client_id=mcc_1&redirect_uri=http%3A%2F%2Flocalhost%2Fcb&state=a+b"],
      ["POST", "https://api.example.com/v1/mcp/oauth/approve"],
      ["POST", "https://api.example.com/v1/mcp/oauth/deny"],
    ]);
    expect(JSON.parse(String(calls[1]!.init.body))).toEqual({ params, orgId: "org_1" });
  });

  it("the org's MCP page calls", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), init: init ?? {} });
      return new Response(JSON.stringify({ data: {}, meta: { requestId: "r" } }), { headers: { "content-type": "application/json" } });
    }) as unknown as typeof globalThis.fetch;
    const pw = new Pagewell({ baseUrl: "https://api.example.com", auth: { kind: "bearer", token: "t" }, fetch });
    await pw.mcp.tools("org_1");
    await pw.mcp.connections("org_1");
    await pw.mcp.disconnect("org_1", "mcg_1");
    await pw.mcp.trustedKeys("org_1");
    await pw.mcp.setKeyConfirmations("org_1", "sp_1", false);
    expect(calls.map((c) => [c.init.method, c.url.replace("https://api.example.com", "")])).toEqual([
      ["GET", "/v1/organizations/org_1/mcp/tools"],
      ["GET", "/v1/organizations/org_1/mcp/connections"],
      ["DELETE", "/v1/organizations/org_1/mcp/connections/mcg_1"],
      ["GET", "/v1/organizations/org_1/mcp/keys"],
      ["PUT", "/v1/organizations/org_1/mcp/keys/sp_1"],
    ]);
    expect(JSON.parse(String(calls[4]!.init.body))).toEqual({ confirmations: false });
  });
});
