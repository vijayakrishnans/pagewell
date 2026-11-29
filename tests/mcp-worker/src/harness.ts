// mcp-worker over the REAL files-, review-, sign- and pdf-jobs-worker routers: one SQLite engine
// with every migration, one in-memory R2, the real policy engine. identity-worker is a fake that
// knows the API keys set in `keys`; OAuth principals come through the route's resolveOAuth seam.
import { route as filesRoute } from "@files-worker/router";
import { route as reviewRoute } from "@review-worker/router";
import { route as signRoute } from "@sign-worker/router";
import { route as mcpRoute, type RouteDeps } from "@mcp-worker/router";
import type { Principal } from "@mcp-worker/auth";
import type { Env as McpEnv } from "@mcp-worker/env";
import { fixturePdf, world as filesWorld, type World as FilesWorld } from "../../files-worker/src/harness.js";
import { reviewWorld } from "../../review-worker/src/harness.js";
import { signWorld } from "../../sign-worker/src/harness.js";
import { jobsWorld, type JobsWorld } from "../../pdf-jobs-worker/src/harness.js";

export { fixturePdf };

export interface McpWorld {
  files: FilesWorld;
  jobs: JobsWorld;
  env: McpEnv;
  /** API key → the actor identity-worker resolves it to. */
  keys: Map<string, { actorType: string; actorId: string; orgId?: string; email?: string }>;
  /** OAuth token → principal (PW-36 issues these; here they are set by hand). */
  oauth: Map<string, Principal>;
  /** One JSON-RPC request; returns the HTTP response. */
  post(token: string | null, message: unknown, headers?: Record<string, string>): Promise<Response>;
  /** Any request to mcp-worker (OAuth endpoints, the console's consent routes). */
  raw(method: string, path: string, init?: { headers?: Record<string, string>; body?: string; user?: string; email?: string }): Promise<Response>;
  /** tools/call, returning the result object (content, structuredContent, isError). */
  call(token: string, name: string, args?: Record<string, unknown>): Promise<{ content: Array<{ text: string }>; structuredContent: Record<string, any>; isError?: boolean }>; // eslint-disable-line @typescript-eslint/no-explicit-any
}

export function mcpWorld(opts: { realOAuth?: boolean } = {}): McpWorld {
  const files = filesWorld();
  const review = reviewWorld(files);
  const sign = signWorld(files);
  const jobs = jobsWorld({}, { files });
  const keys: McpWorld["keys"] = new Map();
  const oauth: McpWorld["oauth"] = new Map();
  const req = (input: string | Request, init?: RequestInit) => (input instanceof Request ? input : new Request(input, init));
  const env: McpEnv = {
    ENVIRONMENT: "test",
    PUBLIC_URL: "https://api.example.com",
    CONSOLE_URL: "https://console.example.com",
    PLATFORM_DB: files.env.PLATFORM_DB!,
    IDENTITY_WORKER: {
      async fetch(input: string | Request, init?: RequestInit) {
        const token = req(input, init).headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
        const actor = keys.get(token);
        return actor ? Response.json({ data: { actor } }) : Response.json({ error: { code: "unauthenticated" } }, { status: 401 });
      },
    } as unknown as Fetcher,
    FILES_WORKER: { fetch: (i: string | Request, n?: RequestInit) => filesRoute(req(i, n), files.env, files.now) } as unknown as Fetcher,
    REVIEW_WORKER: { fetch: (i: string | Request, n?: RequestInit) => reviewRoute(req(i, n), review.env, files.now) } as unknown as Fetcher,
    SIGN_WORKER: { fetch: (i: string | Request, n?: RequestInit) => signRoute(req(i, n), sign.env, files.now) } as unknown as Fetcher,
    JOBS_WORKER: jobs.fetcher,
    MEMBERSHIP_WORKER: files.env.MEMBERSHIP_WORKER!,
    POLICY_WORKER: files.env.POLICY_WORKER!,
  };
  // With realOAuth, access tokens are mcp-worker's own (oauth.ts, from D1); else the `oauth` map.
  const deps: RouteDeps = opts.realOAuth ? {} : { resolveOAuth: async (token) => oauth.get(token) ?? null };
  let seq = 0;
  const w: McpWorld = {
    files,
    jobs,
    env,
    keys,
    oauth,
    post(token, message, headers = {}) {
      const h: Record<string, string> = { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers };
      if (token) h.authorization = `Bearer ${token}`;
      return mcpRoute(new Request("http://mcp/mcp", { method: "POST", headers: h, body: typeof message === "string" ? message : JSON.stringify(message) }), env, files.now, deps);
    },
    raw(method, path, init = {}) {
      const h: Record<string, string> = { ...(init.headers ?? {}) };
      if (init.user) {
        h["x-actor-subject-id"] = init.user;
        h["x-actor-subject-type"] = "user";
        if (init.email) h["x-actor-email"] = init.email;
      }
      return mcpRoute(new Request(`http://mcp${path}`, { method, headers: h, body: init.body ?? null, redirect: "manual" }), env, files.now, deps);
    },
    async call(token, name, args = {}) {
      const res = await w.post(token, { jsonrpc: "2.0", id: ++seq, method: "tools/call", params: { name, arguments: args } });
      const body = (await res.json()) as { result?: never; error?: { message: string } };
      if (!body.result) throw new Error(`tools/call ${name} failed: ${body.error?.message ?? res.status}`);
      return body.result;
    },
  };
  return w;
}
