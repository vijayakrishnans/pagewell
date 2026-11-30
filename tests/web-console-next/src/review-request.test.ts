// PW-80: the console's Request review form, checked as review-worker checks it.
import { parseReviewers, reviewRequestFromForm, MAX_REVIEWERS } from "@web-console-next/lib/review";

const now = new Date(2026, 11, 1, 10, 0, 0);

describe("Request review form", () => {
  it("reads addresses separated by commas, spaces or lines, lower-cased and without repeats", () => {
    expect(parseReviewers(" Ana@Example.com, ben@example.com\nana@example.com;  cy@example.org ")).toEqual(["ana@example.com", "ben@example.com", "cy@example.org"]);
  });

  it("builds the request: reviewers, a trimmed message, and the end of the due day", () => {
    const r = reviewRequestFromForm({ reviewers: "ana@example.com", message: "  Please check the totals.  ", dueDate: "2026-12-05" }, now);
    expect(r).toEqual({ ok: true, request: { reviewers: ["ana@example.com"], message: "Please check the totals.", dueAt: new Date(2026, 11, 5, 23, 59, 0).toISOString() } });
    expect(reviewRequestFromForm({ reviewers: "ana@example.com", message: " ", dueDate: "" }, now)).toEqual({ ok: true, request: { reviewers: ["ana@example.com"], message: null, dueAt: null } });
  });

  it("says what is wrong before anything is sent", () => {
    expect(reviewRequestFromForm({ reviewers: " ", message: "", dueDate: "" }, now)).toMatchObject({ ok: false, error: expect.stringMatching(/at least one/) });
    expect(reviewRequestFromForm({ reviewers: "ana@example", message: "", dueDate: "" }, now)).toMatchObject({ ok: false, error: expect.stringMatching(/not an email/) });
    const many = Array.from({ length: MAX_REVIEWERS + 1 }, (_, i) => `r${i}@example.com`).join(",");
    expect(reviewRequestFromForm({ reviewers: many, message: "", dueDate: "" }, now)).toMatchObject({ ok: false, error: expect.stringMatching(/At most 20/) });
    expect(reviewRequestFromForm({ reviewers: "ana@example.com", message: "", dueDate: "2026-11-30" }, now)).toMatchObject({ ok: false, error: expect.stringMatching(/next year/) });
    expect(reviewRequestFromForm({ reviewers: "ana@example.com", message: "", dueDate: "2028-01-01" }, now)).toMatchObject({ ok: false, error: expect.stringMatching(/next year/) });
  });
});
