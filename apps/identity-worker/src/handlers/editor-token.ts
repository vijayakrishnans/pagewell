import type { Env } from "../env.js";
import { createSqlExecutor } from "@saas/db/d1";
import { createIdentityRepository } from "@saas/db/identity";
import { createAuthService } from "../services/auth.js";
import { successResponse, errorResponse, extractBearerToken } from "../http.js";
import { extractRequestContext } from "../request-context.js";

const BODY_MAX = 1024;

/**
 * POST /v1/auth/editor-tokens {orgId, documentId} with a session bearer: a short-lived token the
 * console hands the editor tab instead of its session (PW11, risk PW-N). The token is returned
 * once and never logged.
 */
export async function handleEditorToken(request: Request, env: Env, requestId: string): Promise<Response> {
  const token = extractBearerToken(request);
  if (!token) return errorResponse("unauthenticated", "Missing or invalid Authorization header", 401, requestId);
  if (!env.PLATFORM_DB) return errorResponse("internal_error", "Database not configured", 503, requestId);

  const raw = await request.text();
  if (raw.length > BODY_MAX) return errorResponse("validation_failed", "Request body too large", 400, requestId);
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(raw);
  } catch {
    parsed = null;
  }
  if (!parsed || typeof parsed !== "object") return errorResponse("validation_failed", "Request body must be a JSON object", 400, requestId);
  const body = parsed as { orgId?: unknown; documentId?: unknown };

  const executor = createSqlExecutor(env.PLATFORM_DB);
  try {
    const repo = createIdentityRepository(executor);
    const auth = createAuthService({ repo, now: () => new Date(), ctx: extractRequestContext(request, requestId) });
    const result = await auth.mintEditorToken(token, body.orgId, body.documentId);
    if ("error" in result) {
      const status = result.error === "unauthenticated" ? 401 : result.error === "validation_failed" ? 400 : 500;
      return errorResponse(result.error, result.message, status, requestId);
    }
    const response = successResponse({ token: result.token, expiresAt: result.expiresAt.toISOString() }, requestId, 201);
    response.headers.set("cache-control", "no-store");
    return response;
  } catch {
    return errorResponse("internal_error", "An unexpected error occurred", 500, requestId);
  } finally {
    await executor.dispose();
  }
}

/**
 * POST /v1/auth/editor-tokens/renew with the editor token as bearer (PW-91): the editor tab renews
 * its own token before it runs out, without the console. Returned once and never logged.
 */
export async function handleRenewEditorToken(request: Request, env: Env, requestId: string): Promise<Response> {
  const token = extractBearerToken(request);
  if (!token) return errorResponse("unauthenticated", "Missing or invalid Authorization header", 401, requestId);
  if (!env.PLATFORM_DB) return errorResponse("internal_error", "Database not configured", 503, requestId);
  const executor = createSqlExecutor(env.PLATFORM_DB);
  try {
    const auth = createAuthService({ repo: createIdentityRepository(executor), now: () => new Date(), ctx: extractRequestContext(request, requestId) });
    const result = await auth.renewEditorToken(token);
    if ("error" in result) return errorResponse(result.error, result.message, result.error === "unauthenticated" ? 401 : 500, requestId);
    const response = successResponse({ token: result.token, expiresAt: result.expiresAt.toISOString() }, requestId, 201);
    response.headers.set("cache-control", "no-store");
    return response;
  } catch {
    return errorResponse("internal_error", "An unexpected error occurred", 500, requestId);
  } finally {
    await executor.dispose();
  }
}
