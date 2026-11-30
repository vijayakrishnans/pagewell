// Org-wide oversight (PW-82): whether a person may see and act on everything of a kind in an
// organization (every envelope, every space), not only their own. That is whoever may manage the
// organization's settings (owners and admins), decided as everywhere else: membership-worker's
// facts for the subject, then policy-worker's answer. Anything unexpected is a no.

/** The one thing used of a service binding (a Worker's Fetcher has it); no Workers types needed here. */
interface ServiceBinding {
  fetch(input: string, init?: { method?: string; headers?: Record<string, string>; body?: string }): Promise<{ ok: boolean; json(): Promise<unknown> }>;
}

export interface OrgAdminEnv {
  MEMBERSHIP_WORKER?: ServiceBinding | undefined;
  POLICY_WORKER?: ServiceBinding | undefined;
}

export const ORG_ADMIN_ACTION = "organization.settings.update";

export async function isOrgAdmin(env: OrgAdminEnv, subject: { type: string; id: string }, orgId: string, requestId: string): Promise<boolean> {
  if (!env.MEMBERSHIP_WORKER || !env.POLICY_WORKER) return false;
  try {
    const m = await env.MEMBERSHIP_WORKER.fetch("http://membership-worker/v1/internal/membership/authorization-context", {
      method: "POST",
      headers: { "content-type": "application/json", "x-request-id": requestId },
      body: JSON.stringify({ subject, orgId }),
    });
    if (!m.ok) return false;
    const memberships = ((await m.json()) as { data?: { memberships?: unknown[] } }).data?.memberships;
    if (!Array.isArray(memberships)) return false;
    const p = await env.POLICY_WORKER.fetch("http://policy-worker/v1/internal/policy/authorize", {
      method: "POST",
      headers: { "content-type": "application/json", "x-request-id": requestId },
      body: JSON.stringify({ subject, action: ORG_ADMIN_ACTION, resource: { kind: "organization", orgId }, context: { memberships } }),
    });
    return p.ok && ((await p.json()) as { data?: { allow?: boolean } }).data?.allow === true;
  } catch {
    return false;
  }
}
