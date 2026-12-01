import { createSqlExecutor } from "@saas/db/d1";
import { createMcpOAuthRepository, type McpOAuthRepository, type OAuthClient } from "@saas/db/mcp";
import { sha256Hex } from "@saas/shared/evidence";
import type { Principal } from "./auth.js";
import { primaryDb } from "./db.js";
import type { Env } from "./env.js";
import { fromPublic, toPublic } from "./ids.js";

// OAuth 2.1 for MCP clients (PW7). mcp-worker is the authorization server and the resource:
//
//   GET  /.well-known/oauth-protected-resource[/mcp]   RFC 9728: where to get a token
//   GET  /.well-known/oauth-authorization-server       RFC 8414: the endpoints below
//   POST /oauth/register                               RFC 7591: a public client (no secret)
//   GET  /oauth/authorize                              checks the request, sends the person to
//                                                      the console's consent page
//   POST /oauth/token                                  code + PKCE (S256) → tokens; refresh
//   POST /oauth/revoke                                 RFC 7009
//
// and, for the console (signed in; api-edge sets the actor headers):
//   GET  /v1/mcp/oauth/request?<authorize params>      what the consent page shows
//   POST /v1/mcp/oauth/approve {params, orgId}         a code for that org → where to go
//   POST /v1/mcp/oauth/deny {params}                   access_denied → where to go
//
// A grant is one person in one org for one client. Access tokens last an hour; refresh tokens
// rotate on every use and a reused one ends the whole grant. Codes, access and refresh tokens
// are random and kept only as SHA-256 hashes. The consent page is the only place a code is
// made, and only after the person shows they can use the drive in the org they picked.

export const SCOPE = "pagewell";
const CODE_MS = 5 * 60_000;
const ACCESS_MS = 60 * 60_000;
const REFRESH_MS = 30 * 86_400_000;
const NO_STORE = { "cache-control": "no-store", pragma: "no-cache" };
const OPEN_CORS = { "access-control-allow-origin": "*" };

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
function random(prefix: string, n = 32): string {
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  return prefix + b64url(b);
}
const hashOf = (token: string) => sha256Hex(`mcp-oauth:${token}`);

async function s256(verifier: string): Promise<string> {
  return b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { "content-type": "application/json", ...NO_STORE, ...OPEN_CORS, ...headers } });
const oauthError = (error: string, description: string, status = 400) => json({ error, error_description: description }, status);

function base(env: Env, request: Request): string {
  return (env.PUBLIC_URL ?? new URL(request.url).origin).replace(/\/$/, "");
}

// ── metadata ─────────────────────────────────────────────────────────────────

export function protectedResource(env: Env, request: Request): Response {
  const b = base(env, request);
  return json({ resource: `${b}/mcp`, authorization_servers: [b], bearer_methods_supported: ["header"], scopes_supported: [SCOPE], resource_name: "Pagewell" }, 200, { "cache-control": "public, max-age=3600" });
}

export function authorizationServer(env: Env, request: Request): Response {
  const b = base(env, request);
  return json(
    {
      issuer: b,
      authorization_endpoint: `${b}/oauth/authorize`,
      token_endpoint: `${b}/oauth/token`,
      registration_endpoint: `${b}/oauth/register`,
      revocation_endpoint: `${b}/oauth/revoke`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      revocation_endpoint_auth_methods_supported: ["none"],
      scopes_supported: [SCOPE],
      authorization_response_iss_parameter_supported: true,
      // PW-109: a client may be identified by the https URL of its metadata document (CIMD).
      client_id_metadata_document_supported: true,
    },
    200,
    { "cache-control": "public, max-age=3600" },
  );
}

// ── registration ─────────────────────────────────────────────────────────────

/**
 * A redirect URI a public client may register: https anywhere, http only to this machine
 * (loopback, for desktop clients), or a native app's private-use scheme in reverse-domain form
 * (RFC 8252, e.g. com.example.app:/callback). Never a fragment, credentials, or javascript/data.
 */
export function redirectAllowed(raw: unknown): raw is string {
  if (typeof raw !== "string" || raw.length > 2000) return false;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.hash || u.username || u.password) return false;
  if (u.protocol === "https:") return true;
  if (u.protocol === "http:") return ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
  return /^[a-z][a-z0-9+-]*(\.[a-z0-9+-]+)+:$/.test(u.protocol);
}

function cleanName(raw: unknown): string | null {
  if (raw === undefined || raw === null) return "MCP client";
  if (typeof raw !== "string") return null;
  const s = raw.replace(/[\u0000-\u001f\u007f<>]/g, "").trim().slice(0, 100);
  return s || "MCP client";
}

export async function register(repo: McpOAuthRepository, request: Request, now: Date): Promise<Response> {
  let body: Record<string, unknown>;
  try {
    const text = await request.text();
    if (text.length > 16_384) return oauthError("invalid_client_metadata", "The registration is too large");
    body = JSON.parse(text) as Record<string, unknown>;
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("not an object");
  } catch {
    return oauthError("invalid_client_metadata", "The body must be a JSON object");
  }
  const uris = body.redirect_uris;
  if (!Array.isArray(uris) || uris.length < 1 || uris.length > 10 || !uris.every(redirectAllowed)) {
    return oauthError("invalid_redirect_uri", "redirect_uris: 1 to 10 URIs, each https, http on localhost, or a reverse-domain app scheme; no fragments");
  }
  const method = body.token_endpoint_auth_method ?? "none";
  if (method !== "none") return oauthError("invalid_client_metadata", "Only public clients (token_endpoint_auth_method none, with PKCE) are supported");
  const grants = (body.grant_types as unknown[] | undefined) ?? ["authorization_code", "refresh_token"];
  if (!Array.isArray(grants) || !grants.every((g) => g === "authorization_code" || g === "refresh_token")) return oauthError("invalid_client_metadata", "grant_types: authorization_code and refresh_token");
  const types = (body.response_types as unknown[] | undefined) ?? ["code"];
  if (!Array.isArray(types) || !types.every((t) => t === "code")) return oauthError("invalid_client_metadata", "response_types: code");
  const name = cleanName(body.client_name);
  if (!name) return oauthError("invalid_client_metadata", "client_name must be a string");
  const rand = new Uint8Array(16);
  crypto.getRandomValues(rand);
  const id = `mcc_${[...rand].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
  await repo.createClient({ id, name, redirectUris: uris as string[], createdAt: now });
  return json(
    {
      client_id: id,
      client_id_issued_at: Math.floor(now.getTime() / 1000),
      client_name: name,
      redirect_uris: uris,
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      scope: SCOPE,
    },
    201,
  );
}

// ── authorization ────────────────────────────────────────────────────────────

export interface AuthorizeRequest {
  clientId: string;
  clientName: string;
  redirectUri: string;
  codeChallenge: string;
  state: string | null;
  scope: string;
}

type Checked = { ok: true; req: AuthorizeRequest } | { ok: false; redirect: false; message: string } | { ok: false; redirect: true; to: string };

const CHALLENGE = /^[A-Za-z0-9._~-]{43,128}$/;

function withParams(uri: string, params: Record<string, string | null>): string {
  const u = new URL(uri);
  for (const [k, v] of Object.entries(params)) if (v !== null) u.searchParams.set(k, v);
  return u.toString();
}

/** Check an authorization request. Until the client and redirect are known good, errors are shown, never redirected. */
export async function checkAuthorize(repo: McpOAuthRepository, env: Env, request: Request, p: Record<string, string | undefined>, fetcher: typeof fetch = fetch, now = new Date()): Promise<Checked> {
  const clientId = p.client_id ?? "";
  const client = REGISTERED.test(clientId) ? await repo.getClient(clientId) : metadataUrl(clientId) ? await urlClient(repo, clientId, fetcher, now) : null;
  if (!client) return { ok: false, redirect: false, message: metadataUrl(clientId) ? "The app's client metadata document could not be read, or is not valid." : "Unknown client. The app needs to register again." };
  const redirectUri = p.redirect_uri ?? (client.redirectUris.length === 1 ? client.redirectUris[0]! : "");
  if (!client.redirectUris.includes(redirectUri)) return { ok: false, redirect: false, message: "The redirect address does not match what the app registered." };
  const state = p.state ?? null;
  const iss = base(env, request);
  const fail = (error: string, description: string): Checked => ({ ok: false, redirect: true, to: withParams(redirectUri, { error, error_description: description, state, iss }) });
  if (state !== null && state.length > 1000) return fail("invalid_request", "state is too long");
  if (p.response_type !== "code") return fail("unsupported_response_type", "response_type must be code");
  if (!p.code_challenge || !CHALLENGE.test(p.code_challenge) || p.code_challenge_method !== "S256") return fail("invalid_request", "PKCE is required: code_challenge with code_challenge_method S256");
  const scopes = (p.scope ?? "").split(" ").filter(Boolean);
  if (scopes.some((s) => s !== SCOPE)) return fail("invalid_scope", `The only scope is ${SCOPE}`);
  if (p.resource !== undefined && p.resource !== `${iss}/mcp` && p.resource !== iss) return fail("invalid_target", `resource must be ${iss}/mcp`);
  return { ok: true, req: { clientId, clientName: client.name, redirectUri, codeChallenge: p.code_challenge, state, scope: SCOPE } };
}

function errorPage(message: string, status = 400): Response {
  const safe = message.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  return new Response(
    `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Pagewell: cannot connect</title><body style="font:16px system-ui;margin:3rem auto;max-width:32rem;padding:0 1rem"><h1>This app cannot connect</h1><p>${safe}</p></body>`,
    { status, headers: { "content-type": "text/html; charset=utf-8", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'", ...NO_STORE } },
  );
}

function entriesOf(sp: URLSearchParams): Record<string, string> {
  const out: Record<string, string> = {};
  sp.forEach((v, k) => {
    if (!(k in out)) out[k] = v;
  });
  return out;
}
const paramsOf = (url: URL) => entriesOf(url.searchParams);

export async function authorize(repo: McpOAuthRepository, env: Env, request: Request): Promise<Response> {
  const url = new URL(request.url);
  const checked = await checkAuthorize(repo, env, request, paramsOf(url));
  // Before the person is involved, an error is a page, never a redirect: otherwise any registered
  // client could use this address to bounce people to its own site (RFC 9700 §4.11.2; PW-60).
  if (!checked.ok) return errorPage(checked.redirect ? "The app sent a request Pagewell cannot accept. Ask the app's maker to fix it." : checked.message);
  if (!env.CONSOLE_URL) return errorPage("Sign-in is not set up here.", 503);
  // The person signs in (if they are not) and consents in the console, which carries these params back.
  return Response.redirect(`${env.CONSOLE_URL.replace(/\/$/, "")}/mcp/authorize${url.search}`, 302);
}

// ── the console's side ───────────────────────────────────────────────────────

interface Person {
  userId: string;
  email: string | null;
}

function personOf(request: Request): Person | null {
  const id = request.headers.get("x-actor-subject-id");
  if (request.headers.get("x-actor-subject-type") !== "user" || !id) return null;
  const email = request.headers.get("x-actor-email")?.trim().toLowerCase() ?? "";
  return { userId: id, email: /^[^\s@]{1,200}@[^\s@]{1,200}$/.test(email) ? email : null };
}

/** Can this person use the drive in this org (as files-worker sees it)? The same check every tool call meets. */
async function mayUseOrg(env: Env, person: Person, orgPublic: string, requestId: string): Promise<boolean> {
  if (!env.FILES_WORKER) return false;
  const headers = new Headers({ "x-request-id": requestId, "x-actor-subject-id": person.userId, "x-actor-subject-type": "user" });
  if (person.email) headers.set("x-actor-email", person.email);
  try {
    const res = await env.FILES_WORKER.fetch(`https://files.internal/v1/organizations/${orgPublic}/folders`, { headers });
    return res.ok;
  } catch {
    return false;
  }
}

const apiJson = (data: unknown, status = 200) => Response.json(status < 400 ? { data } : data, { status, headers: { "content-type": "application/json", ...NO_STORE } });
const apiError = (code: string, message: string, status: number) => apiJson({ error: { code, message } }, status);

export async function consoleRoute(repo: McpOAuthRepository, env: Env, request: Request, path: string, now: Date, requestId: string): Promise<Response> {
  const person = personOf(request);
  if (!person) return apiError("not_found", "Not found", 404);
  let params: Record<string, string | undefined>;
  let orgId: string | null = null;
  if (request.method === "GET" && path === "/v1/mcp/oauth/request") {
    params = paramsOf(new URL(request.url));
  } else if (request.method === "POST" && (path === "/v1/mcp/oauth/approve" || path === "/v1/mcp/oauth/deny")) {
    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return apiError("validation_failed", "A JSON body is required", 422);
    }
    const raw = body?.params;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return apiError("validation_failed", "params: the authorization request's parameters", 422);
    params = Object.fromEntries(Object.entries(raw as Record<string, unknown>).filter(([, v]) => typeof v === "string")) as Record<string, string>;
    orgId = typeof body.orgId === "string" ? body.orgId : null;
  } else {
    return apiError("not_found", "Not found", 404);
  }
  const checked = await checkAuthorize(repo, env, request, params);
  if (!checked.ok) {
    if (!checked.redirect) return apiError("invalid_request", checked.message, 400);
    return apiJson({ redirectTo: checked.to });
  }
  const r = checked.req;
  const iss = base(env, request);
  if (path === "/v1/mcp/oauth/request") {
    return apiJson({ client: { id: r.clientId, name: r.clientName }, redirectUri: r.redirectUri, redirectHost: new URL(r.redirectUri).host || new URL(r.redirectUri).protocol, scope: r.scope });
  }
  if (path === "/v1/mcp/oauth/deny") {
    return apiJson({ redirectTo: withParams(r.redirectUri, { error: "access_denied", error_description: "The person declined", state: r.state, iss }) });
  }
  const orgUuid = fromPublic("org", orgId);
  if (!orgUuid || !(await mayUseOrg(env, person, toPublic("org", orgUuid), requestId))) return apiError("not_found", "Not found", 404);
  const code = random("pwo_ac_");
  await repo.createCode({
    codeHash: await hashOf(code),
    clientId: r.clientId,
    orgId: orgUuid,
    userId: person.userId,
    userEmail: person.email,
    redirectUri: r.redirectUri,
    codeChallenge: r.codeChallenge,
    scope: r.scope,
    now,
    expiresAt: new Date(now.getTime() + CODE_MS),
  });
  return apiJson({ redirectTo: withParams(r.redirectUri, { code, state: r.state, iss }) });
}

// ── tokens ───────────────────────────────────────────────────────────────────

async function formOf(request: Request): Promise<Record<string, string> | null> {
  const type = (request.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
  const text = await request.text();
  if (text.length > 16_384) return null;
  if (type === "application/x-www-form-urlencoded") return entriesOf(new URLSearchParams(text));
  if (type === "application/json") {
    try {
      const o = JSON.parse(text) as Record<string, unknown>;
      return Object.fromEntries(Object.entries(o).filter(([, v]) => typeof v === "string")) as Record<string, string>;
    } catch {
      return null;
    }
  }
  return null;
}

async function issue(repo: McpOAuthRepository, grant: { clientId: string; orgId: string; userId: string; userEmail: string | null; scope: string; familyId: string }, now: Date): Promise<Response> {
  const access = random("pwo_at_");
  const refresh = random("pwo_rt_");
  await repo.createTokenPair({
    ...grant,
    accessHash: await hashOf(access),
    refreshHash: await hashOf(refresh),
    now,
    accessExpiresAt: new Date(now.getTime() + ACCESS_MS),
    refreshExpiresAt: new Date(now.getTime() + REFRESH_MS),
  });
  return json({ access_token: access, token_type: "Bearer", expires_in: ACCESS_MS / 1000, refresh_token: refresh, scope: grant.scope });
}

export async function token(repo: McpOAuthRepository, request: Request, now: Date): Promise<Response> {
  const f = await formOf(request);
  if (!f) return oauthError("invalid_request", "Send application/x-www-form-urlencoded");
  // A registered client, or one known by its metadata document (fetched at authorization, PW-109).
  const client = f.client_id && (REGISTERED.test(f.client_id) || metadataUrl(f.client_id)) ? await repo.getClient(f.client_id) : null;
  if (!client) return oauthError("invalid_client", "Unknown client", 401);
  if (f.grant_type === "authorization_code") {
    if (!f.code || !f.code_verifier || !CHALLENGE.test(f.code_verifier)) return oauthError("invalid_request", "code and code_verifier (43 to 128 characters) are required");
    const redirectUri = f.redirect_uri ?? (client.redirectUris.length === 1 ? client.redirectUris[0]! : "");
    const codeHash = await hashOf(f.code);
    const code = await repo.takeCode(codeHash, client.id, redirectUri, now);
    // A code used twice: whoever has it now may have stolen it, so the grant it made ends (PW-60).
    if (!code) return (await repo.revokeCodeGrant(codeHash, now), oauthError("invalid_grant", "The code is unknown, used, expired, or for another client or redirect"));
    if ((await s256(f.code_verifier)) !== code.codeChallenge) return oauthError("invalid_grant", "code_verifier does not match the code_challenge");
    const familyId = crypto.randomUUID();
    await repo.bindCode(codeHash, familyId);
    return issue(repo, { clientId: client.id, orgId: code.orgId, userId: code.userId, userEmail: code.userEmail, scope: code.scope, familyId }, now);
  }
  if (f.grant_type === "refresh_token") {
    if (!f.refresh_token) return oauthError("invalid_request", "refresh_token is required");
    const out = await repo.takeRefresh(await hashOf(f.refresh_token), client.id, now);
    if (out.kind !== "ok") return oauthError("invalid_grant", out.kind === "reused" ? "This refresh token was already used; the connection has been ended. Connect again." : "The refresh token is unknown, expired or revoked");
    return issue(repo, out.grant, now);
  }
  return oauthError("unsupported_grant_type", "grant_type must be authorization_code or refresh_token");
}

export async function revoke(repo: McpOAuthRepository, request: Request, now: Date): Promise<Response> {
  const f = await formOf(request);
  if (!f?.token) return oauthError("invalid_request", "token is required");
  // RFC 7009: answer 200 whether or not the token was known.
  await repo.revokeByToken(await hashOf(f.token), f.client_id ?? null, now);
  return new Response(null, { status: 200, headers: { ...NO_STORE, ...OPEN_CORS } });
}

/** An MCP request's bearer, when it is one of our access tokens: the person and org it was granted for. */
export async function resolveAccessToken(env: Env, bearer: string, now: Date): Promise<Principal | null> {
  if (!bearer.startsWith("pwo_at_") || !env.PLATFORM_DB) return null;
  const grant = await createMcpOAuthRepository(createSqlExecutor(primaryDb(env) as never)).findAccess(await hashOf(bearer), now);
  if (!grant) return null;
  return { orgId: grant.orgId, orgPublic: toPublic("org", grant.orgId), subjectType: "user", subjectId: grant.userId, email: grant.userEmail, client: grant.clientName || "mcp-client", via: "oauth" };
}

export function oauthRepo(env: Env): McpOAuthRepository | null {
  return env.PLATFORM_DB ? createMcpOAuthRepository(createSqlExecutor(primaryDb(env) as never)) : null;
}


// ── client ID metadata documents (PW-109) ────────────────────────────────────
//
// A client may use the https URL of a JSON document describing it as its client_id
// (draft-ietf-oauth-client-id-metadata-document, which MCP adopted). At authorization the document
// is fetched (https only, a public host name, at most 5 KB, three seconds, no redirects), must name
// that same URL as its client_id, and gives the client's name and redirect URIs (checked as for
// registration). It is kept as a client row, fetched again after an hour; if a later fetch fails,
// the kept copy is used for up to a day. The console shows the document's host beside its name.

export const REGISTERED = /^mcc_[0-9a-f]{32}$/;
const METADATA_MAX_BYTES = 5 * 1024;
const METADATA_TIMEOUT_MS = 3000;
const METADATA_FRESH_MS = 60 * 60_000;
const METADATA_STALE_MS = 24 * 60 * 60_000;

/** Whether a client_id is a metadata document URL Pagewell will fetch. */
export function metadataUrl(raw: string): boolean {
  if (raw.length > 512) return false;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.hash || u.port) return false;
  if (u.pathname === "/" || u.pathname.split("/").some((s) => s === "." || s === "..")) return false;
  if (u.toString() !== raw) return false; // no normalising tricks: the id is exactly the URL
  const host = u.hostname.toLowerCase();
  if (!host.includes(".") || /^[0-9.]+$/.test(host) || host.startsWith("[")) return false; // names only, never an IP
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return false;
  return true;
}

async function urlClient(repo: McpOAuthRepository, id: string, fetcher: typeof fetch, now: Date): Promise<OAuthClient | null> {
  const kept = await repo.getClient(id);
  if (kept && now.getTime() - kept.createdAt.getTime() < METADATA_FRESH_MS) return kept;
  const fetched = await fetchMetadata(id, fetcher);
  if (fetched) {
    const client = { id, name: fetched.name, redirectUris: fetched.redirectUris, createdAt: now };
    await repo.saveUrlClient(client);
    return client;
  }
  return kept && now.getTime() - kept.createdAt.getTime() < METADATA_STALE_MS ? kept : null;
}

/** The client's name and redirect URIs from its metadata document, or null when it is not valid. */
export async function fetchMetadata(id: string, fetcher: typeof fetch): Promise<{ name: string; redirectUris: string[] } | null> {
  let res: Response;
  try {
    res = await fetcher(id, { headers: { accept: "application/json" }, redirect: "manual", signal: AbortSignal.timeout(METADATA_TIMEOUT_MS) });
  } catch {
    return null;
  }
  if (res.status !== 200 || Number(res.headers.get("content-length") ?? 0) > METADATA_MAX_BYTES || !res.body) return null;
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > METADATA_MAX_BYTES) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  let doc: Record<string, unknown>;
  try {
    doc = JSON.parse(new TextDecoder().decode(concat(chunks, size))) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!doc || typeof doc !== "object" || Array.isArray(doc) || doc.client_id !== id) return null;
  const uris = doc.redirect_uris;
  if (!Array.isArray(uris) || uris.length < 1 || uris.length > 10 || !uris.every(redirectAllowed)) return null;
  const method = doc.token_endpoint_auth_method ?? "none";
  if (method !== "none") return null;
  const name = cleanName(doc.client_name);
  if (!name) return null;
  return { name, redirectUris: uris as string[] };
}

function concat(chunks: Uint8Array[], size: number): Uint8Array {
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}
