import type { McpApproval } from "@saas/contracts/mcp";

// What an agent asks to do, in words a person can decide on (PW-58). Pure, so it is unit-tested
// (tests/web-console-next/src/mcp-approve.test.ts). Everything here is shown as text.

export const APPROVAL_ID = /^mca_[0-9a-f]{32}$/;
export const ORG_ID = /^org_[0-9a-f]{32}$/;

export interface ApprovalView {
  /** One sentence: what will happen. */
  headline: string;
  /** Label → value rows, in order. */
  rows: Array<[string, string]>;
  /** Document ids the call names, for the page to show their names. */
  documentIds: string[];
}

const str = (v: unknown, max = 300): string => (typeof v === "string" ? v.slice(0, max) : typeof v === "number" || typeof v === "boolean" ? String(v) : "");
const docIds = (a: Record<string, unknown>): string[] =>
  [a.documentId, ...(Array.isArray(a.documentIds) ? a.documentIds : [])].filter((x): x is string => typeof x === "string" && /^doc_[0-9a-f]{32}$/.test(x)).slice(0, 50);

export function describeApproval(a: Pick<McpApproval, "tool" | "title" | "args">): ApprovalView {
  const args = a.args ?? {};
  const documentIds = docIds(args);
  if (a.tool === "doc_share") {
    return {
      headline: `Share a document with ${str(args.email) || "someone"} as ${str(args.role) || "viewer"}.`,
      rows: [
        ["With", str(args.email)],
        ["Role", str(args.role)],
      ],
      documentIds,
    };
  }
  if (a.tool === "sign_request") {
    const signers = Array.isArray(args.signers) ? args.signers.slice(0, 20) : [];
    return {
      headline: "Send a document for signature. Each signer gets an email.",
      rows: [
        ["Signers", signers.map((s) => (s && typeof s === "object" ? `${str((s as Record<string, unknown>).name, 100)} <${str((s as Record<string, unknown>).email, 200)}>` : "")).filter(Boolean).join(", ")],
        ["Order", str(args.orderMode) === "sequential" ? "One after another" : "All at once"],
        ...(str(args.message) ? ([["Message", str(args.message, 500)]] as Array<[string, string]>) : []),
      ],
      documentIds,
    };
  }
  if (a.tool === "pdf_run") {
    const op = str(args.operation);
    const options = args.options && typeof args.options === "object" ? (args.options as Record<string, unknown>) : {};
    const terms = Array.isArray(options.terms) ? options.terms.map((t) => str(t, 200)).filter(Boolean) : [];
    if (op === "redact") {
      return {
        headline: terms.length ? "Remove these words for good from the document (a new version)." : "Apply the redaction marks already on the pages, for good (a new version).",
        rows: terms.length ? [["Words", terms.slice(0, 50).join(", ")]] : [],
        documentIds,
      };
    }
    return { headline: `Run "${op || "a PDF job"}" on the document.`, rows: Object.entries(options).slice(0, 10).map(([k, v]) => [k, str(v) || JSON.stringify(v).slice(0, 200)]), documentIds };
  }
  return {
    headline: `${a.title || a.tool}.`,
    rows: Object.entries(args)
      .filter(([k]) => k !== "documentId" && k !== "documentIds")
      .slice(0, 12)
      .map(([k, v]) => [k, str(v) || JSON.stringify(v).slice(0, 200)]),
    documentIds,
  };
}

export function statusText(status: McpApproval["status"]): string | null {
  switch (status) {
    case "approved":
      return "Approved. The app can go ahead now.";
    case "declined":
      return "Declined. The app was told not to do this.";
    case "used":
      return "Done. The app already went ahead.";
    case "expired":
      return "This request expired. The app has to ask again.";
    default:
      return null;
  }
}
