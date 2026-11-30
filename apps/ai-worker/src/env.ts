export interface Env {
  PLATFORM_DB?: D1Database;
  /** Workers AI (embeddings and answers), routed through AI Gateway. */
  AI?: Ai;
  /** The drive, as the person: which documents they may read, and each version's stored text. */
  FILES_WORKER?: Fetcher;
  /** The org's daily ask quota (entitlement ai.asks_daily). */
  BILLING_WORKER?: Fetcher;
  /** Heavy jobs: a stored-text job for documents Ask finds without text (PW-67). */
  JOBS_WORKER?: Fetcher;
  /** Whether a person may see and close every space in the org (owners and admins, PW-82). */
  MEMBERSHIP_WORKER?: Fetcher;
  POLICY_WORKER?: Fetcher;
  AI_CHAT_MODEL?: string;
  AI_EMBED_MODEL?: string;
  /** AI Gateway id ("default" is created on first use). */
  AI_GATEWAY?: string;
  /** "on" lets the answer model reason first (slower); off by default. */
  AI_CHAT_THINKING?: string;
  ENVIRONMENT: string;
}

export const DEFAULT_CHAT_MODEL = "@cf/google/gemma-4-26b-a4b-it";
export const DEFAULT_EMBED_MODEL = "@cf/baai/bge-base-en-v1.5";
