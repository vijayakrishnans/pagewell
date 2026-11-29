// A version the assistant made (PW9): its provenance, in words, for the versions list.

interface ProvenanceTool {
  name: string;
  args?: Record<string, unknown>;
}

const pages = (p: unknown) => (Array.isArray(p) && p.length ? `${p.length > 1 ? "pages" : "page"} ${p.join(", ")}` : "every page");

function step(t: ProvenanceTool): string {
  const a = t.args ?? {};
  switch (t.name) {
    case "move_pages":
      return `moved ${pages(a.pages)} to position ${String(a.to)}`;
    case "rotate_pages":
      return `rotated ${pages(a.pages)} by ${String(a.degrees)}°`;
    case "delete_pages":
      return `deleted ${pages(a.pages)}`;
    case "fill_form": {
      const f = Array.isArray(a.fields) ? (a.fields as string[]) : [];
      return `filled ${f.length} field${f.length === 1 ? "" : "s"}${f.length ? ` (${f.slice(0, 3).join(", ")}${f.length > 3 ? ", …" : ""})` : ""}`;
    }
    case "mark_redaction":
      return `marked text for redaction${Array.isArray(a.pages) ? ` on ${pages(a.pages)}` : ""}`;
    case "apply_redactions":
      return "applied redactions";
    default:
      return t.name.replace(/_/g, " ");
  }
}

/** "Made with the assistant: rotated page 2 by 90°; filled 2 fields (Name, Date)", or null. */
export function provenanceSummary(provenance: Record<string, unknown> | null | undefined): string | null {
  if (!provenance || provenance.agent !== "assistant" || !Array.isArray(provenance.tools)) return null;
  const tools = provenance.tools as ProvenanceTool[];
  return `Made with the assistant: ${tools.length ? tools.map(step).join("; ") : "no recorded steps"}`;
}
