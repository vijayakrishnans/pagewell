import type { Principal } from "./auth.js";
import type { Env } from "./env.js";

// The platform, as the session's principal. Every tool goes to the worker that owns the data
// (files, review, sign, jobs) with the principal's actor headers, so the drive's roles, grants,
// quotas and audit apply exactly as they do in the console. MCP adds no access of its own.

export class PlatformError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

export type Service = "files" | "review" | "sign" | "jobs" | "ai";

const BINDING: Record<Service, keyof Env> = { files: "FILES_WORKER", review: "REVIEW_WORKER", sign: "SIGN_WORKER", jobs: "JOBS_WORKER", ai: "AI_WORKER" };

export interface Platform {
  json<T = Record<string, unknown>>(service: Service, method: string, path: string, body?: unknown, extra?: Record<string, string>): Promise<T>;
}

export function platformFor(env: Env, principal: Principal, requestId: string): Platform {
  return {
    async json(service, method, path, body, extra = {}) {
      const fetcher = env[BINDING[service]] as Fetcher | undefined;
      if (!fetcher) throw new PlatformError(503, "unavailable", `The ${service} service is not available`);
      const headers = new Headers({
        "x-request-id": requestId,
        "x-actor-subject-id": principal.subjectId,
        "x-actor-subject-type": principal.subjectType,
        ...extra,
      });
      if (principal.email) headers.set("x-actor-email", principal.email);
      if (body !== undefined) headers.set("content-type", "application/json");
      let res: Response;
      try {
        res = await fetcher.fetch(`https://${service}.internal/v1/organizations/${principal.orgPublic}${path}`, {
          method,
          headers,
          ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        });
      } catch {
        throw new PlatformError(503, "unavailable", `The ${service} service is not available`);
      }
      let parsed: { data?: unknown; error?: { code?: string; message?: string; details?: Record<string, unknown> } } = {};
      try {
        parsed = (await res.json()) as typeof parsed;
      } catch {
        /* not JSON */
      }
      if (!res.ok) {
        // Another org's id, a missing one and one the principal may not see are the same not_found.
        if (res.status === 404) throw new PlatformError(404, "not_found", "Not found, or not visible to you");
        throw new PlatformError(res.status, parsed.error?.code ?? "error", parsed.error?.message ?? `The ${service} service answered ${res.status}`, parsed.error?.details ?? {});
      }
      // Most routes wrap their answer in {data}; a stored file (a version's text) is the JSON itself.
      return (parsed.data ?? parsed) as never;
    },
  };
}
