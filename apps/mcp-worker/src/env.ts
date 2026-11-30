export interface Env {
  PLATFORM_DB?: D1Database;
  /** Resolves a bearer (a Cirrus API key) to its principal and org. */
  IDENTITY_WORKER?: Fetcher;
  /** The tools reach the platform as the session's principal, so the drive's own checks apply. */
  FILES_WORKER?: Fetcher;
  REVIEW_WORKER?: Fetcher;
  SIGN_WORKER?: Fetcher;
  JOBS_WORKER?: Fetcher;
  /** Ask with citations (doc_ask, PW-77): ai-worker, as the principal. */
  AI_WORKER?: Fetcher;
  /** Who may trust an API key (skip confirmations): the API-key rules, asked of policy-worker. */
  MEMBERSHIP_WORKER?: Fetcher;
  POLICY_WORKER?: Fetcher;
  /** The public origin MCP is served on (api-edge's), for the resource metadata URL. */
  PUBLIC_URL?: string;
  /** The console's origin: OAuth's consent page is <CONSOLE_URL>/mcp/authorize. */
  CONSOLE_URL?: string;
  ENVIRONMENT: string;
}
