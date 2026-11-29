// Edit by chat (PW9): the assistant's tools, the agent step's wire types, and a version's
// provenance. One catalog for every surface: the model sees these names and schemas; the editor
// runs each one (engine tools in the browser on the open document, the rest through the API).

export type AgentToolKind = "read" | "edit" | "server";

export interface AgentToolDef {
  name: string;
  description: string;
  /** JSON Schema of the arguments (always an object). */
  parameters: Record<string, unknown>;
  kind: AgentToolKind;
  /** The person must say yes before it runs (it removes content for good, or sends something out). */
  confirm: boolean;
  /** The engine tool it runs in the editor (for read and edit tools). */
  engine?: string;
}

const pages = { type: "array", items: { type: "integer", minimum: 1 }, minItems: 1, maxItems: 500, description: "1-based page numbers" };
const object = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object", properties, required, additionalProperties: false });

export const AGENT_TOOLS: readonly AgentToolDef[] = [
  { name: "get_document_info", kind: "read", confirm: false, engine: "doc_inspect", description: "The open document's page count, title and whether it has a form.", parameters: object({}) },
  { name: "read_pages", kind: "read", confirm: false, engine: "text_extract", description: "The text of some pages (all when pages is left out; prefer a few pages).", parameters: object({ pages }) },
  { name: "find_text", kind: "read", confirm: false, engine: "text_find", description: "Where a phrase appears: each match's page and text.", parameters: object({ query: { type: "string", minLength: 1, maxLength: 500 }, page: { type: "integer", minimum: 1, description: "Start searching from this page" } }, ["query"]) },
  { name: "move_pages", kind: "edit", confirm: false, engine: "page_move", description: "Move pages so the first of them lands at position `to` (1-based, counted before the move).", parameters: object({ pages, to: { type: "integer", minimum: 1 } }, ["pages", "to"]) },
  { name: "rotate_pages", kind: "edit", confirm: false, engine: "page_rotate", description: "Rotate pages clockwise by 90, 180 or 270 degrees (-90 is anticlockwise). All pages when pages is left out.", parameters: object({ pages, degrees: { type: "integer", enum: [90, 180, 270, -90] } }, ["degrees"]) },
  { name: "delete_pages", kind: "edit", confirm: true, engine: "page_delete", description: "Delete pages. Asks the person first.", parameters: object({ pages }, ["pages"]) },
  { name: "list_form_fields", kind: "read", confirm: false, engine: "form_fields", description: "The form's fields: name, type, value and options.", parameters: object({}) },
  { name: "fill_form", kind: "edit", confirm: false, engine: "form_fill", description: "Set form fields: field name → value (a string for text and choices, true/false for checkboxes). Use names from list_form_fields.", parameters: object({ values: { type: "object", description: "field name → value" } }, ["values"]) },
  { name: "mark_redaction", kind: "edit", confirm: false, engine: "redact_mark", description: "Mark every occurrence of a word or phrase for redaction (nothing is removed until apply_redactions).", parameters: object({ find: { type: "string", minLength: 1, maxLength: 500 }, pages }, ["find"]) },
  { name: "apply_redactions", kind: "edit", confirm: true, engine: "redact_apply", description: "Remove everything under the redaction marks for good. Asks the person first.", parameters: object({}) },
  { name: "add_comment", kind: "server", confirm: true, description: "Add a comment on a page of the document (everyone it is shared with sees it; asks first).", parameters: object({ page: { type: "integer", minimum: 1 }, text: { type: "string", minLength: 1, maxLength: 4000 }, quote: { type: "string", maxLength: 500, description: "The words the comment is about" } }, ["page", "text"]) },
  {
    name: "request_signature",
    kind: "server",
    confirm: true,
    description: "Send the document (as saved) for signature by email. Each signer signs on the last page. Asks the person first.",
    parameters: object({ signers: { type: "array", minItems: 1, maxItems: 10, items: object({ name: { type: "string", minLength: 1, maxLength: 200 }, email: { type: "string", maxLength: 320 } }, ["name", "email"]) }, message: { type: "string", maxLength: 2000 } }, ["signers"]),
  },
];

export const AGENT_TOOL_BY_NAME: ReadonlyMap<string, AgentToolDef> = new Map(AGENT_TOOLS.map((t) => [t.name, t]));

export const AGENT_LIMITS = {
  /** Messages in one step's conversation (the editor keeps the history). */
  messages: 60,
  /** Characters across the conversation. */
  chars: 60_000,
  /** Tool calls the model may ask for in one step. */
  callsPerStep: 8,
} as const;

export const AGENT_ENTITLEMENTS = { STEPS_DAILY: "ai.agent_steps_daily" } as const;
export const AGENT_FREE_TIER = { stepsDaily: 200 } as const;

export type AgentMessage =
  | { role: "user"; content: string }
  | { role: "assistant"; content: string; tool_calls?: AgentToolCall[] }
  | { role: "tool"; tool_call_id: string; name: string; content: string };

export interface AgentToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface AgentStepRequest {
  documentId: string;
  /** The conversation so far, ending with the person's message or tool results. */
  messages: AgentMessage[];
  /** What the editor knows: page count, whether there is a form. */
  context?: { pageCount?: number | null; hasForm?: boolean };
}

export interface AgentStepResponse {
  /** The assistant's turn: text, and tool calls to run (each marked whether it needs a yes first). */
  message: { role: "assistant"; content: string; tool_calls: Array<AgentToolCall & { kind: AgentToolKind; confirm: boolean }> };
  usage: { stepsToday: number; stepsDailyLimit: number | null };
}

/** Recorded on a version the assistant made (header x-pagewell-provenance on the save). */
export interface VersionProvenance {
  agent: "assistant";
  /** The editor's conversation id (random, for joining a version to its tool calls). */
  conversation: string;
  /** The tools that changed the document, in order, with their arguments (no document text). */
  tools: Array<{ name: string; args: Record<string, unknown> }>;
}

export const PROVENANCE_HEADER = "x-pagewell-provenance";
export const PROVENANCE_MAX_BYTES = 8192;
