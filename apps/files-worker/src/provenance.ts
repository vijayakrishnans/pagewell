import { AGENT_TOOL_BY_NAME, PROVENANCE_MAX_BYTES, type VersionProvenance } from "@saas/contracts/agent";

// Edit by chat (PW9): a save made with the assistant names the tools that changed the document
// (header x-pagewell-provenance: base64url of JSON). Only a person's save can carry it; the
// version is then recorded as made by the agent. What it stores never repeats document content:
// a redaction keeps its pages, not the words it removed; a form fill keeps field names, not values.

const CONVERSATION = /^[A-Za-z0-9_-]{8,64}$/;

function fromBase64Url(s: string): string | null {
  if (!/^[A-Za-z0-9_-]+$/.test(s)) return null;
  try {
    const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
  } catch {
    return null;
  }
}

const pagesOf = (v: unknown) => (Array.isArray(v) ? v.filter((p) => Number.isInteger(p) && p > 0).slice(0, 500) : undefined);

/** The arguments worth keeping, by tool: numbers and names only. */
export function sanitizeArgs(name: string, args: Record<string, unknown>): Record<string, unknown> {
  switch (name) {
    case "move_pages":
      return { pages: pagesOf(args.pages), to: Number.isInteger(args.to) ? args.to : undefined };
    case "rotate_pages":
      return { pages: pagesOf(args.pages), degrees: [90, 180, 270, -90].includes(args.degrees as number) ? args.degrees : undefined };
    case "delete_pages":
      return { pages: pagesOf(args.pages) };
    case "fill_form":
      return { fields: args.values && typeof args.values === "object" ? Object.keys(args.values as object).slice(0, 200).map((k) => k.slice(0, 200)) : [] };
    case "mark_redaction":
    case "apply_redactions":
      return { pages: pagesOf(args.pages) };
    default:
      return {};
  }
}

/** null: no header; "invalid": refuse the save; otherwise the provenance to record. */
export function parseProvenance(raw: string | null): VersionProvenance | null | "invalid" {
  if (raw === null) return null;
  if (raw.length > PROVENANCE_MAX_BYTES * 2) return "invalid";
  const text = fromBase64Url(raw);
  if (!text || text.length > PROVENANCE_MAX_BYTES) return "invalid";
  let v: { agent?: unknown; conversation?: unknown; tools?: unknown };
  try {
    v = JSON.parse(text) as typeof v;
  } catch {
    return "invalid";
  }
  if (v?.agent !== "assistant" || typeof v.conversation !== "string" || !CONVERSATION.test(v.conversation)) return "invalid";
  if (!Array.isArray(v.tools) || v.tools.length < 1 || v.tools.length > 200) return "invalid";
  const tools: VersionProvenance["tools"] = [];
  for (const t of v.tools as Array<{ name?: unknown; args?: unknown }>) {
    const def = typeof t?.name === "string" ? AGENT_TOOL_BY_NAME.get(t.name) : undefined;
    if (!def || def.kind !== "edit") return "invalid";
    const args = t.args && typeof t.args === "object" && !Array.isArray(t.args) ? (t.args as Record<string, unknown>) : {};
    tools.push({ name: def.name, args: JSON.parse(JSON.stringify(sanitizeArgs(def.name, args))) as Record<string, unknown> });
  }
  return { agent: "assistant", conversation: v.conversation, tools };
}
