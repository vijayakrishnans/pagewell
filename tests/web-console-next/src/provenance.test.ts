import { provenanceSummary } from "@web-console-next/lib/provenance";

// A version the assistant made (PW9): its provenance in words.
describe("provenanceSummary", () => {
  it("names each step with numbers and field names only", () => {
    expect(
      provenanceSummary({
        agent: "assistant",
        conversation: "conv_x",
        tools: [
          { name: "rotate_pages", args: { pages: [2], degrees: 90 } },
          { name: "move_pages", args: { pages: [4], to: 1 } },
          { name: "fill_form", args: { fields: ["Name", "Date", "Email", "Phone"] } },
          { name: "mark_redaction", args: { pages: [3] } },
          { name: "apply_redactions", args: {} },
          { name: "delete_pages", args: { pages: [5, 6] } },
        ],
      }),
    ).toBe("Made with the assistant: rotated page 2 by 90°; moved page 4 to position 1; filled 4 fields (Name, Date, Email, …); marked text for redaction on page 3; applied redactions; deleted pages 5, 6");
  });
  it("is null for a person's version or anything else", () => {
    expect(provenanceSummary(null)).toBeNull();
    expect(provenanceSummary({ agent: "someone", tools: [] })).toBeNull();
    expect(provenanceSummary({ agent: "assistant", tools: [] })).toBe("Made with the assistant: no recorded steps");
  });
});
