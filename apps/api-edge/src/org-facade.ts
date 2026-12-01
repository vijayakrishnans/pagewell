import type { Env } from "./env.js";
import { errorResponse, withEdgeTimings } from "./http.js";
import { replayOrExecute } from "./idempotency.js";
import { resolveActor } from "./resolve-actor.js";
import { createTimings } from "@saas/contracts/timing";

const ORG_ROUTES: Record<string, string> = {
  "/v1/organizations": "POST|GET",
};

const ORG_ID_RE = /^\/v1\/organizations\/[^/]+$/;
const ORG_MEMBERS_RE = /^\/v1\/organizations\/[^/]+\/members$/;
const ORG_MEMBER_ID_RE = /^\/v1\/organizations\/[^/]+\/members\/[^/]+$/;
const ORG_INVITATIONS_ACCEPT_RE = /^\/v1\/organizations\/[^/]+\/invitations\/accept$/;
const ORG_INVITATIONS_RE = /^\/v1\/organizations\/[^/]+\/invitations$/;
const ORG_INVITATION_ID_RE = /^\/v1\/organizations\/[^/]+\/invitations\/[^/]+$/;
const ORG_API_KEYS_RE = /^\/v1\/organizations\/[^/]+\/api-keys$/;
const ORG_API_KEY_ID_RE = /^\/v1\/organizations\/[^/]+\/api-keys\/[^/]+$/;

const FORWARDED_HEADERS = [
  "content-type",
  "x-request-id",
  "traceparent",
  "idempotency-key",
];

export function isOrgRoute(pathname: string): boolean {
  return pathname in ORG_ROUTES || ORG_ID_RE.test(pathname) || ORG_MEMBERS_RE.test(pathname) || ORG_MEMBER_ID_RE.test(pathname) || ORG_INVITATIONS_ACCEPT_RE.test(pathname) || ORG_INVITATIONS_RE.test(pathname) || ORG_INVITATION_ID_RE.test(pathname) || ORG_API_KEYS_RE.test(pathname) || ORG_API_KEY_ID_RE.test(pathname);
}

export async function handleOrgRoute(
  request: Request,
  env: Env,
  requestId: string,
  pathname: string,
): Promise<Response> {
  const allowedMethods = ORG_ROUTES[pathname];
  if (allowedMethods && !allowedMethods.includes(request.method)) {
    return errorResponse("unsupported", "Method not allowed", 405, requestId);
  }

  if (ORG_INVITATIONS_ACCEPT_RE.test(pathname) && request.method !== "POST") {
    return errorResponse("unsupported", "Method not allowed", 405, requestId);
  }

  if (ORG_MEMBERS_RE.test(pathname) && request.method !== "GET") {
    return errorResponse("unsupported", "Method not allowed", 405, requestId);
  }

  if (ORG_MEMBER_ID_RE.test(pathname) && request.method !== "PATCH" && request.method !== "DELETE") {
    return errorResponse("unsupported", "Method not allowed", 405, requestId);
  }

  if (ORG_INVITATIONS_RE.test(pathname) && request.method !== "POST" && request.method !== "GET") {
    return errorResponse("unsupported", "Method not allowed", 405, requestId);
  }

  if (ORG_INVITATION_ID_RE.test(pathname) && !ORG_INVITATIONS_ACCEPT_RE.test(pathname) && request.method !== "DELETE") {
    return errorResponse("unsupported", "Method not allowed", 405, requestId);
  }

  if (ORG_API_KEYS_RE.test(pathname) && request.method !== "POST" && request.method !== "GET") {
    return errorResponse("unsupported", "Method not allowed", 405, requestId);
  }

  if (ORG_API_KEY_ID_RE.test(pathname) && request.method !== "DELETE") {
    return errorResponse("unsupported", "Method not allowed", 405, requestId);
  }

  if (ORG_ID_RE.test(pathname) && !ORG_API_KEYS_RE.test(pathname) && !ORG_API_KEY_ID_RE.test(pathname) && request.method !== "GET") {
    return errorResponse("unsupported", "Method not allowed", 405, requestId);
  }

  return replayOrExecute(request, requestId, env, "org", async () => {

    if (!env.IDENTITY_WORKER) {
      return errorResponse(
        "internal_error",
        "Authentication service unavailable",
        503,
        requestId,
      );
    }

    if (!env.MEMBERSHIP_WORKER) {
      return errorResponse(
        "internal_error",
        "Membership service unavailable",
        503,
        requestId,
      );
    }

    const timings = createTimings();
    const endTotal = timings.start("edge_total");
    const sessionResult = await timings.measure("edge_auth", () => resolveActor(request, env, requestId));
    if ("error" in sessionResult) {
      return sessionResult.error;
    }

    const headers = new Headers();
    headers.set("x-request-id", requestId);
    headers.set("x-actor-subject-id", sessionResult.subjectId);
    headers.set("x-actor-subject-type", sessionResult.subjectType);
    headers.set("x-actor-email", sessionResult.email);
    if (sessionResult.orgId) {
    }
    for (const name of FORWARDED_HEADERS) {
      if (name === "x-request-id") continue;
      const value = request.headers.get(name);
      if (value) headers.set(name, value);
    }

    const url = new URL(request.url);
    const isApiKeyRoute = ORG_API_KEYS_RE.test(pathname) || ORG_API_KEY_ID_RE.test(pathname);
    const targetWorker = isApiKeyRoute ? env.IDENTITY_WORKER! : env.MEMBERSHIP_WORKER!;
    const targetHost = isApiKeyRoute ? "https://identity.internal" : "https://membership.internal";
    const target = new URL(pathname + url.search, targetHost);

    const init: RequestInit = {
      method: request.method,
      headers,
    };

    if (request.method === "POST" || request.method === "PATCH") {
      init.body = request.body;
    }

    try {
      const downstream = await timings.measure("edge_downstream", () => targetWorker.fetch(target.toString(), init));
      // The members list names people (PW-89): membership-worker has authorized it; identity-worker
      // adds each user's email and display name. Anything unexpected leaves the list as it was.
      const named = request.method === "GET" && ORG_MEMBERS_RE.test(pathname) && downstream.ok ? await withMemberNames(downstream, env, requestId) : null;
      const res = named ?? new Response(downstream.body, {
        status: downstream.status,
        headers: downstream.headers,
      });
      endTotal();
      return withEdgeTimings(res, requestId, "edge.org", timings);
    } catch {
      return errorResponse(
        "internal_error",
        "Membership service unavailable",
        503,
        requestId,
      );
    }
  });
}

/** The members list with each user's email and display name from identity-worker (PW-89). */
async function withMemberNames(downstream: Response, env: Env, requestId: string): Promise<Response | null> {
  if (!env.IDENTITY_WORKER) return null;
  try {
    const body = (await downstream.clone().json()) as { data?: { members?: Array<{ subjectType?: string; subjectId?: string; email?: string | null; displayName?: string | null }> } };
    const members = body.data?.members;
    if (!Array.isArray(members)) return null;
    const ids = [...new Set(members.filter((m) => m.subjectType === "user" && typeof m.subjectId === "string").map((m) => m.subjectId!))].slice(0, 200);
    if (ids.length === 0) return null;
    const r = await env.IDENTITY_WORKER.fetch("https://identity.internal/v1/internal/users/lookup", {
      method: "POST",
      headers: { "content-type": "application/json", "x-request-id": requestId },
      body: JSON.stringify({ ids }),
    });
    if (!r.ok) return null;
    const users = ((await r.json()) as { data?: { users?: Array<{ id: string; email: string; displayName: string | null }> } }).data?.users ?? [];
    const byId = new Map(users.map((u) => [u.id, u]));
    for (const m of members) {
      const u = m.subjectId ? byId.get(m.subjectId) : undefined;
      if (u) {
        m.email = u.email;
        m.displayName = u.displayName;
      }
    }
    const headers = new Headers(downstream.headers);
    headers.delete("content-length");
    return new Response(JSON.stringify(body), { status: downstream.status, headers });
  } catch {
    return null;
  }
}
