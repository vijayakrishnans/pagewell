// The spaces client (PW10): the owner's calls and a visitor's.
import { describe, expect, it, vi } from "vitest";
import { Pagewell } from "../index.js";

describe("SpacesClient", () => {
  it("owner and visitor calls go where they should, visitors with their id", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), init: init ?? {} });
      return new Response(JSON.stringify({ data: {}, meta: { requestId: "r" } }), { headers: { "content-type": "application/json" } });
    }) as unknown as typeof globalThis.fetch;
    const pw = new Pagewell({ baseUrl: "https://api.example.com", auth: { kind: "bearer", token: "t" }, fetch });
    await pw.spaces.list("org_1");
    await pw.spaces.create("org_1", { name: "Deal room", documentIds: ["doc_1"] });
    await pw.spaces.get("org_1", "spc_1");
    await pw.spaces.update("org_1", "spc_1", { name: "Deal room 2" });
    await pw.spaces.summarize("org_1", "spc_1");
    await pw.spaces.createLink("org_1", "spc_1", 30);
    await pw.spaces.revokeLink("org_1", "spc_1", "sln_1");
    await pw.spaces.views("org_1", "spc_1");
    await pw.spaces.guestSpace("T".repeat(43), "visitor_aaaaaaaaaaaa", "Gina");
    await pw.spaces.guestAsk("T".repeat(43), "What is the price?", "visitor_aaaaaaaaaaaa");
    expect(calls.map((c) => [c.init.method, c.url.replace("https://api.example.com", "")])).toEqual([
      ["GET", "/v1/organizations/org_1/spaces"],
      ["POST", "/v1/organizations/org_1/spaces"],
      ["GET", "/v1/organizations/org_1/spaces/spc_1"],
      ["PATCH", "/v1/organizations/org_1/spaces/spc_1"],
      ["POST", "/v1/organizations/org_1/spaces/spc_1/summary"],
      ["POST", "/v1/organizations/org_1/spaces/spc_1/links"],
      ["DELETE", "/v1/organizations/org_1/spaces/spc_1/links/sln_1"],
      ["GET", "/v1/organizations/org_1/spaces/spc_1/views"],
      ["GET", `/v1/spaces/${"T".repeat(43)}`],
      ["POST", `/v1/spaces/${"T".repeat(43)}/ask`],
    ]);
    const h = new Headers(calls[8]!.init.headers as HeadersInit);
    expect([h.get("x-pagewell-visitor"), h.get("x-pagewell-visitor-name")]).toEqual(["visitor_aaaaaaaaaaaa", "Gina"]);
    expect(JSON.parse(String(calls[5]!.init.body))).toEqual({ expiresInDays: 30 });
  });
});
