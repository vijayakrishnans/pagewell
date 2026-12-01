// ai-worker over the REAL files-worker (one SQLite engine with every migration, in-memory R2,
// the real policy engine). Workers AI is a deterministic stand-in:
//   embeddings: words hashed into 768 buckets (texts sharing words are close);
//   answers:    the source sharing most words with the question, cited as [n] — or a scripted
//               reply. Every prompt is kept, so tests can check exactly what the model was given.
import { route as filesRoute } from "@files-worker/router";
import { route as aiRoute, housekeeping } from "@ai-worker/router";
import type { Env as AiEnv } from "@ai-worker/env";
import { fixturePdf, world as filesWorld, type World as FilesWorld } from "../../files-worker/src/harness.js";

export { fixturePdf };

export interface FakeAi {
  embedCalls: number;
  embedded: number;
  prompts: string[];
  /** Replace the answer (gets the prompt). */
  reply: ((prompt: string) => string) | null;
  /** For a call with tools: what the model says (gets the messages). */
  toolReply: ((messages: Array<Record<string, unknown>>) => Record<string, unknown>) | null;
  toolInputs: Array<Record<string, unknown>>;
  failing: boolean;
  /** Streamed answers break after this many pieces (null: they finish). */
  streamFailAfter: number | null;
  run(model: string, input: Record<string, unknown>): Promise<unknown>;
}

const words = (t: string) => t.toLowerCase().match(/[\p{L}\p{N}$.,%-]+/gu)?.map((w) => w.replace(/[.,]+$/, "")).filter((w) => w.length > 2) ?? [];

function hashVector(text: string): number[] {
  const v = new Array<number>(768).fill(0);
  for (const w of words(text)) {
    let h = 2166136261;
    for (let i = 0; i < w.length; i++) h = Math.imul(h ^ w.charCodeAt(i), 16777619);
    v[(h >>> 0) % 768]! += 1;
  }
  v[767] = (v[767] ?? 0) + 0.01;
  return v;
}

export function fakeAi(): FakeAi {
  const ai: FakeAi = {
    embedCalls: 0,
    embedded: 0,
    prompts: [],
    reply: null,
    toolReply: null,
    toolInputs: [],
    failing: false,
    streamFailAfter: null,
    async run(model, input) {
      if (ai.failing) throw new Error("capacity");
      if (Array.isArray(input.text)) {
        ai.embedCalls++;
        ai.embedded += input.text.length;
        return { shape: [input.text.length, 768], data: (input.text as string[]).map(hashVector) };
      }
      if (Array.isArray(input.tools)) {
        ai.toolInputs.push(input);
        return { ...(ai.toolReply ? ai.toolReply(input.messages as Array<Record<string, unknown>>) : { response: "Done." }), usage: { total_tokens: 111 } };
      }
      const messages = input.messages as Array<{ role: string; content: string }>;
      const prompt = messages.find((m) => m.role === "user")!.content;
      ai.prompts.push(prompt);
      // Streamed (PW-94): the same answer as server-sent events, a few words per event.
      if (input.stream) {
        const whole = answerFor(prompt);
        const pieces = whole.response.match(/\S+\s*/g) ?? [];
        const encoder = new TextEncoder();
        const failAfter = ai.streamFailAfter;
        let i = 0;
        // One event per pull, so a failure midway comes after the pieces already read.
        return new ReadableStream<Uint8Array>({
          pull(controller) {
            if (failAfter !== null && i === failAfter) return controller.error(new Error("dropped"));
            if (i < pieces.length) return controller.enqueue(encoder.encode(`data: ${JSON.stringify({ response: pieces[i++] })}\n\n`));
            controller.enqueue(encoder.encode(`data: ${JSON.stringify({ response: "", usage: whole.usage })}\n\ndata: [DONE]\n\n`));
            controller.close();
          },
        });
      }
      return answerFor(prompt);
    },
  };
  const answerFor = (prompt: string): { response: string; usage: { total_tokens: number } } => {
      if (ai.reply) return { response: ai.reply(prompt), usage: { total_tokens: 321 } };
      const question = prompt.slice(prompt.lastIndexOf("Question:") + 9);
      const q = new Set(words(question));
      let best = { n: 0, score: -1, text: "" };
      for (const m of prompt.matchAll(/<source n="(\d+)"[^>]*>\n([\s\S]*?)\n<\/source>/g)) {
        const score = words(m[2]!).filter((w) => q.has(w)).length;
        if (score > best.score) best = { n: Number(m[1]), score, text: m[2]! };
      }
      return { response: best.n ? `The documents say: ${best.text.split(/(?<=[.!?])\s/)[0]} [${best.n}]` : "I could not find it in these documents.", usage: { total_tokens: 321 } };
  };
  return ai;
}

export interface AiWorld {
  files: FilesWorld;
  ai: FakeAi;
  env: AiEnv;
  ask(user: string, org: string, body: unknown, email?: string): Promise<Response>;
  /** The same, asking for a streamed answer (Accept: text/event-stream). */
  askStream(user: string, org: string, body: unknown): Promise<Response>;
  usage(user: string, org: string): Promise<Response>;
  agent(user: string, org: string, body: unknown): Promise<Response>;
  /** The owner's spaces API (signed in). */
  owner(method: string, path: string, user: string, body?: unknown, email?: string): Promise<Response>;
  /** A visitor with a link (no account). */
  guest(method: string, path: string, init?: { visitor?: string; name?: string; body?: unknown; accept?: string }): Promise<Response>;
  housekeeping(): ReturnType<typeof housekeeping>;
}

export function aiWorld(limits: Record<string, number | null> = {}): AiWorld {
  const files = filesWorld(limits);
  const ai = fakeAi();
  const env: AiEnv = {
    ENVIRONMENT: "test",
    PLATFORM_DB: files.env.PLATFORM_DB!,
    AI: ai as unknown as Ai,
    FILES_WORKER: { fetch: (i: string | Request, n?: RequestInit) => filesRoute(i instanceof Request ? i : new Request(i, n), files.env, files.now) } as unknown as Fetcher,
    MEMBERSHIP_WORKER: files.env.MEMBERSHIP_WORKER!,
    POLICY_WORKER: files.env.POLICY_WORKER!,
    BILLING_WORKER: files.env.BILLING_WORKER!,
  };
  const headers = (user: string, email?: string): Record<string, string> => ({ "x-actor-subject-id": user, "x-actor-subject-type": "user", ...(email ? { "x-actor-email": email } : {}) });
  return {
    files,
    ai,
    env,
    ask: (user, org, body, email) =>
      aiRoute(new Request(`http://ai/v1/organizations/${org}/ask`, { method: "POST", headers: { "content-type": "application/json", ...headers(user, email) }, body: JSON.stringify(body) }), env, files.now),
    askStream: (user, org, body) =>
      aiRoute(new Request(`http://ai/v1/organizations/${org}/ask`, { method: "POST", headers: { "content-type": "application/json", accept: "text/event-stream", ...headers(user) }, body: JSON.stringify(body) }), env, files.now),
    agent: (user, org, body) =>
      aiRoute(new Request(`http://ai/v1/organizations/${org}/agent`, { method: "POST", headers: { "content-type": "application/json", ...headers(user) }, body: JSON.stringify(body) }), env, files.now),
    owner: (method, path, user, body, email) =>
      aiRoute(new Request(`http://ai${path}`, { method, headers: { "content-type": "application/json", ...headers(user, email ?? `${user.slice(4, 8)}@example.com`) }, body: body === undefined ? null : JSON.stringify(body) }), env, files.now),
    guest: (method, path, init = {}) =>
      aiRoute(
        new Request(`http://ai${path}`, {
          method,
          headers: { "content-type": "application/json", ...(init.visitor ? { "x-pagewell-visitor": init.visitor } : {}), ...(init.name ? { "x-pagewell-visitor-name": init.name } : {}), ...(init.accept ? { accept: init.accept } : {}) },
          body: init.body === undefined ? null : JSON.stringify(init.body),
        }),
        env,
        files.now,
      ),
    usage: (user, org) => aiRoute(new Request(`http://ai/v1/organizations/${org}/ai/usage`, { headers: headers(user) }), env, files.now),
    housekeeping: () => housekeeping(env),
  };
}
