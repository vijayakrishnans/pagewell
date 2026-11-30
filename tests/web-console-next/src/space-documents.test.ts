// PW-81: changing a space's documents from its page.
import { nextSpaceDocuments } from "@web-console-next/lib/spaces";

describe("a space's documents, added and removed", () => {
  it("keeps the order, appends new ones and drops repeats", () => {
    expect(nextSpaceDocuments(["a", "b"], { add: ["c", "a"] }, 20)).toEqual({ ok: true, documentIds: ["a", "b", "c"] });
    expect(nextSpaceDocuments(["a", "b", "c"], { remove: ["b"] }, 20)).toEqual({ ok: true, documentIds: ["a", "c"] });
  });

  it("never empties a space or overfills it", () => {
    expect(nextSpaceDocuments(["a"], { remove: ["a"] }, 20)).toMatchObject({ ok: false, error: expect.stringMatching(/at least one/) });
    expect(nextSpaceDocuments(["a", "b"], { add: ["c"] }, 2)).toMatchObject({ ok: false, error: expect.stringMatching(/at most 2/) });
  });
});
