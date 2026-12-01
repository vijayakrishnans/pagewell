import type { McpApproval, McpAuthorizeDecisionResponse, McpAuthorizeParams, McpAuthorizeRequestResponse, McpConnection, McpToolInfo, McpTrustedKey } from "@saas/contracts/mcp";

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

  // ---- the org's MCP page ----

  private org(orgId: string, rest: string): string {
    return `/v1/organizations/${encodeURIComponent(orgId)}/mcp/${rest}`;
  }
  /** The server's tools. */
  tools(orgId: string, opts: RequestOptions = {}): Promise<{ tools: McpToolInfo[] }> {
    return this.transport.request<{ tools: McpToolInfo[] }>({ method: "GET", path: this.org(orgId, "tools") }, opts);
  }
  /** Apps the signed-in person connected in this org. */
  connections(orgId: string, opts: RequestOptions = {}): Promise<{ connections: McpConnection[] }> {
    return this.transport.request<{ connections: McpConnection[] }>({ method: "GET", path: this.org(orgId, "connections") }, opts);
  }
  /** Everyone's connected apps in this org, with who connected each (PW-103; owners and admins, else 404). */
  allConnections(orgId: string, opts: RequestOptions = {}): Promise<{ connections: McpConnection[] }> {
    return this.transport.request<{ connections: McpConnection[] }>({ method: "GET", path: this.org(orgId, "connections"), query: { all: "1" } }, opts);
  }
  /** Disconnect an app: every token of that connection stops working. */
  disconnect(orgId: string, connectionId: string, opts: RequestOptions = {}): Promise<void> {
    return this.transport.request<void>({ method: "DELETE", path: this.org(orgId, `connections/${encodeURIComponent(connectionId)}`) }, opts);
  }
  /** API keys trusted to act without confirmations (for those who may manage keys). */
  trustedKeys(orgId: string, opts: RequestOptions = {}): Promise<{ trusted: McpTrustedKey[] }> {
    return this.transport.request<{ trusted: McpTrustedKey[] }>({ method: "GET", path: this.org(orgId, "keys") }, opts);
  }
  /** What an agent asks to do, waiting for this person (PW-58). */
  approval(orgId: string, approvalId: string, opts: RequestOptions = {}): Promise<{ approval: McpApproval }> {
    return this.transport.request<{ approval: McpApproval }>({ method: "GET", path: this.org(orgId, `approvals/${encodeURIComponent(approvalId)}`) }, opts);
  }
  /** Approve or decline it. */
  decideApproval(orgId: string, approvalId: string, approve: boolean, opts: RequestOptions = {}): Promise<{ approval: McpApproval }> {
    return this.transport.request<{ approval: McpApproval }>({ method: "POST", path: this.org(orgId, `approvals/${encodeURIComponent(approvalId)}`), body: { approve } }, opts);
  }
  /** Whether an API key's sharing, signing and redaction ask for a confirmation first. */
  setKeyConfirmations(orgId: string, servicePrincipalId: string, confirmations: boolean, opts: RequestOptions = {}): Promise<{ servicePrincipalId: string; confirmations: boolean }> {
    return this.transport.request<{ servicePrincipalId: string; confirmations: boolean }>({ method: "PUT", path: this.org(orgId, `keys/${encodeURIComponent(servicePrincipalId)}`), body: { confirmations } }, opts);
  }
}
