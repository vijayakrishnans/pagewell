// Wire types for Pagewell's remote MCP server (PW7): the console's side of OAuth for MCP clients.

/** The authorization request's parameters, carried from /oauth/authorize to the consent page. */
export type McpAuthorizeParams = Record<string, string>;

/** The parameters the consent page passes on (anything else in the address is ignored). */
export const MCP_AUTHORIZE_KEYS = ["response_type", "client_id", "redirect_uri", "code_challenge", "code_challenge_method", "state", "scope", "resource"] as const;

export interface McpAuthorizeRequestInfo {
  client: { id: string; name: string };
  redirectUri: string;
  /** Where the person will be sent back to: the redirect's host (or app scheme). */
  redirectHost: string;
  scope: string;
}

/** Either the details to show, or (for a request the client got wrong) where to send the person back with the error. */
export type McpAuthorizeRequestResponse = McpAuthorizeRequestInfo | { redirectTo: string };

export interface McpAuthorizeDecisionResponse {
  redirectTo: string;
}

/** A tool on Pagewell's MCP server, as the settings page lists it. */
export interface McpToolInfo {
  name: string;
  title: string;
  description: string;
  readOnly: boolean;
  needsConfirmation: boolean;
  /** Only for a person connected with OAuth (not an API key). */
  personOnly: boolean;
}

/** An app the person connected with OAuth, in one org. */
export interface McpConnection {
  id: string;
  client: { id: string; name: string };
  connectedAt: string;
  lastUsedAt: string;
  /** Who connected it: present when an admin lists everyone's (PW-103). */
  person?: { userId: string; email: string | null };
}

/**
 * What an agent asks to do, waiting for a person (PW-58): shown on the console's
 * /mcp/approve/{id} page. An OAuth call is decided by the person who connected the app; an API
 * key's by an admin. The token the agent holds works only once this is approved.
 */
export interface McpApproval {
  id: string;
  tool: string;
  title: string;
  args: Record<string, unknown>;
  via: "oauth" | "api_key";
  requestedBy: { userId: string } | { servicePrincipalId: string };
  createdAt: string;
  expiresAt: string;
  status: "pending" | "approved" | "declined" | "used" | "expired";
}

/** An API key an admin trusted to act without confirmations. */
export interface McpTrustedKey {
  servicePrincipalId: string;
  confirmations: false;
  updatedAt: string;
}
