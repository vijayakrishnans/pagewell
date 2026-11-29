import type { McpAuthorizeDecisionResponse, McpAuthorizeParams, McpAuthorizeRequestResponse } from "@saas/contracts/mcp";

import type { RequestOptions, Transport } from "./transport.js";

/**
 * Pagewell's remote MCP server (PW7): the console's consent step when an MCP client (Claude,
 * Cursor, …) asks to connect as the signed-in person. Maps to `apps/mcp-worker` through api-edge.
 */
export class McpClient {
  constructor(private readonly transport: Transport) {}

  /** What the consent page shows for an authorization request. */
  authorizeRequest(params: McpAuthorizeParams, opts: RequestOptions = {}): Promise<McpAuthorizeRequestResponse> {
    return this.transport.request<McpAuthorizeRequestResponse>({ method: "GET", path: `/v1/mcp/oauth/request?${new URLSearchParams(params).toString()}` }, opts);
  }
  /** Allow the client for one org: where to send the person next (back to the client, with a code). */
  approve(params: McpAuthorizeParams, orgId: string, opts: RequestOptions = {}): Promise<McpAuthorizeDecisionResponse> {
    return this.transport.request<McpAuthorizeDecisionResponse>({ method: "POST", path: "/v1/mcp/oauth/approve", body: { params, orgId } }, opts);
  }
  /** Decline: where to send the person back to (with access_denied). */
  deny(params: McpAuthorizeParams, opts: RequestOptions = {}): Promise<McpAuthorizeDecisionResponse> {
    return this.transport.request<McpAuthorizeDecisionResponse>({ method: "POST", path: "/v1/mcp/oauth/deny", body: { params } }, opts);
  }
}
