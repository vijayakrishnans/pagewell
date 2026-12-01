// Wire types for Pagewell's Spaces-lite (PW10): a shared collection of documents with an
// assistant prompt and a summary, shared by link with people who have no account.

import type { Citation } from "./ai.js";

export const SPACE_LIMITS = {
  name: 120,
  prompt: 2000,
  documents: 20,
  /** Longest a link can live, in days. */
  linkDays: 365,
  /** A new link's life when none is given (PW-60); an explicit null means no expiry. */
  defaultLinkDays: 30,
  /** Visitor questions one space answers a day, so a link holder cannot spend the org's (PW-60). */
  asksDaily: 25,
} as const;

export interface SpaceInput {
  name: string;
  /** How the assistant should answer in this space (tone, focus), in the owner's words. */
  assistantPrompt?: string | null;
  documentIds: string[];
}

export interface PublicSpaceDocument {
  id: string;
  name: string;
  pageCount: number | null;
}

export interface PublicSpace {
  id: string;
  name: string;
  assistantPrompt: string | null;
  summary: string | null;
  documents: PublicSpaceDocument[];
  createdAt: string;
  updatedAt: string;
  /** Who made it: only in an admin's list of every space in the org (PW-82). */
  createdBy?: string | null;
}

export interface PublicSpaceLink {
  id: string;
  createdAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
}

export interface PublicSpaceView {
  id: string;
  visitorId: string;
  visitorName: string | null;
  kind: "opened" | "viewed_document" | "asked";
  documentId: string | null;
  /** For an ask: the pages its answer cited (never the question). */
  cited?: Array<{ documentId: string; page: number }>;
  at: string;
}

/** Seconds a visitor spent on one page of one document of a space (PW-97). */
export interface PublicSpaceViewTime {
  visitorId: string;
  visitorName: string | null;
  documentId: string;
  /** 0: the document as a whole (the viewer does not report its page yet). */
  page: number;
  seconds: number;
  lastAt: string;
}

/** What a visitor with the link sees. */
export interface GuestSpace {
  name: string;
  summary: string | null;
  from: string | null;
  documents: PublicSpaceDocument[];
}

export interface GuestAskResponse {
  answer: string;
  citations: Citation[];
}

export const VISITOR_HEADER = "x-pagewell-visitor";
export const VISITOR_NAME_HEADER = "x-pagewell-visitor-name";
