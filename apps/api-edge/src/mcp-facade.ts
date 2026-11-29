// Pagewell's remote MCP server (PW7) → mcp-worker over the MCP_WORKER service binding.
// POST /mcp is MCP's Streamable HTTP endpoint; mcp-worker authenticates the bearer itself (an
// API key, or an OAuth token it issued), so the edge only rate-limits (family "mcp", keyed by
// the bearer's hash) and forwards. No idempotency replay: JSON-RPC ids are the client's own.
import type { Env } from "./env.js";
import { errorResponse } from "./http.js";
import { enforceRateLimit, mergeRateLimitHeaders } from "./rate-limit.js";

const FORWARD = ["authorization", "content-type", "content-length", "accept", "mcp-protocol-version", "mcp-session-id", "last-event-id", "traceparent"];
const BODY_MAX = 1024 * 1024;

export function isMcpRoute(pathname: string): boolean {
  return pathname === "/mcp";
}

export async function handleMcpRoute(request: Request, env: Env, requestId: string, pathname: string): Promise<Response> {
  if (!env.MCP_WORKER) return errorResponse("internal_error", "MCP is not available", 503, requestId);
  if (Number(request.headers.get("content-length") ?? 0) > BODY_MAX) return errorResponse("bad_request", "The request is too large", 413, requestId);
  const rate = await enforceRateLimit(request, requestId, env, "mcp");
  if (rate.kind === "denied") return rate.response;
  const headers = new Headers({ "x-request-id": requestId });
  for (const name of FORWARD) {
    const v = request.headers.get(name);
    if (v) headers.set(name, v);
  }
  const init: RequestInit = { method: request.method, headers };
  if (request.method === "POST" && request.body) init.body = request.body;
  try {
    const res = await env.MCP_WORKER.fetch(new URL(pathname, "https://mcp.internal").toString(), init);
    return mergeRateLimitHeaders(new Response(res.body, { status: res.status, headers: res.headers }), rate.headers);
  } catch {
    return errorResponse("internal_error", "MCP is not available", 503, requestId);
  }
}
