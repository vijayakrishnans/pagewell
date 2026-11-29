import type { AiUsage, AskRequest, AskResponse } from "@saas/contracts/ai";
import type { AgentStepRequest, AgentStepResponse } from "@saas/contracts/agent";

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
  /** One step of edit by chat (PW9): the assistant's next turn, with tool calls for the caller to run. */
  agentStep(orgId: string, body: AgentStepRequest, opts: RequestOptions = {}): Promise<AgentStepResponse> {
    return this.transport.request<AgentStepResponse>({ method: "POST", path: `/v1/organizations/${encodeURIComponent(orgId)}/agent`, body }, opts);
  }
  /** Asks today and the org's daily limit. */
  usage(orgId: string, opts: RequestOptions = {}): Promise<AiUsage> {
    return this.transport.request<AiUsage>({ method: "GET", path: `/v1/organizations/${encodeURIComponent(orgId)}/ai/usage` }, opts);
  }
}
