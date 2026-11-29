// Wire types for Pagewell's chat with documents (PW8): ai-worker behind api-edge's
// /v1/organizations/{org}/ask. Ask answers only from documents the caller can read, and cites
// the pages it used.

export const AI_LIMITS = {
  questionChars: 2000,
  /** Documents named in one ask. */
  documents: 20,
  /** Recent documents searched when no documents are named ("my drive"). */
  driveDocuments: 30,
  /** Chunks kept per document version (longer documents are indexed up to here). */
  chunksPerVersion: 400,
} as const;

export const AI_ENTITLEMENTS = {
  /** Asks per org per UTC day (quantity; null = unlimited). */
  ASKS_DAILY: "ai.asks_daily",
} as const;

export const AI_FREE_TIER = { asksDaily: 50 } as const;

export interface AskRequest {
  question: string;
  /** The documents to ask about (1 to 20); left out, the caller's 30 most recent documents. */
  documentIds?: string[];
}

export interface Citation {
  /** The source number used in the answer: [1], [2]… */
  n: number;
  documentId: string;
  documentName: string;
  version: number;
  page: number;
  /** A sentence from the page that supports the answer, exactly as the page has it (for highlighting). */
  quote: string;
}

export interface AskResponse {
  /** The answer, with [n] markers that point at `citations`. */
  answer: string;
  citations: Citation[];
  /** Documents asked about whose text is not extracted yet (open them in the editor once). */
  withoutText: Array<{ documentId: string; documentName: string }>;
  usage: { asksToday: number; asksDailyLimit: number | null };
}

export interface AiUsage {
  asksToday: number;
  asksDailyLimit: number | null;
}
