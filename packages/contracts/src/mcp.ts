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
}

/** An API key an admin trusted to act without confirmations. */
export interface McpTrustedKey {
  servicePrincipalId: string;
  confirmations: false;
  updatedAt: string;
}
