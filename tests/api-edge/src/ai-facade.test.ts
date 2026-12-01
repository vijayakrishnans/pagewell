import { isAiRoute, handleAiRoute } from "@api-edge/ai-facade";

// Chat with documents (PW8): only /ask and /ai/usage go to ai-worker, with the person as actor.
describe("api-edge AI facade", () => {
  const ORG = "org_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
  it("routes ask and usage only", () => {
    expect(isAiRoute(`/v1/organizations/${ORG}/ask`)).toBe(true);
    expect(isAiRoute(`/v1/organizations/${ORG}/ai/usage`)).toBe(true);
    expect(isAiRoute(`/v1/organizations/${ORG}/agent`)).toBe(true);
    for (const p of [`/v1/organizations/${ORG}/ask/x`, `/v1/organizations/${ORG}/ai`, `/v1/ask`]) expect(isAiRoute(p)).toBe(false);
  });

  it("forwards the question with the person as actor, refuses wrong methods, big bodies and no session", async () => {
    const calls: Array<{ url: string; init: RequestInit; body: string }> = [];
    const ai = { fetch: async (url: string, init: RequestInit) => (calls.push({ url, init, body: await new Response(init.body).text() }), Response.json({ data: { answer: "x" } })) } as unknown as Fetcher;
    const identity = { fetch: async () => Response.json({ data: { actor: { actorType: "user", actorId: "usr_alice", email: "alice@example.com" } } }) } as unknown as Fetcher;
    const path = `/v1/organizations/${ORG}/ask`;
    const req = (init: RequestInit = {}) => new Request(`https://api.example.com${path}`, { method: "POST", headers: { authorization: `Bearer sps_ses_${"c".repeat(40)}`, "content-type": "application/json", "x-actor-subject-id": "usr_spoofed" }, body: JSON.stringify({ question: "total?" }), ...init });
    const res = await handleAiRoute(req(), { AI_WORKER: ai, IDENTITY_WORKER: identity, ENVIRONMENT: "test" }, "req", path);
    expect(res.status).toBe(200);
    expect(calls[0]!.url).toBe(`https://ai.internal${path}`);
    expect(JSON.parse(calls[0]!.body)).toEqual({ question: "total?" });
    const h = new Headers(calls[0]!.init.headers as HeadersInit);
    expect([h.get("x-actor-subject-id"), h.get("x-actor-email"), h.get("authorization")]).toEqual(["usr_alice", "alice@example.com", null]);
    expect((await handleAiRoute(new Request(`https://api.example.com${path}`), { AI_WORKER: ai, ENVIRONMENT: "test" }, "req", path)).status).toBe(405);
    expect((await handleAiRoute(req({ headers: { "content-length": String(64 * 1024) } }), { AI_WORKER: ai, ENVIRONMENT: "test" }, "req", path)).status).toBe(413);
    expect((await handleAiRoute(new Request(`https://api.example.com${path}`, { method: "POST", body: "{}" }), { AI_WORKER: ai, IDENTITY_WORKER: identity, ENVIRONMENT: "test" }, "req", path)).status).toBe(401);
    expect((await handleAiRoute(req(), { ENVIRONMENT: "test" }, "req", path)).status).toBe(503);
  });

  it("passes a streamed answer through as it comes, with the Accept header (PW-94)", async () => {
    let seenAccept: string | null = null;
    let release!: () => void;
    const later = new Promise<void>((r) => (release = r));
    const ai = {
      fetch: async (_url: string, init: RequestInit) => {
        seenAccept = new Headers(init.headers as HeadersInit).get("accept");
        const enc = new TextEncoder();
        const body = new ReadableStream<Uint8Array>({
          async start(c) {
            c.enqueue(enc.encode('event: delta\ndata: {"text":"Hel"}\n\n'));
            await later;
            c.enqueue(enc.encode('event: done\ndata: {"answer":"Hello"}\n\n'));
            c.close();
          },
        });
        return new Response(body, { headers: { "content-type": "text/event-stream; charset=utf-8" } });
      },
    } as unknown as Fetcher;
    const identity = { fetch: async () => Response.json({ data: { actor: { actorType: "user", actorId: "usr_alice" } } }) } as unknown as Fetcher;
    const path = `/v1/organizations/${ORG}/ask`;
    const req = new Request(`https://api.example.com${path}`, { method: "POST", headers: { authorization: `Bearer sps_ses_${"c".repeat(40)}`, "content-type": "application/json", accept: "text/event-stream" }, body: "{}" });
    const res = await handleAiRoute(req, { AI_WORKER: ai, IDENTITY_WORKER: identity, ENVIRONMENT: "test" }, "req", path);
    expect(seenAccept).toBe("text/event-stream");
    expect(res.headers.get("content-type")).toMatch(/^text\/event-stream/);
    // The first piece arrives before the answer is finished.
    const reader = res.body!.getReader();
    expect(new TextDecoder().decode((await reader.read()).value)).toContain('"Hel"');
    release();
    expect(new TextDecoder().decode((await reader.read()).value)).toContain("done");
  });
});
