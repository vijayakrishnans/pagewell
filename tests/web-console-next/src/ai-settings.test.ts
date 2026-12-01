// PW-93: the console's AI switch reads the org flag ai.disabled; no flag means on.
import { aiOnFromFlags } from "@web-console-next/lib/ai-settings";

describe("AI on or off", () => {
  it("is on with no flag, or the flag off; off only with the org-level flag on", () => {
    expect(aiOnFromFlags([])).toBe(true);
    expect(aiOnFromFlags([{ flagKey: "ai.disabled", enabled: false, scopeKind: "organization" }])).toBe(true);
    expect(aiOnFromFlags([{ flagKey: "ai.disabled", enabled: true, scopeKind: "organization" }])).toBe(false);
    expect(aiOnFromFlags([{ flagKey: "ai.disabled", enabled: true, scopeKind: "project" }])).toBe(true);
    expect(aiOnFromFlags([{ flagKey: "other", enabled: true, scopeKind: "organization" }])).toBe(true);
  });
});
