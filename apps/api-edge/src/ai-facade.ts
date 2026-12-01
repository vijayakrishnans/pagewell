// Pagewell's chat with documents (PW8) → ai-worker over the AI_WORKER service binding:
//   POST /v1/organizations/{org}/ask, POST …/agent (edit by chat, PW9), GET …/ai/usage — signed in.
// Rate-limited per person (family "ai"); the org's daily quota is ai-worker's. No idempotency
// replay: an answer is not something to cache.
import type { Env } from "./env.js";
import { errorResponse } from "./http.js";
import { enforceRateLimit, mergeRateLimitHeaders } from "./rate-limit.js";
import { resolveActor } from "./resolve-actor.js";

const AI_RE = /^\/v1\/organizations\/[^/]+\/(?:ask|agent|ai\/usage)$/;
const BODY_MAX = 32 * 1024;
const AGENT_BODY_MAX = 128 * 1024;

export function isAiRoute(pathname: string): boolean {
  return AI_RE.test(pathname);
}

export async function handleAiRoute(request: Request, env: Env, requestId: string, pathname: string): Promise<Response> {
  const method = pathname.endsWith("/ai/usage") ? "GET" : "POST";
  if (request.method !== method) return errorResponse("unsupported", "Method not allowed", 405, requestId);
  if (!env.AI_WORKER) return errorResponse("internal_error", "The assistant is not available", 503, requestId);
  if (Number(request.headers.get("content-length") ?? 0) > (pathname.endsWith("/agent") ? AGENT_BODY_MAX : BODY_MAX)) return errorResponse("bad_request", "The request is too large", 413, requestId);
  const rate = await enforceRateLimit(request, requestId, env, "ai");
  if (rate.kind === "denied") return rate.response;
  if (!env.IDENTITY_WORKER) return errorResponse("internal_error", "Authentication service unavailable", 503, requestId);
  const session = await resolveActor(request, env, requestId);
  if ("error" in session) return session.error;
  const headers = new Headers({ "x-request-id": requestId, "x-actor-subject-id": session.subjectId, "x-actor-subject-type": session.subjectType });
  if (session.email) headers.set("x-actor-email", session.email);
  // accept: a streamed answer (PW-94) passes through as it is written; the body is never buffered here.
  for (const name of ["content-type", "content-length", "accept", "traceparent"]) {
    const v = request.headers.get(name);
    if (v) headers.set(name, v);
  }
  const init: RequestInit = { method: request.method, headers };
  if (request.method === "POST" && request.body) init.body = request.body;
  try {
    const res = await env.AI_WORKER.fetch(new URL(pathname, "https://ai.internal").toString(), init);
    return mergeRateLimitHeaders(new Response(res.body, { status: res.status, headers: res.headers }), rate.headers);
  } catch {
    return errorResponse("internal_error", "The assistant is not available", 503, requestId);
  }
}
