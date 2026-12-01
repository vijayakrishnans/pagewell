// PW-83: Ask from the console's drive — the answer's markers and which documents are asked.
import { answerParts, askScope } from "@web-console-next/lib/ask";

const cite = (n: number) => ({ n, documentId: `doc_${String(n).repeat(32)}`, documentName: `Doc ${n}.pdf`, version: 1, page: n, quote: `quote ${n}` });

describe("Ask from the drive", () => {
  it("splits the answer into text and citation markers, in order", () => {
    const parts = answerParts("Acme owes $1,200 [1] by March [2].", [cite(1), cite(2)]);
    expect(parts.map((p) => ("text" in p ? p.text : `[${p.n}]`))).toEqual(["Acme owes $1,200 ", "[1]", " by March ", "[2]", "."]);
  });

  it("leaves a marker with no citation as plain text", () => {
    expect(answerParts("See [3].", [cite(1)])).toEqual([{ text: "See [3]." }]);
  });

  it("asks about this folder's documents (at most 20), or the recent ones", () => {
    const ids = Array.from({ length: 25 }, (_, i) => `doc_${i}`);
    expect(askScope(ids, "folder")).toHaveLength(20);
    expect(askScope(ids, "recent")).toBeNull();
    expect(askScope([], "folder")).toBeNull();
  });
});

describe("withoutMarkers (PW-96)", () => {
  it("hides citation markers while the answer streams, including a half-written one", async () => {
    const { withoutMarkers } = await import("@web-console-next/lib/ask");
    expect([withoutMarkers("Due Friday [1]. Paid [2"), withoutMarkers("Total [12] is"), withoutMarkers("A [")]).toEqual(["Due Friday. Paid", "Total is", "A"]);
  });
});
