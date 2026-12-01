// PW-96: the SDK's askStream reads a streamed answer; JSON still works; an error event rejects.
import { AiClient } from "../../../packages/sdk/src/ai";
import { Transport } from "../../../packages/sdk/src/transport";
import { PagewellError } from "../../../packages/sdk/src/errors";

const ORG = "org_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const final = { answer: "Due Friday [1].", citations: [], withoutText: [], usage: { asksToday: 1, asksDailyLimit: null } };
const sse = (...events: Array<[string, unknown]>) => events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join("");

function client(respond: (init: RequestInit) => Response) {
  const seen: RequestInit[] = [];
  const fetchImpl = (async (_url: string, init: RequestInit) => (seen.push(init), respond(init))) as unknown as typeof fetch;
  return { ai: new AiClient(new Transport({ baseUrl: "https://api.example.com", fetch: fetchImpl })), seen };
}

describe("ai.askStream", () => {
  it("passes the text so far to onText, asks for a stream, and resolves to the done answer", async () => {
    const { ai, seen } = client(() => new Response(sse(["delta", { text: "Due " }], ["delta", { text: "Friday [1]." }], ["done", final]), { headers: { "content-type": "text/event-stream" } }));
    const texts: string[] = [];
    await expect(ai.askStream(ORG, { question: "When?" }, (t) => texts.push(t))).resolves.toEqual(final);
    expect(texts).toEqual(["Due ", "Due Friday [1]."]);
    expect(new Headers(seen[0]!.headers).get("accept")).toBe("text/event-stream");
    expect(JSON.parse(String(seen[0]!.body))).toEqual({ question: "When?" });
  });

  it("reads a plain JSON answer, and rejects on an error event or an HTTP error", async () => {
    const plain = client(() => Response.json({ data: final, meta: { requestId: "r" } }));
    await expect(plain.ai.askStream(ORG, { question: "When?" }, () => undefined)).resolves.toEqual(final);
    const broken = client(() => new Response(sse(["delta", { text: "Due" }], ["error", { code: "ai_unavailable", message: "stopped" }]), { headers: { "content-type": "text/event-stream" } }));
    await expect(broken.ai.askStream(ORG, { question: "When?" }, () => undefined)).rejects.toMatchObject({ code: "ai_unavailable" });
    const quota = client(() => Response.json({ error: { code: "quota_exceeded", message: "used", details: {} } }, { status: 402 }));
    const err = await quota.ai.askStream(ORG, { question: "When?" }, () => undefined).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PagewellError);
    expect((err as PagewellError).code).toBe("quota_exceeded");
  });
});
