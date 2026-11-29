import type { Env } from "./env";
import { consoleWorkersDevOrigin, editorWorkersDevOrigin } from "./app-config";
import { isOpenCorsPath, OPEN_CORS_HEADERS } from "./mcp-facade";

// Deploy hostnames for `apps/web-console-next` (Next.js + opennextjs/cloudflare)
// under the cloudflare-workers-assets-turbo composition. Per-env naming via
// `${prefix}-${env}` so the cutover keeps a stable shape across environments.
// Identity values (subdomain, worker prefix) come from `./app-config`.
//
// Legacy `apps/web-console` (vanilla Vite, Pages) was decommissioned in Task 0083
// (custom-domain swing to web-console-next Workers). No CORS allowlist entry is
// needed for the now-orphaned Pages hostnames — they are not served by any
// current frontend.
const WORKERS_ORIGINS: Record<string, string> = {
  dev: consoleWorkersDevOrigin("dev"),
  stage: consoleWorkersDevOrigin("stage"),
  prod: consoleWorkersDevOrigin("prod"),
};

const LOCALHOST_RE = /^https?:\/\/localhost(:\d+)?$/;
const VITE_DEV_RE = /^https?:\/\/127\.0\.0\.1(:\d+)?$/;

const ALLOWED_HEADERS = [
  "authorization",
  "content-type",
  "x-request-id",
  "traceparent",
  "idempotency-key",
  // Pagewell's drive: a save names its base version; the browser sends the page count.
  "x-pagewell-base-version",
  // Edit by chat (PW9): the assistant's tools on a save.
  "x-pagewell-provenance",
  // A space's visitor (PW10): a random id kept in their browser, and the name they gave.
  "x-pagewell-visitor",
  "x-pagewell-visitor-name",
  "x-pagewell-page-count",
  "if-none-match",
  // A share link's password (PW3).
  "x-pagewell-link-password",
].join(", ");

const EXPOSED_HEADERS = [
  "x-request-id",
  // Pagewell's drive: the version a content response carries, and its ETag (sha256).
  "x-pagewell-version",
  "etag",
  // Whether a share link offers a download (PW3).
  "x-pagewell-allow-download",
].join(", ");

// Pagewell's editor runs on its own origin and calls the drive API directly.
const EDITOR_ORIGINS: Record<string, string> = {
  dev: editorWorkersDevOrigin("dev"),
  stage: editorWorkersDevOrigin("stage"),
  prod: editorWorkersDevOrigin("prod"),
};

const ALLOWED_METHODS = "GET, POST, PUT, PATCH, DELETE, OPTIONS";
const MAX_AGE = "86400";

export function isAllowedOrigin(origin: string | null, env: Env): boolean {
  if (!origin) return false;

  if (LOCALHOST_RE.test(origin)) return true;
  if (VITE_DEV_RE.test(origin)) return true;

  const environment = env.ENVIRONMENT;
  const customDomain = env.CONSOLE_CUSTOM_DOMAIN;

  if (environment === "stage" || environment === "prod") {
    if (customDomain && origin === `https://${customDomain}`) return true;
    if (origin === WORKERS_ORIGINS[environment]) return true;
    if (origin === EDITOR_ORIGINS[environment]) return true;
    return false;
  }

  if (customDomain && origin === `https://${customDomain}`) return true;
  for (const workerOrigin of [...Object.values(WORKERS_ORIGINS), ...Object.values(EDITOR_ORIGINS)]) {
    if (origin === workerOrigin) return true;
  }

  return false;
}

export function handlePreflight(request: Request, env: Env): Response | null {
  if (request.method !== "OPTIONS") return null;
  // MCP and its OAuth endpoints answer any origin, without credentials (mcp-facade).
  if (isOpenCorsPath(new URL(request.url).pathname)) return new Response(null, { status: 204, headers: OPEN_CORS_HEADERS });

  const origin = request.headers.get("origin");
  if (!isAllowedOrigin(origin, env)) {
    return new Response(null, { status: 204 });
  }

  return new Response(null, {
    status: 204,
    headers: {
      "access-control-allow-origin": origin!,
      "access-control-allow-methods": ALLOWED_METHODS,
      "access-control-allow-headers": ALLOWED_HEADERS,
      "access-control-expose-headers": EXPOSED_HEADERS,
      "access-control-max-age": MAX_AGE,
      "access-control-allow-credentials": "true",
      vary: "Origin",
    },
  });
}

export function applyCorsHeaders(response: Response, request: Request, env: Env): Response {
  const origin = request.headers.get("origin");
  if (!isAllowedOrigin(origin, env)) return response;
  // A facade that set its own CORS policy (MCP's open one) keeps it.
  if (response.headers.has("access-control-allow-origin")) return response;

  const headers = new Headers(response.headers);
  headers.set("access-control-allow-origin", origin!);
  headers.set("access-control-allow-credentials", "true");
  headers.set("access-control-expose-headers", EXPOSED_HEADERS);
  headers.set("vary", "Origin");

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
