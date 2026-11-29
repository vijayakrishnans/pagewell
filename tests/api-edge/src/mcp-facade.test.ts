import { isMcpRoute, handleMcpRoute } from "@api-edge/mcp-facade";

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
