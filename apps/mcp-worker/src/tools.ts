import { ENGINE_TOOLS, type EngineTool } from "@saas/contracts/engine-tools";
import { NAMED_OPERATIONS } from "@saas/contracts/jobs";
import type { Principal } from "./auth.js";
import { PlatformError, type Platform } from "./platform.js";

// The compact tool surface (PW7): about a dozen tools that cover finding, reading, sharing,
// commenting, signing and running PDF operations on stored documents. Each one is a thin
// call to the worker that owns the data, as the session's principal; MCP adds no access.
//
// Tools that change who can see a document or send it out (doc_share, sign_request, and
// pdf_run's redact, which removes content for good) need a confirmation: the first call
// answers confirmation_required with a token, and the same call repeated with
// `confirmation` set to it goes ahead (single use, five minutes, this principal only).

export interface ToolContext {
  principal: Principal;
  platform: Platform;
}

export class ToolInputError extends Error {}

type Args = Record<string, unknown>;

export interface Tool {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: { readOnlyHint: boolean; destructiveHint: boolean; idempotentHint: boolean; openWorldHint: boolean };
  /** Whether this call needs a confirmation first. */
  needsConfirmation?: (args: Args) => boolean;
  /** Only for a person signed in with OAuth (an API key has no email to send from). */
  personOnly?: boolean;
  run(ctx: ToolContext, args: Args): Promise<Record<string, unknown>>;
}

// ── argument checks ──────────────────────────────────────────────────────────

const ID = (kind: string) => new RegExp(`^${kind}_[0-9a-f]{32}$`);
const EMAIL = /^[^\s@]{1,200}@[^\s@]{1,200}\.[^\s@]{1,63}$/;

function str(args: Args, key: string, max: number, opts: { optional?: boolean; min?: number } = {}): string | undefined {
  const v = args[key];
  if (v === undefined || v === null) {
    if (opts.optional) return undefined;
    throw new ToolInputError(`${key} is required`);
  }
  if (typeof v !== "string") throw new ToolInputError(`${key} must be a string`);
  const s = v.trim();
  if (s.length < (opts.min ?? 1) || s.length > max) throw new ToolInputError(`${key} must be ${opts.min ?? 1} to ${max} characters`);
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(s)) throw new ToolInputError(`${key} has control characters`);
  return s;
}

function id(args: Args, key: string, kind: string, optional = false): string | undefined {
  const v = args[key];
  if (v === undefined || v === null) {
    if (optional) return undefined;
    throw new ToolInputError(`${key} is required`);
  }
  if (typeof v !== "string" || !ID(kind).test(v)) throw new ToolInputError(`${key} must be an id like ${kind}_<32 hex>`);
  return v;
}

function int(args: Args, key: string, min: number, max: number, fallback?: number): number {
  const v = args[key];
  if (v === undefined || v === null) {
    if (fallback !== undefined) return fallback;
    throw new ToolInputError(`${key} is required`);
  }
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) throw new ToolInputError(`${key} must be a whole number from ${min} to ${max}`);
  return v;
}

function oneOf<T extends string>(args: Args, key: string, values: readonly T[], fallback?: T): T {
  const v = args[key];
  if (v === undefined || v === null) {
    if (fallback !== undefined) return fallback;
    throw new ToolInputError(`${key} is required`);
  }
  if (typeof v !== "string" || !values.includes(v as T)) throw new ToolInputError(`${key} must be one of: ${values.join(", ")}`);
  return v as T;
}

// ── what the tools return ────────────────────────────────────────────────────

interface Doc {
  id: string;
  name: string;
  folderId: string | null;
  currentVersion: number;
  pageCount: number | null;
  size: number;
  updatedAt: string;
}

const doc = (d: Doc) => ({ id: d.id, name: d.name, folderId: d.folderId, currentVersion: d.currentVersion, pageCount: d.pageCount, size: d.size, updatedAt: d.updatedAt });

const TEXT_MAX = 20_000;

/** A version's extracted text ({pages: [{page, text}]}), joined and capped. */
function joinText(raw: unknown): { text: string; truncated: boolean } | null {
  const pages = (raw as { pages?: Array<{ page?: unknown; text?: unknown }> })?.pages;
  if (!Array.isArray(pages)) return null;
  const all = pages
    .filter((p) => typeof p?.text === "string")
    .map((p) => `[page ${String(p.page)}]\n${p.text as string}`)
    .join("\n\n");
  return { text: all.slice(0, TEXT_MAX), truncated: all.length > TEXT_MAX };
}

// Where each signer signs (as in the console's request dialog): the last page, alternating
// bottom-left and bottom-right, with the date under the signature. Points, top-left origin.
const SIG_W = 200;
const SIG_H = 40;
function signSpot(i: number): { sig: [number, number, number, number]; date: [number, number, number, number] } {
  const x = i % 2 === 0 ? 72 : 612 - 72 - SIG_W;
  const y = 792 - 72 - SIG_H * 2 - Math.floor(i / 2) * (SIG_H * 2 + 12);
  return { sig: [x, y, SIG_W, SIG_H], date: [x, y + SIG_H + 6, 120, 20] };
}

const object = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object", properties, required, additionalProperties: false });
const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const confirmationProp = { confirmation: { type: "string", description: "The token from a confirmation_required answer, to go ahead with exactly the same call." } };

export const TOOLS: Tool[] = [
  {
    name: "drive_search",
    title: "Search documents",
    description: "Find documents in the organization's drive whose name contains the query (case-insensitive), most recently changed first.",
    inputSchema: object({ query: { type: "string", minLength: 1, maxLength: 200 }, limit: { type: "integer", minimum: 1, maximum: 25, default: 10 } }, ["query"]),
    annotations: RO,
    async run({ platform }, args) {
      const q = str(args, "query", 200)!;
      const limit = int(args, "limit", 1, 25, 10);
      const data = await platform.json<{ documents: Doc[] }>("files", "GET", `/documents?q=${encodeURIComponent(q)}&limit=${limit}`);
      return { documents: data.documents.map(doc) };
    },
  },
  {
    name: "drive_list",
    title: "List a folder",
    description: "List the folders and documents in a folder of the drive, or at the top level when folderId is left out.",
    inputSchema: object({ folderId: { type: "string", pattern: "^fld_[0-9a-f]{32}$" } }),
    annotations: RO,
    async run({ platform }, args) {
      const folder = id(args, "folderId", "fld", true);
      const data = await platform.json<{ folders: Array<{ id: string; name: string }>; documents: Doc[] }>("files", "GET", folder ? `/folders/${folder}` : "/folders");
      return { folders: (data.folders ?? []).map((f) => ({ id: f.id, name: f.name })), documents: (data.documents ?? []).map(doc) };
    },
  },
  {
    name: "doc_get",
    title: "Get a document",
    description: "A document's details; with includeText, the text of its current version by page (up to 20,000 characters) when the text has been extracted.",
    inputSchema: object({ documentId: { type: "string", pattern: "^doc_[0-9a-f]{32}$" }, includeText: { type: "boolean", default: false } }, ["documentId"]),
    annotations: RO,
    async run({ platform }, args) {
      const docId = id(args, "documentId", "doc")!;
      const d = (await platform.json<{ document: Doc }>("files", "GET", `/documents/${docId}`)).document;
      const out: Record<string, unknown> = { document: doc(d) };
      if (args.includeText === true) {
        try {
          out.text = joinText(await platform.json("files", "GET", `/documents/${docId}/versions/${d.currentVersion}/text`)) ?? null;
        } catch (e) {
          if (!(e instanceof PlatformError && e.status === 404)) throw e;
          out.text = null;
          out.textNote = "No text has been extracted for this version yet (it is extracted when the document is opened in the editor, or by a text job).";
        }
      }
      return out;
    },
  },
  {
    name: "doc_ask",
    title: "Ask documents",
    description:
      "Ask a question of up to 20 documents (or, with no documentIds, the recent ones the caller may read) and get an answer drawn only from them, with a citation (document and page) for each claim. Counts against the organization's daily questions. Documents without extracted text are listed in withoutText.",
    inputSchema: object(
      {
        question: { type: "string", minLength: 1, maxLength: 1000 },
        documentIds: { type: "array", items: { type: "string", pattern: "^doc_[0-9a-f]{32}$" }, minItems: 1, maxItems: 20 },
      },
      ["question"],
    ),
    annotations: RO,
    async run({ platform }, args) {
      const question = str(args, "question", 1000)!;
      const raw = args.documentIds;
      let documentIds: string[] | null = null;
      if (raw !== undefined) {
        if (!Array.isArray(raw) || raw.length < 1 || raw.length > 20 || !raw.every((d) => typeof d === "string" && /^doc_[0-9a-f]{32}$/.test(d))) {
          throw new ToolInputError("documentIds must be 1 to 20 document ids like doc_<32 hex>");
        }
        documentIds = [...new Set(raw as string[])];
      }
      const data = await platform.json<{ answer: string; citations: unknown[]; withoutText?: unknown[] }>("ai", "POST", "/ask", { question, documentIds });
      return { answer: data.answer, citations: data.citations, withoutText: data.withoutText ?? [] };
    },
  },
  {
    name: "doc_versions",
    title: "List versions",
    description: "A document's versions, newest first: who made each, when, and whether it was a restore.",
    inputSchema: object({ documentId: { type: "string", pattern: "^doc_[0-9a-f]{32}$" } }, ["documentId"]),
    annotations: RO,
    async run({ platform }, args) {
      const docId = id(args, "documentId", "doc")!;
      const data = await platform.json<{ versions: Array<Record<string, unknown>> }>("files", "GET", `/documents/${docId}/versions`);
      return { versions: data.versions.map((v) => ({ version: v.version, size: v.size, pageCount: v.pageCount, actorKind: v.actorKind, restoredFrom: v.restoredFrom, createdAt: v.createdAt })) };
    },
  },
  {
    name: "doc_share",
    title: "Share a document",
    description: "Share a document with someone by email as viewer, commenter or editor. They get an email. Needs a confirmation.",
    inputSchema: object(
      { documentId: { type: "string", pattern: "^doc_[0-9a-f]{32}$" }, email: { type: "string", format: "email" }, role: { type: "string", enum: ["viewer", "commenter", "editor"] }, ...confirmationProp },
      ["documentId", "email", "role"],
    ),
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    needsConfirmation: () => true,
    async run({ platform }, args) {
      const docId = id(args, "documentId", "doc")!;
      const email = str(args, "email", 320)!.toLowerCase();
      if (!EMAIL.test(email)) throw new ToolInputError("email must be an email address");
      const role = oneOf(args, "role", ["viewer", "commenter", "editor"] as const);
      const data = await platform.json<{ grant: Record<string, unknown> }>("files", "POST", `/documents/${docId}/grants`, { email, role });
      return { shared: true, grant: { id: data.grant?.id, role: data.grant?.role, email } };
    },
  },
  {
    name: "comment_list",
    title: "List comments",
    description: "The comment threads on a document, with the page each is on and whether it is resolved.",
    inputSchema: object({ documentId: { type: "string", pattern: "^doc_[0-9a-f]{32}$" } }, ["documentId"]),
    annotations: RO,
    async run({ platform }, args) {
      const docId = id(args, "documentId", "doc")!;
      const data = await platform.json<{ threads: Array<{ id: string; anchor: { page: number }; status: string; comments: Array<{ id: string; authorName: string | null; body: string; createdAt: string }> }> }>(
        "review",
        "GET",
        `/documents/${docId}/threads`,
      );
      return {
        threads: data.threads.map((t) => ({ id: t.id, page: t.anchor.page, status: t.status, comments: t.comments.map((c) => ({ id: c.id, author: c.authorName, body: c.body, createdAt: c.createdAt })) })),
      };
    },
  },
  {
    name: "comment_add",
    title: "Add a comment",
    description: "Start a comment thread on a page of a document, or reply to a thread with threadId.",
    inputSchema: object(
      { documentId: { type: "string", pattern: "^doc_[0-9a-f]{32}$" }, page: { type: "integer", minimum: 1 }, text: { type: "string", minLength: 1, maxLength: 4000 }, threadId: { type: "string", pattern: "^thr_[0-9a-f]{32}$" } },
      ["documentId", "text"],
    ),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    async run({ platform }, args) {
      const docId = id(args, "documentId", "doc")!;
      const text = str(args, "text", 4000)!;
      const thread = id(args, "threadId", "thr", true);
      if (thread) {
        const data = await platform.json<{ thread: { id: string } }>("review", "POST", `/threads/${thread}/comments`, { body: text });
        return { threadId: data.thread?.id ?? thread, replied: true };
      }
      const page = int(args, "page", 1, 100_000);
      // A pin in the page's top-left corner: an agent has no place on the page to point at.
      const data = await platform.json<{ thread: { id: string } }>("review", "POST", `/documents/${docId}/threads`, { anchor: { page, rect: [24, 24, 24, 24] }, body: text });
      return { threadId: data.thread.id, page };
    },
  },
  {
    name: "sign_request",
    title: "Request signatures",
    description:
      "Send a document for signature (a simple electronic signature with an audit trail). Each signer gets an email link and confirms their address with a code; each signs on the last page. Only for a person signed in over OAuth. Needs a confirmation.",
    inputSchema: object(
      {
        documentId: { type: "string", pattern: "^doc_[0-9a-f]{32}$" },
        title: { type: "string", maxLength: 200 },
        message: { type: "string", maxLength: 2000 },
        signers: { type: "array", minItems: 1, maxItems: 10, items: object({ name: { type: "string", maxLength: 200 }, email: { type: "string", format: "email" } }, ["name", "email"]) },
        orderMode: { type: "string", enum: ["parallel", "sequential"], default: "parallel" },
        ...confirmationProp,
      },
      ["documentId", "signers"],
    ),
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
    needsConfirmation: () => true,
    personOnly: true,
    async run({ platform }, args) {
      const docId = id(args, "documentId", "doc")!;
      const raw = args.signers;
      if (!Array.isArray(raw) || raw.length < 1 || raw.length > 10) throw new ToolInputError("signers must list 1 to 10 people");
      const signers = raw.map((s, i) => {
        const o = (s ?? {}) as Args;
        const email = str(o, "email", 320)!.toLowerCase();
        if (!EMAIL.test(email)) throw new ToolInputError(`signers[${i}].email must be an email address`);
        return { key: `s${i + 1}`, name: str(o, "name", 200)!, email, order: i + 1 };
      });
      const orderMode = oneOf(args, "orderMode", ["parallel", "sequential"] as const, "parallel");
      const d = (await platform.json<{ document: Doc }>("files", "GET", `/documents/${docId}`)).document;
      const page = d.pageCount ?? 1;
      const fields = signers.flatMap((s, i) => {
        const spot = signSpot(i);
        return [
          { signer: s.key, documentId: docId, page, rect: spot.sig, kind: "signature" },
          { signer: s.key, documentId: docId, page, rect: spot.date, kind: "date" },
        ];
      });
      const title = str(args, "title", 200, { optional: true }) ?? d.name.replace(/\.pdf$/i, "");
      const message = str(args, "message", 2000, { optional: true }) ?? null;
      const created = await platform.json<{ envelope: { id: string } }>("sign", "POST", "/envelopes", { title, message, orderMode, reminderDays: 3, documents: [{ documentId: docId }], signers, fields });
      const sent = await platform.json<{ envelope: { id: string; status: string } }>("sign", "POST", `/envelopes/${created.envelope.id}/send`, {});
      return { envelopeId: sent.envelope.id, status: sent.envelope.status, signers: signers.map((s) => ({ name: s.name, email: s.email })) };
    },
  },
  {
    name: "pdf_run",
    title: "Run a PDF operation",
    description:
      "Run a PDF operation on stored documents as a job: ocr, compress, merge, split, extract, rotate, move, fill, flatten, redact, sanitize, render, text, print. Options by operation: pages (e.g. [2,3] for extract, render, rotate, move or redact), degrees (rotate: 90, 180, 270), to (move: the position the first page lands at), values (fill: field name → text, or true/false for a checkbox), terms (redact: words or phrases to remove everywhere; without terms, redact applies the marks already on the pages), every or before (split), preset (compress: standard or mobile), dpi (render). Merge (2 to 50 documents), split and extract make new documents; the rest take one document and make a new version (the old one is kept). Returns a job; poll job_status. redact needs a confirmation.",
    inputSchema: object(
      {
        operation: { type: "string", enum: [...NAMED_OPERATIONS] },
        documentIds: { type: "array", minItems: 1, maxItems: 50, items: { type: "string", pattern: "^doc_[0-9a-f]{32}$" } },
        options: { type: "object" },
        output: { type: "string", enum: ["version", "document"] },
        ...confirmationProp,
      },
      ["operation", "documentIds"],
    ),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    needsConfirmation: (args) => args.operation === "redact",
    async run({ platform }, args) {
      const operation = oneOf(args, "operation", NAMED_OPERATIONS);
      const ids = args.documentIds;
      if (!Array.isArray(ids) || ids.length < 1 || ids.length > 50 || !ids.every((d) => typeof d === "string" && ID("doc").test(d))) throw new ToolInputError("documentIds must list 1 to 50 document ids");
      const options = args.options ?? {};
      if (typeof options !== "object" || Array.isArray(options) || JSON.stringify(options).length > 8192) throw new ToolInputError("options must be an object (at most 8 KiB)");
      const output = args.output === undefined ? undefined : oneOf(args, "output", ["version", "document"] as const);
      const data = await platform.json<{ job: Record<string, unknown> }>("jobs", "POST", "/jobs", { operation, documentIds: ids, options, ...(output ? { output } : {}) });
      return { job: data.job };
    },
  },
  {
    name: "tool_search",
    title: "Find a PDF tool",
    description:
      "Search the PDF engine's tools that can run on a stored document (pages, text, fonts, forms, comments, bookmarks, links, layers, measurement, accessibility, PDF/A and more). With a query, the best matches with their full input schema; without one, every tool's name. Run one with tool_call. For the common jobs (OCR, compress, merge, split, redact…) pdf_run is simpler.",
    inputSchema: object({ query: { type: "string", maxLength: 200 }, limit: { type: "integer", minimum: 1, maximum: 20 } }, []),
    annotations: RO,
    async run(_ctx, args) {
      const query = str(args, "query", 200, { optional: true });
      if (!query) return { count: ENGINE_TOOLS.length, tools: ENGINE_TOOLS.map((t) => ({ name: t.name, readOnly: t.readOnly })) };
      const limit = int(args, "limit", 1, 20, 8);
      return { tools: searchTools(query, limit).map((t) => ({ name: t.name, readOnly: t.readOnly, description: t.description, inputSchema: t.inputSchema })) };
    },
  },
  {
    name: "tool_call",
    title: "Run a PDF tool",
    description:
      "Run one engine tool from tool_search on a stored document, with args matching its inputSchema (the document is set for you). A tool that changes the document saves a new version (the old one is kept), or a new document with output \"document\"; a read-only tool returns its result. Waits up to 20 seconds; a longer run returns the job, to poll with job_status.",
    inputSchema: object(
      {
        documentId: { type: "string", pattern: "^doc_[0-9a-f]{32}$" },
        tool: { type: "string", maxLength: 64 },
        args: { type: "object" },
        output: { type: "string", enum: ["version", "document"] },
      },
      ["documentId", "tool"],
    ),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    async run({ platform }, args) {
      const documentId = id(args, "documentId", "doc")!;
      const tool = typeof args.tool === "string" ? ENGINE_TOOL_BY_NAME.get(args.tool) : undefined;
      if (!tool) throw new ToolInputError("tool must be a tool name from tool_search");
      const toolArgs = args.args ?? {};
      if (typeof toolArgs !== "object" || toolArgs === null || Array.isArray(toolArgs) || JSON.stringify(toolArgs).length > 30_000) throw new ToolInputError("args must be an object (at most 30 KB)");
      const output = args.output === undefined ? undefined : oneOf(args, "output", ["version", "document"] as const);
      if (output && tool.readOnly) throw new ToolInputError(`${tool.name} only reads; output does not apply`);
      const created = await platform.json<{ job: { id: string } & Record<string, unknown> }>("jobs", "POST", "/jobs", { operation: "tool", documentIds: [documentId], options: { tool: tool.name, args: toolArgs }, ...(output ? { output } : {}) });
      // Wait a little: most tools take a few seconds, and an answer beats a job id to poll.
      let job: Record<string, unknown> = created.job;
      for (let i = 0; i < TOOL_WAIT_POLLS && (job.status === "queued" || job.status === "running"); i++) {
        await new Promise((r) => setTimeout(r, TOOL_WAIT_MS));
        job = (await platform.json<{ job: Record<string, unknown> }>("jobs", "GET", `/jobs/${created.job.id}`)).job;
      }
      if (job.status !== "succeeded" || !tool.readOnly) return { job };
      const result = await platform.json<unknown>("jobs", "GET", `/jobs/${created.job.id}/files/result.json`);
      return { job, result: clipResult(result) };
    },
  },
  {
    name: "job_status",
    title: "Job status",
    description: "A job's status (queued, running, succeeded, failed, canceled) and, when it succeeded, the documents and versions it made.",
    inputSchema: object({ jobId: { type: "string", pattern: "^job_[0-9a-f]{32}$" } }, ["jobId"]),
    annotations: RO,
    async run({ platform }, args) {
      const jobId = id(args, "jobId", "job")!;
      const data = await platform.json<{ job: Record<string, unknown> }>("jobs", "GET", `/jobs/${jobId}`);
      return { job: data.job };
    },
  },
];

export const TOOL_BY_NAME = new Map(TOOLS.map((t) => [t.name, t]));


// ── engine tools (PW-108) ────────────────────────────────────────────────────

const ENGINE_TOOL_BY_NAME = new Map(ENGINE_TOOLS.map((t) => [t.name, t]));
const TOOL_WAIT_POLLS = 20;
const TOOL_WAIT_MS = 1000;
const RESULT_MAX = 60_000;

/** The tools that best match a query: every word counts, a name match most. */
export function searchTools(query: string, limit: number): EngineTool[] {
  const words = query.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1);
  if (!words.length) return [];
  return ENGINE_TOOLS.map((t) => {
    const name = t.name.toLowerCase();
    const text = t.description.toLowerCase();
    const score = words.reduce((n, w) => n + (name.includes(w) ? 3 : 0) + (text.includes(w) ? 1 : 0), 0);
    return { t, score };
  })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.t.name.localeCompare(b.t.name))
    .slice(0, limit)
    .map((x) => x.t);
}

/** A tool's result for the agent, cut down when it is very large (the job keeps the whole file for a day). */
function clipResult(result: unknown): unknown {
  const text = JSON.stringify(result);
  return text.length <= RESULT_MAX ? result : { truncated: true, preview: text.slice(0, RESULT_MAX), note: "The full result is the job's result.json file, kept for a day." };
}
