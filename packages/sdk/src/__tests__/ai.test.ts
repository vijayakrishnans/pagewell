// The AI client (PW8): ask and usage.
import { describe, expect, it, vi } from "vitest";
import { Pagewell } from "../index.js";

describe("AiClient", () => {
  it("asks and reads usage", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), init: init ?? {} });
      return new Response(JSON.stringify({ data: { answer: "A [1]", citations: [] }, meta: { requestId: "r" } }), { headers: { "content-type": "application/json" } });
    }) as unknown as typeof globalThis.fetch;
    const pw = new Pagewell({ baseUrl: "https://api.example.com", auth: { kind: "bearer", token: "t" }, fetch });
    expect((await pw.ai.ask("org_1", { question: "What is the total?", documentIds: ["doc_1"] })).answer).toBe("A [1]");
    await pw.ai.usage("org_1");
    await pw.ai.agentStep("org_1", { documentId: "doc_1", messages: [{ role: "user", content: "Rotate page 2" }] });
    expect(calls.map((c) => [c.init.method, c.url])).toEqual([
      ["POST", "https://api.example.com/v1/organizations/org_1/ask"],
      ["GET", "https://api.example.com/v1/organizations/org_1/ai/usage"],
      ["POST", "https://api.example.com/v1/organizations/org_1/agent"],
    ]);
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ question: "What is the total?", documentIds: ["doc_1"] });
  });
});
