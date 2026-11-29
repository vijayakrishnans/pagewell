// Pagewell's remote MCP server (PW7) → mcp-worker over the MCP_WORKER service binding.
//   POST /mcp                                   MCP's Streamable HTTP endpoint (bearer: an API key
//                                               or an OAuth token mcp-worker issued)
//   GET  /.well-known/oauth-protected-resource[/mcp], /.well-known/oauth-authorization-server
//   POST /oauth/register|token|revoke, GET /oauth/authorize    OAuth 2.1 for MCP clients
//   GET  /v1/mcp/oauth/request, POST /v1/mcp/oauth/approve|deny   the console's consent page
//                                               (signed in: the edge resolves the person)
//   /v1/organizations/{org}/mcp/(tools|connections[/{mcg}]|keys[/{sp}])   the console's MCP page
//                                               (signed in)
// mcp-worker authenticates /mcp and OAuth itself, so the edge only rate-limits (families "mcp"
// per bearer, "mcp_oauth" per address) and forwards. The public paths answer any origin (no
// cookies are involved: the bearer is never ambient). No idempotency replay: JSON-RPC ids and
// OAuth codes are single-use by design.
import type { Env } from "./env.js";
import { errorResponse } from "./http.js";
import { enforceRateLimit, mergeRateLimitHeaders } from "./rate-limit.js";
import { resolveActor } from "./resolve-actor.js";

const FORWARD = ["authorization", "content-type", "content-length", "accept", "mcp-protocol-version", "mcp-session-id", "last-event-id", "traceparent"];
const OAUTH_FORWARD = ["content-type", "content-length", "accept", "traceparent"];
const BODY_MAX = 1024 * 1024;
const PUBLIC_OAUTH = new Set([
  "/.well-known/oauth-protected-resource",
  "/.well-known/oauth-protected-resource/mcp",
  "/.well-known/oauth-authorization-server",
  "/oauth/register",
  "/oauth/authorize",
  "/oauth/token",
  "/oauth/revoke",
]);
const CONSOLE_OAUTH = new Set(["/v1/mcp/oauth/request", "/v1/mcp/oauth/approve", "/v1/mcp/oauth/deny"]);
// approvals/{mca}: a person approves or declines what an agent asks to do (PW-58). Only a
// signed-in person reaches it: MCP's own OAuth tokens do not resolve here, and mcp-worker
// refuses service principals.
const ORG_MCP = /^\/v1\/organizations\/[^/]+\/mcp\/(?:tools|connections(?:\/mcg_[0-9a-f]{32})?|keys(?:\/sp_[0-9a-f]{32})?|approvals\/mca_[0-9a-f]{32})$/;
const ORG_MCP_METHODS = new Set(["GET", "PUT", "DELETE"]);
const APPROVAL_PATH = /\/mcp\/approvals\/mca_[0-9a-f]{32}$/;
const APPROVAL_METHODS = new Set(["GET", "POST"]);

/** Paths any origin may call (no credentials): MCP and its OAuth endpoints. */
export const OPEN_CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "authorization, content-type, accept, mcp-protocol-version, mcp-session-id, last-event-id",
  "access-control-expose-headers": "mcp-session-id, www-authenticate, x-request-id",
  "access-control-max-age": "86400",
};

export function isMcpRoute(pathname: string): boolean {
  return pathname === "/mcp" || PUBLIC_OAUTH.has(pathname) || CONSOLE_OAUTH.has(pathname) || ORG_MCP.test(pathname);
}

export function isOpenCorsPath(pathname: string): boolean {
  return pathname === "/mcp" || PUBLIC_OAUTH.has(pathname);
}

function withOpenCors(res: Response): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(OPEN_CORS_HEADERS)) headers.set(k, v);
  return new Response(res.body, { status: res.status, headers });
}

async function forward(env: Env, requestId: string, request: Request, pathname: string, names: string[], extra: Record<string, string> = {}): Promise<Response> {
  const headers = new Headers({ "x-request-id": requestId, ...extra });
  for (const name of names) {
    const v = request.headers.get(name);
    if (v) headers.set(name, v);
  }
  const init: RequestInit = { method: request.method, headers, redirect: "manual" };
  if ((request.method === "POST" || request.method === "PUT") && request.body) init.body = request.body;
  const res = await env.MCP_WORKER!.fetch(new URL(pathname + new URL(request.url).search, "https://mcp.internal").toString(), init);
  return new Response(res.body, { status: res.status, headers: res.headers });
}

export async function handleMcpRoute(request: Request, env: Env, requestId: string, pathname: string): Promise<Response> {
  if (!env.MCP_WORKER) return errorResponse("internal_error", "MCP is not available", 503, requestId);
  if (Number(request.headers.get("content-length") ?? 0) > BODY_MAX) return errorResponse("bad_request", "The request is too large", 413, requestId);
  try {
    if (ORG_MCP.test(pathname)) {
      if (!(APPROVAL_PATH.test(pathname) ? APPROVAL_METHODS : ORG_MCP_METHODS).has(request.method)) return errorResponse("unsupported", "Method not allowed", 405, requestId);
      const rate = await enforceRateLimit(request, requestId, env, "mcp");
      if (rate.kind === "denied") return rate.response;
      const session = await resolveActor(request, env, requestId);
      if ("error" in session) return session.error;
      const extra: Record<string, string> = { "x-actor-subject-id": session.subjectId, "x-actor-subject-type": session.subjectType };
      if (session.email) extra["x-actor-email"] = session.email;
      return mergeRateLimitHeaders(await forward(env, requestId, request, pathname, ["content-type", "content-length", "traceparent"], extra), rate.headers);
    }
    if (CONSOLE_OAUTH.has(pathname)) {
      if (request.method !== (pathname === "/v1/mcp/oauth/request" ? "GET" : "POST")) return errorResponse("unsupported", "Method not allowed", 405, requestId);
      const rate = await enforceRateLimit(request, requestId, env, "mcp_oauth");
      if (rate.kind === "denied") return rate.response;
      const session = await resolveActor(request, env, requestId);
      if ("error" in session) return session.error;
      // Only a person approves a client, for themselves.
      if (session.subjectType !== "user") return errorResponse("not_found", "Not found", 404, requestId);
      const extra: Record<string, string> = { "x-actor-subject-id": session.subjectId, "x-actor-subject-type": session.subjectType };
      if (session.email) extra["x-actor-email"] = session.email;
      return mergeRateLimitHeaders(await forward(env, requestId, request, pathname, ["content-type", "content-length", "traceparent"], extra), rate.headers);
    }
    const family = pathname === "/mcp" ? "mcp" : "mcp_oauth";
    const rate = await enforceRateLimit(request, requestId, env, family);
    if (rate.kind === "denied") return withOpenCors(rate.response);
    const res = await forward(env, requestId, request, pathname, pathname === "/mcp" ? FORWARD : OAUTH_FORWARD);
    return withOpenCors(mergeRateLimitHeaders(res, rate.headers));
  } catch {
    return errorResponse("internal_error", "MCP is not available", 503, requestId);
  }
}
