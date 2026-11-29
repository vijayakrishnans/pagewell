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
}

const EMBED_BATCH = 50;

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
      const usage = res.usage as { total_tokens?: number; prompt_tokens?: number; completion_tokens?: number } | undefined;
      const tokens = Number(usage?.total_tokens ?? (usage?.prompt_tokens ?? 0) + (usage?.completion_tokens ?? 0)) || 0;
      return { text, tokens };
    },
  };
}
