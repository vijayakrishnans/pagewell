import { DEFAULT_CHAT_MODEL, DEFAULT_EMBED_MODEL, type Env } from "./env.js";

// Workers AI through AI Gateway. Payload logging is off (collectLog: false): prompts carry
// document text, which never goes into a log. Our own metering counts the use.

export class ModelError extends Error {}

/** Bumped when chunking changes, so versions are indexed again (the index is keyed by model and this). */
export const CHUNKER_VERSION = 2;

export interface Models {
  embedModel: string;
  /** The index key: the embedding model and the chunker version. */
  indexKey: string;
  chatModel: string;
  embed(texts: string[]): Promise<number[][]>;
  chat(messages: Array<{ role: "system" | "user"; content: string }>, maxTokens: number): Promise<{ text: string; tokens: number }>;
  /**
   * The same answer as `chat`, streamed (PW-94): `onDelta` gets each piece of text as the model
   * writes it; resolves to the whole text and the tokens used.
   */
  chatStream(messages: Array<{ role: "system" | "user"; content: string }>, maxTokens: number, onDelta: (text: string) => void | Promise<void>): Promise<{ text: string; tokens: number }>;
  /** One turn with tools: text, and the tool calls the model asks for (arguments parsed). */
  chatWithTools(messages: unknown[], tools: unknown[], maxTokens: number): Promise<{ text: string; calls: Array<{ id: string | null; name: string; arguments: unknown }>; tokens: number }>;
}

const EMBED_BATCH = 50;

function tokensOf(res: Record<string, unknown>): number {
  const usage = res.usage as { total_tokens?: number; prompt_tokens?: number; completion_tokens?: number } | undefined;
  return Number(usage?.total_tokens ?? (usage?.prompt_tokens ?? 0) + (usage?.completion_tokens ?? 0)) || 0;
}

export function modelsFor(env: Env): Models {
  const embedModel = env.AI_EMBED_MODEL || DEFAULT_EMBED_MODEL;
  const chatModel = env.AI_CHAT_MODEL || DEFAULT_CHAT_MODEL;
  const gateway = { id: env.AI_GATEWAY || "default", collectLog: false, skipCache: true };
  const ai = env.AI as unknown as { run(model: string, input: unknown, opts?: unknown): Promise<unknown> } | undefined;
  return {
    embedModel,
    indexKey: `${embedModel}#c${CHUNKER_VERSION}`,
    chatModel,
    async embed(texts) {
      if (!ai) throw new ModelError("AI is not bound");
      const out: number[][] = [];
      for (let i = 0; i < texts.length; i += EMBED_BATCH) {
        let res: { data?: number[][] };
        try {
          res = (await ai.run(embedModel, { text: texts.slice(i, i + EMBED_BATCH) }, { gateway })) as { data?: number[][] };
        } catch {
          throw new ModelError("The embedding model is unavailable");
        }
        if (!Array.isArray(res?.data) || res.data.length !== Math.min(EMBED_BATCH, texts.length - i)) throw new ModelError("The embedding model answered unexpectedly");
        out.push(...res.data);
      }
      return out;
    },
    async chat(messages, maxTokens) {
      if (!ai) throw new ModelError("AI is not bound");
      let res: Record<string, unknown>;
      try {
        // Reasoning off by default: a short answer from given sources needs none, and it is several times faster.
        const thinking = env.AI_CHAT_THINKING === "on";
        res = (await ai.run(chatModel, { messages, max_tokens: maxTokens, temperature: 0.1, chat_template_kwargs: { enable_thinking: thinking } }, { gateway })) as Record<string, unknown>;
      } catch {
        throw new ModelError("The answer model is unavailable");
      }
      // Two answer shapes: Workers AI's { response, usage } and the chat-completions { choices }.
      const choices = res.choices as Array<{ message?: { content?: unknown } }> | undefined;
      const text = typeof res.response === "string" ? res.response : typeof choices?.[0]?.message?.content === "string" ? (choices[0]!.message!.content as string) : null;
      if (text === null) throw new ModelError("The answer model answered unexpectedly");
      return { text, tokens: tokensOf(res) };
    },
    async chatStream(messages, maxTokens, onDelta) {
      if (!ai) throw new ModelError("AI is not bound");
      let body: unknown;
      try {
        const thinking = env.AI_CHAT_THINKING === "on";
        body = await ai.run(chatModel, { messages, max_tokens: maxTokens, temperature: 0.1, stream: true, chat_template_kwargs: { enable_thinking: thinking } }, { gateway });
      } catch {
        throw new ModelError("The answer model is unavailable");
      }
      if (!(body instanceof ReadableStream)) throw new ModelError("The answer model answered unexpectedly");
      let text = "";
      let tokens = 0;
      try {
        for await (const event of serverSentData(body as ReadableStream<Uint8Array>)) {
          if (event === "[DONE]") break;
          let data: Record<string, unknown>;
          try {
            data = JSON.parse(event) as Record<string, unknown>;
          } catch {
            continue;
          }
          // Workers AI's { response } pieces, or chat-completions' { choices: [{ delta: { content } }] }.
          const choice = (data.choices as Array<{ delta?: { content?: unknown } }> | undefined)?.[0];
          const piece = typeof data.response === "string" ? data.response : typeof choice?.delta?.content === "string" ? choice.delta.content : "";
          if (data.usage) tokens = tokensOf(data) || tokens;
          if (piece) {
            text += piece;
            await onDelta(piece);
          }
        }
      } catch {
        throw new ModelError("The answer model stopped answering");
      }
      return { text, tokens };
    },
    async chatWithTools(messages, tools, maxTokens) {
      if (!ai) throw new ModelError("AI is not bound");
      let res: Record<string, unknown>;
      try {
        const thinking = env.AI_CHAT_THINKING === "on";
        res = (await ai.run(chatModel, { messages, tools, max_tokens: maxTokens, temperature: 0.1, chat_template_kwargs: { enable_thinking: thinking } }, { gateway })) as Record<string, unknown>;
      } catch {
        throw new ModelError("The assistant model is unavailable");
      }
      // Workers AI's { response, tool_calls: [{name, arguments}] } or chat-completions' { choices: [{ message: { content, tool_calls } }] }.
      const choice = (res.choices as Array<{ message?: { content?: unknown; tool_calls?: unknown } }> | undefined)?.[0]?.message;
      const text = typeof res.response === "string" ? res.response : typeof choice?.content === "string" ? choice.content : "";
      const raw = (Array.isArray(res.tool_calls) ? res.tool_calls : Array.isArray(choice?.tool_calls) ? choice.tool_calls : []) as Array<Record<string, unknown>>;
      const calls = raw.map((c) => {
        const fn = (c.function ?? c) as { name?: unknown; arguments?: unknown };
        let args: unknown = fn.arguments ?? {};
        if (typeof args === "string") {
          try {
            args = JSON.parse(args);
          } catch {
            args = null;
          }
        }
        return { id: typeof c.id === "string" ? c.id : null, name: typeof fn.name === "string" ? fn.name : "", arguments: args };
      });
      return { text, calls, tokens: tokensOf(res) };
    },
  };
}

/** The `data:` payloads of a server-sent-events byte stream, in order. */
export async function* serverSentData(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (value) buffer += decoder.decode(value, { stream: true });
    let end: number;
    while ((end = buffer.search(/\r?\n\r?\n/)) >= 0) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end).replace(/^\r?\n\r?\n/, "");
      const data = block
        .split(/\r?\n/)
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).replace(/^ /, ""))
        .join("\n");
      if (data) yield data;
    }
    if (done) {
      const data = buffer
        .split(/\r?\n/)
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).replace(/^ /, ""))
        .join("\n");
      if (data) yield data;
      return;
    }
  }
}
