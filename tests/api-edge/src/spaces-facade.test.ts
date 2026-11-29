import { isSpacesRoute, handleSpacesRoute } from "@api-edge/spaces-facade";

// Spaces (PW10): owners signed in; a visitor's routes carry no cookie or token, only their id.
describe("api-edge spaces facade", () => {
  const ORG = "org_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
  const SPC = `spc_${"1".repeat(32)}`;
  const TOKEN = "T".repeat(43);
  it("routes the owner's and the visitor's paths, nothing nearby", () => {
    for (const p of [`/v1/organizations/${ORG}/spaces`, `/v1/organizations/${ORG}/spaces/${SPC}`, `/v1/organizations/${ORG}/spaces/${SPC}/summary`, `/v1/organizations/${ORG}/spaces/${SPC}/links`, `/v1/organizations/${ORG}/spaces/${SPC}/links/sln_${"2".repeat(32)}`, `/v1/organizations/${ORG}/spaces/${SPC}/views`, `/v1/spaces/${TOKEN}`, `/v1/spaces/${TOKEN}/ask`, `/v1/spaces/${TOKEN}/documents/doc_${"d".repeat(32)}/content`]) {
      expect(isSpacesRoute(p)).toBe(true);
    }
    for (const p of [`/v1/spaces/short`, `/v1/spaces/${TOKEN}/admin`, `/v1/organizations/${ORG}/spaces/${SPC}/delete`]) expect(isSpacesRoute(p)).toBe(false);
  });

  it("a visitor's request goes down without cookies or tokens; an owner's carries the person", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const ai = { fetch: async (url: string, init: RequestInit) => (calls.push({ url, init }), Response.json({ data: {} })) } as unknown as Fetcher;
    const identity = { fetch: async () => Response.json({ data: { actor: { actorType: "user", actorId: "usr_alice", email: "alice@example.com" } } }) } as unknown as Fetcher;
    const gp = `/v1/spaces/${TOKEN}/ask`;
    await handleSpacesRoute(new Request(`https://api.example.com${gp}`, { method: "POST", headers: { cookie: "s=1", authorization: "Bearer sps_ses_x.y", "x-pagewell-visitor": "visitor_aaaaaaaaaaaa", "x-actor-subject-id": "usr_spoofed" }, body: "{}" }), { AI_WORKER: ai, ENVIRONMENT: "test" }, "req", gp);
    let h = new Headers(calls[0]!.init.headers as HeadersInit);
    expect([h.get("cookie"), h.get("authorization"), h.get("x-actor-subject-id"), h.get("x-pagewell-visitor")]).toEqual([null, null, null, "visitor_aaaaaaaaaaaa"]);
    const op = `/v1/organizations/${ORG}/spaces`;
    await handleSpacesRoute(new Request(`https://api.example.com${op}`, { method: "POST", headers: { authorization: `Bearer sps_ses_${"a".repeat(40)}`, "content-type": "application/json" }, body: "{}" }), { AI_WORKER: ai, IDENTITY_WORKER: identity, ENVIRONMENT: "test" }, "req", op);
    h = new Headers(calls[1]!.init.headers as HeadersInit);
    expect([h.get("x-actor-subject-id"), h.get("x-actor-email"), h.get("authorization")]).toEqual(["usr_alice", "alice@example.com", null]);
    expect((await handleSpacesRoute(new Request(`https://api.example.com${op}`, { method: "POST", body: "{}" }), { AI_WORKER: ai, IDENTITY_WORKER: identity, ENVIRONMENT: "test" }, "req", op)).status).toBe(401);
    expect((await handleSpacesRoute(new Request(`https://api.example.com${gp}`, { method: "PUT", body: "{}" }), { AI_WORKER: ai, ENVIRONMENT: "test" }, "req", gp)).status).toBe(405);
  });
});
