import { createSqlExecutor } from "@saas/db/d1";
import { createMcpOAuthRepository, createMcpRepository } from "@saas/db/mcp";
import { primaryDb } from "./db.js";
import type { Env } from "./env.js";
import { fromPublic, toPublic } from "./ids.js";
import { TOOLS } from "./tools.js";

// The console's MCP page (PW7), under /v1/organizations/{org}/mcp (api-edge sets the actor):
//   GET    /tools                        the tool list (anyone signed in)
//   GET    /connections                  the caller's own connected apps (OAuth grants) here
//   DELETE /connections/{mcg}            disconnect one (ends every token of that grant)
//   GET    /keys                         API keys trusted to skip confirmations (who may list keys)
//   PUT    /keys/{sp}  {confirmations}   trust a key, or not (who may create keys)
//   GET    /approvals/{mca}              what an agent asks to do, waiting for a person (PW-58)
//   POST   /approvals/{mca}  {approve}   approve or decline it
// Another person's connection, keys for someone who may not manage them, and an approval that is
// not yours to decide, are 404. An OAuth call is decided by the person who connected the app; an
// API key's by someone who may create keys (an admin).

const ROUTE = /^\/v1\/organizations\/([^/]+)\/mcp\/(tools|connections|keys|approvals)(?:\/([^/]+))?$/;
const MCA = /^mca_[0-9a-f]{32}$/;
const SP = /^sp_[0-9a-f]{32}$/;
const NO_STORE = { "content-type": "application/json", "cache-control": "no-store" };
const ok = (data: unknown, status = 200) => Response.json({ data }, { status, headers: NO_STORE });
const err = (code: string, message: string, status: number) => Response.json({ error: { code, message } }, { status, headers: NO_STORE });
const notFound = () => err("not_found", "Not found", 404);

export function isSettingsRoute(pathname: string): boolean {
  return ROUTE.test(pathname);
}

async function mayManageKeys(env: Env, subject: { type: string; id: string }, orgId: string, action: "organization.api_key.list" | "organization.api_key.create", requestId: string): Promise<boolean> {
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
      body: JSON.stringify({ subject, action, resource: { kind: "api_key", orgId }, context: { memberships } }),
    });
    return p.ok && ((await p.json()) as { data?: { allow?: boolean } }).data?.allow === true;
  } catch {
    return false;
  }
}

export async function settingsRoute(env: Env, request: Request, pathname: string, now: Date, requestId: string): Promise<Response> {
  const m = pathname.match(ROUTE)!;
  const orgId = fromPublic("org", m[1]);
  const subjectId = request.headers.get("x-actor-subject-id");
  const subjectType = request.headers.get("x-actor-subject-type");
  if (!orgId || !subjectId || !subjectType || !env.PLATFORM_DB) return notFound();
  const [, , section, item] = m;
  const executor = createSqlExecutor(primaryDb(env) as never);

  if (section === "tools") {
    if (request.method !== "GET" || item) return notFound();
    return ok({ tools: TOOLS.map((t) => ({ name: t.name, title: t.title, description: t.description, readOnly: t.annotations.readOnlyHint, needsConfirmation: Boolean(t.needsConfirmation), personOnly: Boolean(t.personOnly) })) });
  }

  if (section === "connections") {
    if (subjectType !== "user") return notFound();
    const repo = createMcpOAuthRepository(executor);
    if (request.method === "GET" && !item) {
      const grants = await repo.listGrants(orgId, subjectId, now);
      return ok({ connections: grants.map((g) => ({ id: toPublic("mcg", g.familyId), client: { id: g.clientId, name: g.clientName }, connectedAt: g.createdAt.toISOString(), lastUsedAt: g.lastRefreshAt.toISOString() })) });
    }
    if (request.method === "DELETE" && item) {
      const familyId = fromPublic("mcg", item);
      if (!familyId) return notFound();
      const mine = (await repo.listGrants(orgId, subjectId, now)).some((g) => g.familyId === familyId);
      if (!mine) return notFound();
      await repo.revokeFamily(familyId, now);
      return new Response(null, { status: 204 });
    }
    return notFound();
  }

  if (section === "approvals") {
    if (subjectType !== "user" || !item || !MCA.test(item)) return notFound();
    const repo = createMcpRepository(executor);
    const a = await repo.getApproval(orgId, item, now);
    if (!a) return notFound();
    const mayDecide =
      a.via === "oauth"
        ? a.subjectType === "user" && a.subjectId === subjectId
        : await mayManageKeys(env, { type: subjectType, id: subjectId }, orgId, "organization.api_key.create", requestId);
    if (!mayDecide) return notFound();
    const tool = TOOLS.find((t) => t.name === a.tool);
    const view = () => ({
      id: item,
      tool: a.tool,
      title: tool?.title ?? a.tool,
      args: a.args,
      via: a.via,
      requestedBy: a.via === "api_key" ? { servicePrincipalId: a.subjectId } : { userId: a.subjectId },
      createdAt: a.createdAt.toISOString(),
      expiresAt: a.expiresAt.toISOString(),
      status: a.status,
    });
    if (request.method === "GET") return ok({ approval: view() });
    if (request.method === "POST") {
      let body: { approve?: unknown };
      try {
        body = (await request.json()) as typeof body;
      } catch {
        return err("validation_failed", "A JSON body is required", 422);
      }
      if (typeof body?.approve !== "boolean") return err("validation_failed", "approve: true or false", 422);
      if (!(await repo.decideApproval(orgId, item, body.approve, subjectId, now))) return err("conflict", `This request is ${a.status} and cannot be decided now`, 409);
      return ok({ approval: { ...view(), status: body.approve ? "approved" : "declined" } });
    }
    return notFound();
  }

  // keys
  const subject = { type: subjectType, id: subjectId };
  const repo = createMcpRepository(executor);
  if (request.method === "GET" && !item) {
    if (!(await mayManageKeys(env, subject, orgId, "organization.api_key.list", requestId))) return notFound();
    return ok({ trusted: (await repo.listTrustedKeys(orgId)).map((k) => ({ servicePrincipalId: k.subjectId, confirmations: false, updatedAt: k.updatedAt.toISOString() })) });
  }
  if (request.method === "PUT" && item) {
    if (!SP.test(item) || !(await mayManageKeys(env, subject, orgId, "organization.api_key.create", requestId))) return notFound();
    let body: { confirmations?: unknown };
    try {
      body = (await request.json()) as typeof body;
    } catch {
      return err("validation_failed", "A JSON body is required", 422);
    }
    if (typeof body?.confirmations !== "boolean") return err("validation_failed", "confirmations: true or false", 422);
    await repo.setKeyConfirms(orgId, item, body.confirmations, subjectId, now);
    return ok({ servicePrincipalId: item, confirmations: body.confirmations });
  }
  return notFound();
}
