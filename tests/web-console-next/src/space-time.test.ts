// PW-97: time read in a space, in words.
import { duration, summarizeTime, summarizeVisitors } from "@web-console-next/lib/spaces";

const t = (visitorId: string, documentId: string, page: number, seconds: number) => ({ visitorId, visitorName: null, documentId, page, seconds, lastAt: "2026-12-01T10:00:00Z" });
const names = { doc_a: "Pricing.pdf", doc_b: "Security.pdf" };

describe("time read in a space", () => {
  it("formats durations", () => {
    expect([duration(0), duration(45), duration(60), duration(190), duration(3600), duration(3900)]).toEqual(["0s", "45s", "1m", "3m 10s", "1h", "1h 5m"]);
  });

  it("sums each document across visitors, longest first, with its longest pages", () => {
    const rows = [t("v1", "doc_a", 0, 100), t("v2", "doc_a", 0, 20), t("v1", "doc_b", 2, 300), t("v1", "doc_b", 3, 30), t("v2", "doc_gone", 0, 5)];
    expect(summarizeTime(rows, names)).toEqual([
      { documentId: "doc_b", name: "Security.pdf", seconds: 330, readers: 1, topPages: [{ page: 2, seconds: 300 }, { page: 3, seconds: 30 }] },
      { documentId: "doc_a", name: "Pricing.pdf", seconds: 120, readers: 2, topPages: [] },
      { documentId: "doc_gone", name: "a removed document", seconds: 5, readers: 1, topPages: [] },
    ]);
  });

  it("adds each visitor's time to their row", () => {
    const views = [{ id: "1", visitorId: "v1", visitorName: "Gina", kind: "opened" as const, documentId: null, at: "2026-12-01T09:00:00Z" }];
    const [gina] = summarizeVisitors(views, names, [t("v1", "doc_a", 0, 190), t("v1", "doc_b", 2, 40), t("v1", "doc_b", 3, 20), t("v9", "doc_a", 0, 5)]);
    expect(gina!.timeOn).toEqual(["Pricing.pdf 3m 10s", "Security.pdf 1m, most on p. 2"]);
  });
});
