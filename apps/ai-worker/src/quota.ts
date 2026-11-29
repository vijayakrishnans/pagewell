import { AI_ENTITLEMENTS, AI_FREE_TIER } from "@saas/contracts/ai";
import type { CheckBillingEntitlementResponse } from "@saas/contracts/billing";
import type { SqlExecutor } from "@saas/db/d1";
import type { Env } from "./env.js";

// The org's daily ask quota: the billing entitlement ai.asks_daily (null = unlimited), the free
// tier when the plan does not set it or billing is away (never unlimited), 0 when disabled.

export async function dailyLimit(env: Env, orgPublic: string, requestId: string, key: string = AI_ENTITLEMENTS.ASKS_DAILY, fallback: number = AI_FREE_TIER.asksDaily): Promise<number | null> {
  if (!env.BILLING_WORKER) return fallback;
  try {
    const res = await env.BILLING_WORKER.fetch("http://billing-worker/v1/internal/billing/entitlements/check", {
      method: "POST",
      headers: { "content-type": "application/json", "x-request-id": requestId, "x-internal-caller": "ai-worker" },
      body: JSON.stringify({ orgId: orgPublic, entitlementKey: key }),
    });
    if (!res.ok) return fallback;
    const d = ((await res.json()) as { data?: CheckBillingEntitlementResponse }).data;
    if (!d || typeof d.allowed !== "boolean") return fallback;
    if (!d.allowed) return d.reason === "disabled" ? 0 : fallback;
    if (d.valueType !== "quantity") return fallback;
    if (d.limitValue === null) return null;
    return Number.isFinite(d.limitValue) && d.limitValue >= 0 ? d.limitValue : fallback;
  } catch {
    return fallback;
  }
}

const dayStart = (now: Date) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();

/** Asks (or another metric) this org used today (UTC), from its metering records. */
export async function asksToday(executor: SqlExecutor, orgPublic: string, now: Date, metric = "ai_asks"): Promise<number> {
  const { rows } = await executor.execute(`SELECT COALESCE(SUM(quantity), 0) AS n FROM metering_usage_records WHERE org_id = $1 AND metric = $3 AND recorded_at >= $2`, [orgPublic, dayStart(now), metric]);
  return Number(rows[0]?.n ?? 0);
}
