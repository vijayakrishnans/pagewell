import { createSqlExecutor, type SqlExecutor } from "@saas/db/d1";
import { createMcpRepository } from "@saas/db/mcp";
import { canonical, sha256Hex } from "@saas/shared/evidence";
import { bearerOf, resolveApiKey, type Principal } from "./auth.js";
import { primaryDb } from "./db.js";
import type { Env } from "./env.js";
import { generateRequestId, newToken } from "./ids.js";
import { platformFor, PlatformError } from "./platform.js";
import { authorizationServer, authorize, consoleRoute, oauthRepo, protectedResource, register, resolveAccessToken, revoke, token as tokenEndpoint } from "./oauth.js";
import { recordCall } from "./record.js";
import { isSettingsRoute, settingsRoute } from "./settings.js";
import { TOOL_BY_NAME, TOOLS, ToolInputError, type Tool } from "./tools.js";

// Pagewell's remote MCP server (PW7), MCP over Streamable HTTP at POST /mcp, behind api-edge.
//
// Stateless: every request carries its bearer, and each JSON-RPC request gets one JSON answer
// (no server-to-client stream, so GET and DELETE are 405, as the transport allows). A session
// id is issued on initialize only to label the client in the audit log; it grants nothing.
// JSON-RPC batches (dropped from the protocol in 2025-06-18) are refused.

export const PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"] as const;
const SERVER_INFO = { name: "pagewell", title: "Pagewell", version: "0.7.0" };
const INSTRUCTIONS =
  "Pagewell is a PDF workspace. Find documents with drive_search or drive_list, read them with doc_get (includeText for their text), ask them a question with doc_ask (answers cite document and page), comment with comment_add, run PDF operations (extract pages, merge, rotate, OCR, …) with pdf_run and poll job_status. doc_share and sign_request need a confirmation: ask the user, then repeat the same call with the confirmation token. Ids look like doc_<32 hex>.";
const BODY_MAX = 1024 * 1024;
// Long enough for a person to open the link and decide (PW-58); still single use.
const CONFIRM_MS = 10 * 60_000;
const ARGS_JSON_MAX = 8_000;
const REQUEST_ID = /^[\w-]{1,128}$/;

type RpcId = string | number;
interface RpcRequest {
  jsonrpc: "2.0";
  id?: RpcId | null;
  method?: string;
  params?: Record<string, unknown>;
}

const JSON_HEADERS = { "content-type": "application/json", "cache-control": "no-store" };

const rpcResult = (id: RpcId, result: unknown, headers: Record<string, string> = {}) => Response.json({ jsonrpc: "2.0", id, result }, { headers: { ...JSON_HEADERS, ...headers } });
const rpcError = (id: RpcId | null, code: number, message: string, status = 200) => Response.json({ jsonrpc: "2.0", id, error: { code, message } }, { status, headers: JSON_HEADERS });

function unauthorized(env: Env, message: string): Response {
  const metadata = env.PUBLIC_URL ? `, resource_metadata="${env.PUBLIC_URL}/.well-known/oauth-protected-resource"` : "";
  return Response.json(
    { jsonrpc: "2.0", id: null, error: { code: -32001, message } },
    { status: 401, headers: { ...JSON_HEADERS, "www-authenticate": `Bearer realm="pagewell", error="invalid_token"${metadata}` } },
  );
}

// ── session labels ───────────────────────────────────────────────────────────

const b64url = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** A printable client name, from initialize's clientInfo: a label only, never trusted for access. */
export function cleanClientName(raw: unknown): string {
  const s = typeof raw === "string" ? raw.replace(/[^\w .:@()+-]/g, "").trim().slice(0, 64) : "";
  return s || "mcp-client";
}

function sessionIdFor(client: string): string {
  const rand = new Uint8Array(12);
  crypto.getRandomValues(rand);
  return `mcs_${b64url(client)}.${[...rand].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

function clientFromSession(id: string | null): string | null {
  const m = id?.match(/^mcs_([A-Za-z0-9_-]{1,100})\.[0-9a-f]{24}$/);
  if (!m) return null;
  try {
    const bin = atob(m[1]!.replace(/-/g, "+").replace(/_/g, "/"));
    return cleanClientName(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
  } catch {
    return null;
  }
}

// ── tools/call ───────────────────────────────────────────────────────────────

interface CallOutcome {
  result: { content: Array<{ type: "text"; text: string }>; structuredContent?: Record<string, unknown>; isError?: boolean };
  ok: boolean;
  code: string | null;
}

const success = (data: Record<string, unknown>): CallOutcome => ({ result: { content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data }, ok: true, code: null });
const toolError = (code: string, message: string, extra: Record<string, unknown> = {}): CallOutcome => {
  const data = { error: { code, message, ...extra } };
  return { result: { content: [{ type: "text", text: `${code}: ${message}` }], structuredContent: data, isError: true }, ok: false, code };
};

const hex = (bytes: number) => Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) => b.toString(16).padStart(2, "0")).join("");

async function argsHash(args: Record<string, unknown>): Promise<string> {
  const rest = { ...args };
  delete rest.confirmation;
  return sha256Hex(canonical(rest));
}

async function callTool(env: Env, executor: SqlExecutor | null, principal: Principal, tool: Tool, args: Record<string, unknown>, requestId: string, now: Date): Promise<CallOutcome> {
  if (tool.personOnly && principal.subjectType !== "user") {
    return toolError("person_required", `${tool.name} acts for a person: connect with OAuth (signing in as yourself), not an API key.`);
  }
  const repo = executor ? createMcpRepository(executor) : null;
  // An admin may trust an API key to act without the round-trip (the settings page); people always confirm.
  const trusted = principal.via === "api_key" && repo ? !(await repo.keyConfirms(principal.orgId, principal.subjectId)) : false;
  if (tool.needsConfirmation?.(args) && !trusted) {
    if (!repo) return toolError("unavailable", "Confirmations are not available here");
    const hash = await argsHash(args);
    const who = { orgId: principal.orgId, subjectType: principal.subjectType, subjectId: principal.subjectId, tool: tool.name, argsHash: hash, now };
    const given = args.confirmation;
    if (given === undefined || given === null) {
      // A person approves it in the console (PW-58): the agent gets a link to show them, and its
      // token only works once they have. The agent cannot approve its own call.
      if (!env.CONSOLE_URL) return toolError("unavailable", "Confirmations need the console, which is not set up here");
      const token = newToken();
      const approvalId = `mca_${hex(16)}`;
      const rest = { ...args };
      delete rest.confirmation;
      const argsJson = canonical(rest).slice(0, ARGS_JSON_MAX);
      const expiresAt = new Date(now.getTime() + CONFIRM_MS);
      await repo.createConfirmation({ ...who, tokenHash: await sha256Hex(`mcp-confirm:${token}`), expiresAt, approvalId, argsJson, via: principal.via });
      const approvalUrl = `${env.CONSOLE_URL.replace(/\/$/, "")}/mcp/approve/${approvalId}?org=${principal.orgPublic}`;
      const who2 = principal.via === "api_key" ? "an admin of the organization" : "the person you act for";
      return toolError(
        "confirmation_required",
        `${tool.title} needs ${who2} to approve it. Show them this link and wait until they say they approved: ${approvalUrl} — then call ${tool.name} again with the same arguments and "confirmation": "${token}" (valid 10 minutes, once). Do not call it again before they have approved.`,
        { confirmation: token, approvalUrl, expiresAt: expiresAt.toISOString() },
      );
    }
    if (typeof given !== "string") return toolError("confirmation_invalid", "That confirmation is unknown, used, expired, or for a different call. Call again without it to get a new one.");
    const state = await repo.takeConfirmation({ ...who, tokenHash: await sha256Hex(`mcp-confirm:${given}`) });
    if (state === "pending") return toolError("confirmation_pending", "Not approved yet. Ask the person to open the approval link and approve, then call again with the same confirmation.");
    if (state === "declined") return toolError("confirmation_declined", "The person declined this call. Do not retry it; ask them what to do instead.");
    if (state !== "approved") return toolError("confirmation_invalid", "That confirmation is unknown, used, expired, or for a different call. Call again without it to get a new one.");
  }
  try {
    return success(await tool.run({ principal, platform: platformFor(env, principal, requestId) }, args));
  } catch (e) {
    if (e instanceof ToolInputError) return toolError("invalid_arguments", e.message);
    if (e instanceof PlatformError) {
      const fields = (e.details as { fields?: unknown }).fields;
      return toolError(e.code, e.message, fields ? { fields } : {});
    }
    console.error(JSON.stringify({ level: "error", msg: "mcp tool failed", tool: tool.name, requestId }));
    return toolError("internal_error", "Something went wrong running this tool");
  }
}

function documentIdsOf(args: Record<string, unknown>): string[] {
  const out = new Set<string>();
  if (typeof args.documentId === "string") out.add(args.documentId);
  if (Array.isArray(args.documentIds)) for (const d of args.documentIds) if (typeof d === "string") out.add(d);
  return [...out].filter((d) => /^doc_[0-9a-f]{32}$/.test(d)).slice(0, 50);
}

// ── the HTTP side ────────────────────────────────────────────────────────────

export interface RouteDeps {
  /** OAuth access tokens (default: our own, from D1); API keys are resolved by identity-worker. */
  resolveOAuth?: (token: string, now: Date) => Promise<Principal | null>;
}

export async function route(request: Request, env: Env, now: Date = new Date(), deps: RouteDeps = {}): Promise<Response> {
  const url = new URL(request.url);
  const incoming = request.headers.get("x-request-id");
  const requestId = incoming && REQUEST_ID.test(incoming) ? incoming : generateRequestId();

  if (url.pathname === "/health" && request.method === "GET") return Response.json({ status: "ok", service: "mcp-worker" });

  // OAuth 2.1 for MCP clients (oauth.ts).
  if (request.method === "GET" && (url.pathname === "/.well-known/oauth-protected-resource" || url.pathname === "/.well-known/oauth-protected-resource/mcp")) return protectedResource(env, request);
  if (request.method === "GET" && url.pathname === "/.well-known/oauth-authorization-server") return authorizationServer(env, request);
  if (url.pathname.startsWith("/oauth/") || url.pathname.startsWith("/v1/mcp/oauth/")) {
    const repo = oauthRepo(env);
    if (!repo) return Response.json({ error: "temporarily_unavailable" }, { status: 503 });
    if (request.method === "POST" && url.pathname === "/oauth/register") return register(repo, request, now);
    if (request.method === "GET" && url.pathname === "/oauth/authorize") return authorize(repo, env, request);
    if (request.method === "POST" && url.pathname === "/oauth/token") return tokenEndpoint(repo, request, now);
    if (request.method === "POST" && url.pathname === "/oauth/revoke") return revoke(repo, request, now);
    if (url.pathname.startsWith("/v1/mcp/oauth/")) return consoleRoute(repo, env, request, url.pathname, now, requestId);
    return Response.json({ error: { code: "not_found", message: "Not found", requestId } }, { status: 404, headers: JSON_HEADERS });
  }

  if (isSettingsRoute(url.pathname)) return settingsRoute(env, request, url.pathname, now, requestId);

  if (url.pathname !== "/mcp") return Response.json({ error: { code: "not_found", message: "Not found", requestId } }, { status: 404, headers: JSON_HEADERS });
  if (request.method !== "POST") return new Response(null, { status: 405, headers: { allow: "POST" } });

  const version = request.headers.get("mcp-protocol-version");
  if (version && !PROTOCOL_VERSIONS.includes(version as never)) return rpcError(null, -32600, `Unsupported MCP-Protocol-Version; this server speaks ${PROTOCOL_VERSIONS.join(", ")}`, 400);

  // Who: a bearer is required on every request, initialize included.
  const token = bearerOf(request);
  if (!token) return unauthorized(env, "A bearer token is required");
  let principal = await (deps.resolveOAuth ?? ((t: string, at: Date) => resolveAccessToken(env, t, at)))(token, now);
  principal ??= await resolveApiKey(env, token, requestId);
  if (!principal) return unauthorized(env, "The token is not valid");

  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > BODY_MAX) return rpcError(null, -32600, "The request is too large", 413);
  let message: unknown;
  try {
    const text = await request.text();
    if (text.length > BODY_MAX) return rpcError(null, -32600, "The request is too large", 413);
    message = JSON.parse(text);
  } catch {
    return rpcError(null, -32700, "Parse error", 400);
  }
  if (Array.isArray(message)) return rpcError(null, -32600, "JSON-RPC batches are not supported", 400);
  const rpc = message as RpcRequest;
  if (!rpc || typeof rpc !== "object" || rpc.jsonrpc !== "2.0") return rpcError(null, -32600, "Invalid request", 400);
  // A notification (no id) or a response from the client: accepted, nothing to answer.
  if (rpc.id === undefined || rpc.id === null || typeof rpc.method !== "string") {
    return typeof rpc.method === "string" || "result" in rpc || "error" in rpc ? new Response(null, { status: 202 }) : rpcError(null, -32600, "Invalid request", 400);
  }
  const id = rpc.id;
  if (typeof id !== "string" && typeof id !== "number") return rpcError(null, -32600, "Invalid request id", 400);
  const params = rpc.params && typeof rpc.params === "object" && !Array.isArray(rpc.params) ? rpc.params : {};

  if (principal.via === "api_key") principal = { ...principal, client: clientFromSession(request.headers.get("mcp-session-id")) ?? principal.client };

  switch (rpc.method) {
    case "initialize": {
      const asked = typeof params.protocolVersion === "string" ? params.protocolVersion : "";
      const protocolVersion = PROTOCOL_VERSIONS.includes(asked as never) ? asked : PROTOCOL_VERSIONS[0];
      const client = cleanClientName((params.clientInfo as { name?: unknown } | undefined)?.name);
      return rpcResult(id, { protocolVersion, capabilities: { tools: { listChanged: false } }, serverInfo: SERVER_INFO, instructions: INSTRUCTIONS }, { "mcp-session-id": sessionIdFor(client) });
    }
    case "ping":
      return rpcResult(id, {});
    case "tools/list":
      return rpcResult(id, {
        tools: TOOLS.map((t) => ({ name: t.name, title: t.title, description: t.description, inputSchema: t.inputSchema, annotations: { title: t.title, ...t.annotations } })),
      });
    case "tools/call": {
      const name = params.name;
      const tool = typeof name === "string" ? TOOL_BY_NAME.get(name) : undefined;
      if (!tool) return rpcError(id, -32602, `Unknown tool: ${typeof name === "string" ? name.slice(0, 64) : "(none)"}`);
      const rawArgs = params.arguments ?? {};
      if (typeof rawArgs !== "object" || Array.isArray(rawArgs) || rawArgs === null) return rpcError(id, -32602, "arguments must be an object");
      const args = rawArgs as Record<string, unknown>;
      const executor = env.PLATFORM_DB ? createSqlExecutor(primaryDb(env) as never) : null;
      const outcome = await callTool(env, executor, principal, tool, args, requestId, now);
      await recordCall(executor, principal, { tool: tool.name, ok: outcome.ok, code: outcome.code, documentIds: documentIdsOf(args), requestId, callKey: `${requestId}:${String(id)}`, now });
      return rpcResult(id, outcome.result);
    }
    default:
      return rpcError(id, -32601, `Method not found: ${rpc.method.slice(0, 64)}`);
  }
}
