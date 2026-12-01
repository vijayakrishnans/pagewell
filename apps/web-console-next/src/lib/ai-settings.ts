// The organization's AI switch in the console (PW-93): the org feature flag `ai.disabled`, which
// ai-worker reads before every question. No flag, or the flag off, means AI is on.
import type { PublicFeatureFlag } from "@saas/contracts/config";

export const AI_DISABLED_FLAG = "ai.disabled";

export function aiOnFromFlags(flags: Pick<PublicFeatureFlag, "flagKey" | "enabled" | "scopeKind">[]): boolean {
  const f = flags.find((x) => x.flagKey === AI_DISABLED_FLAG && x.scopeKind === "organization");
  return !(f?.enabled ?? false);
}
