import type { AiUsage, AskRequest, AskResponse } from "@saas/contracts/ai";
import type { AgentStepRequest, AgentStepResponse } from "@saas/contracts/agent";

import { PagewellError } from "./errors.js";
import type { RequestOptions, Transport } from "./transport.js";

/**
 * Pagewell's chat with documents (PW8): ask about documents you can read, get an answer with
 * page citations. Maps to `apps/ai-worker` through api-edge.
 */
export class AiClient {
  constructor(private readonly transport: Transport) {}

  ask(orgId: string, body: AskRequest, opts: RequestOptions = {}): Promise<AskResponse> {
    return this.transport.request<AskResponse>({ method: "POST", path: `/v1/organizations/${encodeURIComponent(orgId)}/ask`, body }, opts);
  }
  /**
   * Ask, streamed (PW-96): `onText` gets the answer so far as the model writes it (raw, with its
   * [n] markers); resolves to the same AskResponse as `ask`. An answer with nothing to stream
   * comes back whole. A model that stops midway rejects with a PagewellError (`ai_unavailable`).
   */
  async askStream(orgId: string, body: AskRequest, onText: (soFar: string) => void, opts: RequestOptions = {}): Promise<AskResponse> {
    const res = await this.transport.send(
      { method: "POST", path: `/v1/organizations/${encodeURIComponent(orgId)}/ask`, body: JSON.stringify(body), contentType: "application/json" },
      { ...opts, headers: { ...(opts.headers ?? {}), accept: "text/event-stream" } },
    );
    if (!(res.headers.get("content-type") ?? "").startsWith("text/event-stream")) return ((await res.json()) as { data: AskResponse }).data;
    return readAnswerStream<AskResponse>(res, onText);
  }
  /** One step of edit by chat (PW9): the assistant's next turn, with tool calls for the caller to run. */
  agentStep(orgId: string, body: AgentStepRequest, opts: RequestOptions = {}): Promise<AgentStepResponse> {
    return this.transport.request<AgentStepResponse>({ method: "POST", path: `/v1/organizations/${encodeURIComponent(orgId)}/agent`, body }, opts);
  }
  /** Asks today and the org's daily limit. */
  usage(orgId: string, opts: RequestOptions = {}): Promise<AiUsage> {
    return this.transport.request<AiUsage>({ method: "GET", path: `/v1/organizations/${encodeURIComponent(orgId)}/ai/usage` }, opts);
  }
}

/**
 * Read a streamed answer: `delta` events add text (passed to `onText` as the text so far), `done`
 * carries the whole answer; `error` rejects with its code. Shared by Ask and spaces.
 */
export async function readAnswerStream<T>(res: Response, onText: (soFar: string) => void): Promise<T> {
  if (!res.body) throw new PagewellError({ envelope: { code: "ai_unavailable", message: "The answer stopped", details: {} }, status: 503, requestId: "" });
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  const requestId = res.headers.get("x-request-id") ?? "";
  let buffer = "";
  let text = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (value) buffer += decoder.decode(value, { stream: true });
    let end: number;
    while ((end = buffer.indexOf("\n\n")) >= 0) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      const event = /^event: (.*)$/m.exec(block)?.[1] ?? "message";
      const raw = /^data: (.*)$/m.exec(block)?.[1];
      if (raw === undefined) continue;
      const data = JSON.parse(raw) as Record<string, unknown>;
      if (event === "delta" && typeof data.text === "string") {
        text += data.text;
        onText(text);
      } else if (event === "done") {
        void reader.cancel().catch(() => undefined);
        return data as T;
      } else if (event === "error") {
        throw new PagewellError({ envelope: { code: String(data.code ?? "error"), message: String(data.message ?? "The answer stopped"), details: {}, requestId }, status: 503, requestId });
      }
    }
    if (done) throw new PagewellError({ envelope: { code: "ai_unavailable", message: "The answer stopped", details: {}, requestId }, status: 503, requestId });
  }
}
