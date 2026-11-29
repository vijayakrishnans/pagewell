import type { AiUsage, AskRequest, AskResponse } from "@saas/contracts/ai";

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
  /** Asks today and the org's daily limit. */
  usage(orgId: string, opts: RequestOptions = {}): Promise<AiUsage> {
    return this.transport.request<AiUsage>({ method: "GET", path: `/v1/organizations/${encodeURIComponent(orgId)}/ai/usage` }, opts);
  }
}
