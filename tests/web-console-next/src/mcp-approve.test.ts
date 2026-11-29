import { describeApproval, statusText } from "@web-console-next/lib/mcp-approve";
import { isConsentPath } from "@web-console-next/lib/mcp-authorize";

// The console's approval page (PW-58): what an agent asks to do, in words, from the call's
// arguments; nothing from the arguments is ever treated as markup.

const DOC = `doc_${"d".repeat(32)}`;

describe("describing what an agent asks to do", () => {
  it("doc_share names who and what role", () => {
    const v = describeApproval({ tool: "doc_share", title: "Share a document", args: { documentId: DOC, email: "x@example.com", role: "editor" } });
    expect(v.headline).toBe("Share a document with x@example.com as editor.");
    expect(v.documentIds).toEqual([DOC]);
    expect(v.rows).toEqual([
      ["With", "x@example.com"],
      ["Role", "editor"],
    ]);
  });

  it("sign_request lists the signers and the order", () => {
    const v = describeApproval({ tool: "sign_request", title: "Request signatures", args: { documentId: DOC, signers: [{ name: "Ann", email: "ann@example.com" }, { name: "Ben", email: "ben@example.com" }], orderMode: "sequential" } });
    expect(v.headline).toMatch(/signature/);
    expect(v.rows).toContainEqual(["Signers", "Ann <ann@example.com>, Ben <ben@example.com>"]);
    expect(v.rows).toContainEqual(["Order", "One after another"]);
  });

  it("redaction says it is for good, with the words", () => {
    const v = describeApproval({ tool: "pdf_run", title: "Run a PDF job", args: { operation: "redact", documentIds: [DOC], options: { terms: ["Acme", "Project X"] } } });
    expect(v.headline).toMatch(/for good/);
    expect(v.rows).toEqual([["Words", "Acme, Project X"]]);
    expect(v.documentIds).toEqual([DOC]);
  });

  it("keeps markup as text, and ignores ids that are not document ids", () => {
    const v = describeApproval({ tool: "doc_share", title: "Share", args: { documentId: "<img src=x onerror=alert(1)>", email: "<b>x</b>", role: "viewer" } });
    expect(v.documentIds).toEqual([]);
    expect(v.headline).toContain("<b>x</b>"); // rendered by React as text, never as HTML
  });

  it("says what happened once decided", () => {
    expect(statusText("pending")).toBeNull();
    expect(statusText("declined")).toMatch(/Declined/);
    expect(statusText("expired")).toMatch(/expired/);
  });
});

describe("signing in comes back to the approval page", () => {
  it("accepts only a well-formed approval address", () => {
    expect(isConsentPath(`/mcp/approve/mca_${"a".repeat(32)}?org=org_${"b".repeat(32)}`)).toBe(true);
    expect(isConsentPath(`/mcp/approve/mca_${"a".repeat(32)}?org=org_${"b".repeat(32)}&next=https://evil.example`)).toBe(false);
    expect(isConsentPath("/mcp/approve/../settings")).toBe(false);
    expect(isConsentPath("//evil.example/mcp/approve")).toBe(false);
  });
});
