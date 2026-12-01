// The organization's AI switch (PW-93). An admin turns AI off with the org feature flag
// `ai.disabled` (Settings → AI, or the config API); with it on, Ask, the assistant, space answers
// and space summaries are refused before any document is read or any model is called. No flag,
// or the flag off, leaves AI on (as before). Read straight from the shared database: asking needs
// no config permission.
import type { SqlExecutor } from "@saas/db/d1";

export const AI_DISABLED_FLAG = "ai.disabled";

export async function aiDisabled(executor: SqlExecutor, orgId: string): Promise<boolean> {
  try {
    const { rows } = await executor.execute<{ enabled: number }>(
      `SELECT enabled FROM config_feature_flags WHERE org_id = $1 AND scope_kind = 'organization' AND flag_key = $2 LIMIT 1`,
      [orgId, AI_DISABLED_FLAG],
    );
    return Number(rows[0]?.enabled ?? 0) === 1;
  } catch {
    // The setting cannot be read: keep AI as it was rather than fail every question.
    return false;
  }
}

export const AI_OFF_MESSAGE = "AI is turned off for this organization. An admin can turn it on in Settings → AI.";
