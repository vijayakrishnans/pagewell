// Member names (PW-89): the people behind user ids, for api-edge to show beside an org's members.
// Internal: identity-worker has no public URL (PW-90), and api-edge never forwards /v1/internal/*.
// api-edge calls it only after membership-worker has authorized the members list.
import type { Env } from "../env.js";
import type { IdentityRepository } from "@saas/db/identity";
import { createSqlExecutor } from "@saas/db/d1";
import { createIdentityRepository } from "@saas/db/identity";
import { successResponse, errorResponse, validationError } from "../http.js";
import { parseSubjectUuid } from "../ids.js";

export const LOOKUP_MAX = 200;

export async function handleUsersLookup(request: Request, env: Env, requestId: string, deps?: { repo?: IdentityRepository }): Promise<Response> {
  if (request.method !== "POST") return errorResponse("unsupported", "Method not allowed", 405, requestId);
  let body: { ids?: unknown };
  try {
    body = (await request.json()) as { ids?: unknown };
  } catch {
    return validationError(requestId, { ids: ["a JSON body with ids"] });
  }
  const ids = body.ids;
  if (!Array.isArray(ids) || ids.length > LOOKUP_MAX || !ids.every((i) => typeof i === "string" && /^usr_[0-9a-f]{32}$/.test(i))) {
    return validationError(requestId, { ids: [`up to ${LOOKUP_MAX} user ids (usr_…)`] });
  }
  if (!deps?.repo && !env.PLATFORM_DB) return errorResponse("internal_error", "Database not configured", 503, requestId);
  const repo = deps?.repo ?? createIdentityRepository(createSqlExecutor(env.PLATFORM_DB!));
  const users: Array<{ id: string; email: string; displayName: string | null }> = [];
  for (const id of [...new Set(ids as string[])]) {
    const uuid = parseSubjectUuid(id);
    if (!uuid) continue;
    const r = await repo.getUserById(uuid);
    if (r.ok && r.value.status !== "deleted") users.push({ id, email: r.value.email, displayName: r.value.displayName });
  }
  return successResponse({ users }, requestId);
}
