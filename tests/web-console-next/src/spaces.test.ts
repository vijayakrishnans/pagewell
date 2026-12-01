import { spaceUrl, summarizeVisitors } from "@web-console-next/lib/spaces";

// The console's Spaces pages (PW10): the visitor address and what visitors did.
describe("spaces helpers", () => {
  it("puts the token on the editor's /space/ path", () => {
    expect(spaceUrl("https://editor.example.com", "Ab_-9")).toBe("https://editor.example.com/space/Ab_-9");
  });

  it("summarizes visitors: names, opens, documents viewed, pages cited; newest first", () => {
    const docs = { doc_1: "Pricing.pdf", doc_2: "Security.pdf" };
    const views = [
      { id: "1", visitorId: "v_a", visitorName: null, kind: "opened" as const, documentId: null, at: "2026-11-29T10:00:00Z" },
      { id: "2", visitorId: "v_a", visitorName: "Gina", kind: "viewed_document" as const, documentId: "doc_2", at: "2026-11-29T10:01:00Z" },
      { id: "3", visitorId: "v_a", visitorName: "Gina", kind: "asked" as const, documentId: null, cited: [{ documentId: "doc_1", page: 1 }, { documentId: "doc_9", page: 3 }], at: "2026-11-29T10:02:00Z" },
      { id: "4", visitorId: "v_b", visitorName: null, kind: "opened" as const, documentId: null, at: "2026-11-29T09:00:00Z" },
    ];
    expect(summarizeVisitors(views, docs)).toEqual([
      { visitorId: "v_a", name: "Gina", opened: 1, asked: 1, viewed: ["Security.pdf"], cited: ["Pricing.pdf p. 1", "a removed document p. 3"], timeOn: [], lastAt: "2026-11-29T10:02:00Z" },
      { visitorId: "v_b", name: "Visitor 1", opened: 1, asked: 0, viewed: [], cited: [], timeOn: [], lastAt: "2026-11-29T09:00:00Z" },
    ]);
  });
});
