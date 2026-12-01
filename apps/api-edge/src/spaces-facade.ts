// Pagewell's Spaces-lite (PW10) → ai-worker over the AI_WORKER service binding:
//   /v1/organizations/{org}/spaces[/{spc}[/summary|links[/{sln}]|views]] — the owner, signed in;
//   /v1/spaces/{token}[/ask|/documents/{doc}/content] — a visitor with the link, no account (the
//   token is the key, checked in ai-worker). Visitors are rate-limited per address ("spaces") and
//   only what their page needs is passed down: never a cookie or an Authorization header.
import type { Env } from "./env.js";
import { errorResponse } from "./http.js";
import { enforceRateLimit, mergeRateLimitHeaders } from "./rate-limit.js";
import { resolveActor } from "./resolve-actor.js";

const OWNER_RE = /^\/v1\/organizations\/[^/]+\/spaces(?:\/spc_[0-9a-f]{32}(?:\/(?:summary|views|links(?:\/sln_[0-9a-f]{32})?))?)?$/;
const GUEST_RE = /^\/v1\/spaces\/[A-Za-z0-9_-]{32,100}(?:\/ask|\/time|\/documents\/doc_[0-9a-f]{32}\/content)?$/;
const GUEST_HEADERS = ["content-type", "content-length", "accept", "user-agent", "cf-connecting-ip", "traceparent", "x-pagewell-visitor", "x-pagewell-visitor-name"];
const BODY_MAX = 32 * 1024;

export const isSpacesRoute = (p: string) => OWNER_RE.test(p) || GUEST_RE.test(p);

async function forward(env: Env, requestId: string, request: Request, pathname: string, headers: Headers, rateHeaders: Record<string, string>): Promise<Response> {
  const init: RequestInit = { method: request.method, headers };
  if ((request.method === "POST" || request.method === "PATCH") && request.body) init.body = request.body;
  try {
    const res = await env.AI_WORKER!.fetch(new URL(pathname, "https://ai.internal").toString(), init);
    return mergeRateLimitHeaders(new Response(res.body, { status: res.status, headers: res.headers }), rateHeaders);
  } catch {
    return errorResponse("internal_error", "Spaces are not available", 503, requestId);
  }
}

export async function handleSpacesRoute(request: Request, env: Env, requestId: string, pathname: string): Promise<Response> {
  if (!env.AI_WORKER) return errorResponse("internal_error", "Spaces are not available", 503, requestId);
  if (Number(request.headers.get("content-length") ?? 0) > BODY_MAX) return errorResponse("bad_request", "The request is too large", 413, requestId);
  if (GUEST_RE.test(pathname)) {
    if (request.method !== "GET" && request.method !== "POST") return errorResponse("unsupported", "Method not allowed", 405, requestId);
    const rate = await enforceRateLimit(request, requestId, env, "spaces");
    if (rate.kind === "denied") return rate.response;
    const headers = new Headers({ "x-request-id": requestId });
    for (const name of GUEST_HEADERS) {
      const v = request.headers.get(name);
      if (v) headers.set(name, v);
    }
    return forward(env, requestId, request, pathname, headers, rate.headers);
  }
  if (!["GET", "POST", "PATCH", "DELETE"].includes(request.method)) return errorResponse("unsupported", "Method not allowed", 405, requestId);
  const rate = await enforceRateLimit(request, requestId, env, "ai");
  if (rate.kind === "denied") return rate.response;
  if (!env.IDENTITY_WORKER) return errorResponse("internal_error", "Authentication service unavailable", 503, requestId);
  const session = await resolveActor(request, env, requestId);
  if ("error" in session) return session.error;
  const headers = new Headers({ "x-request-id": requestId, "x-actor-subject-id": session.subjectId, "x-actor-subject-type": session.subjectType });
  if (session.email) headers.set("x-actor-email", session.email);
  for (const name of ["content-type", "content-length", "accept", "traceparent"]) {
    const v = request.headers.get(name);
    if (v) headers.set(name, v);
  }
  return forward(env, requestId, request, pathname, headers, rate.headers);
}
