import type { Env } from "./env.js";

// The pdf-runner container's one route, POST /run: the inputs go in the body, the outputs come
// back in the response (containers/pdf-runner/server.mjs). Reached through the Containers
// binding once it exists (WAITING W4), or over HTTP at RUNNER_URL for local and test runs.

export interface RunnerOutput {
  name: string;
  type: string;
  bytes: Uint8Array;
}

export class RunnerError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    /** Worth another attempt: the runner was unreachable or failed, not the job's own fault. */
    readonly transient: boolean,
  ) {
    super(message);
  }
}

export interface Runner {
  run(job: { orgId: string; operation: string; options: Record<string, unknown>; limits: Record<string, number> }, inputs: Uint8Array[]): Promise<{ outputs: RunnerOutput[]; pages: number | null }>;
}

export function runnerAvailable(env: Env): boolean {
  return Boolean(env.PDF_RUNNER || env.RUNNER_URL);
}

/** The container instance an org's jobs use (PW-99): one per org, so its next job finds it warm. */
export const runnerInstanceName = (orgId: string) => `org:${orgId}`;

/** e-sign completion's instance: one for the platform, apart from every org's. */
export const SIGN_INSTANCE = "sign";

function target(env: Env): ((request: Request, instance: string) => Promise<Response>) | null {
  if (env.PDF_RUNNER) {
    // One instance per organization (PW-99): an org's back-to-back jobs skip the container start,
    // and no two orgs share one. Each job still gets its own directory, removed after (server.mjs),
    // and the container has no network. The Container class sleeps it after use.
    const ns = env.PDF_RUNNER;
    return (request, instance) => ns.get(ns.idFromName(instance)).fetch(request);
  }
  if (env.RUNNER_URL && /^https?:\/\/[^\s]+$/.test(env.RUNNER_URL)) return (request) => fetch(request);
  return null;
}

export function runnerFor(env: Env): Runner | null {
  const send = target(env);
  if (!send) return null;
  const base = env.PDF_RUNNER ? "http://pdf-runner" : env.RUNNER_URL!.replace(/\/$/, "");
  return {
    async run(job, inputs) {
      const total = inputs.reduce((n, b) => n + b.byteLength, 0);
      const body = new Uint8Array(total);
      let at = 0;
      for (const b of inputs) {
        body.set(b, at);
        at += b.byteLength;
      }
      let res: Response;
      try {
        res = await send(
          new Request(`${base}/run`, {
            method: "POST",
            headers: { "x-pagewell-run": JSON.stringify({ operation: job.operation, options: job.options, limits: job.limits, inputs: inputs.map((b) => b.byteLength) }), "content-length": String(total) },
            body,
          }),
          runnerInstanceName(job.orgId),
        );
      } catch {
        throw new RunnerError(503, "runner_unavailable", "The PDF runner could not be reached", true);
      }
      if (!res.ok) {
        let code = "runner_failed";
        let message = `The PDF runner answered ${res.status}`;
        try {
          const b = (await res.json()) as { error?: { code?: string; message?: string } };
          code = b.error?.code ?? code;
          message = b.error?.message ?? message;
        } catch {
          /* not JSON */
        }
        throw new RunnerError(res.status, code, message, res.status >= 500);
      }
      const manifest = JSON.parse(res.headers.get("x-pagewell-outputs") ?? "[]") as Array<{ name: string; type: string; size: number }>;
      const bytes = new Uint8Array(await res.arrayBuffer());
      let offset = 0;
      const outputs = manifest.map((o) => {
        const slice = bytes.subarray(offset, offset + o.size);
        offset += o.size;
        return { name: o.name, type: o.type, bytes: slice };
      });
      if (offset !== bytes.byteLength) throw new RunnerError(502, "runner_failed", "The runner's outputs did not add up", true);
      const pages = Number(res.headers.get("x-pagewell-pages"));
      return { outputs, pages: Number.isFinite(pages) && pages > 0 ? pages : null };
    },
  };
}

/**
 * e-sign completion (PW6): sign-worker's request, passed to the runner's /run as it came (the
 * x-pagewell-run header and the inputs back to back), and the runner's answer passed back. Only
 * sign_complete goes this way; only sign-worker reaches it (a service binding: this Worker has
 * no public route, and api-edge forwards only /v1/organizations/{org}/jobs…).
 */
export async function forwardSignComplete(env: Env, request: Request): Promise<Response> {
  const json = (status: number, code: string, message: string) => Response.json({ error: { code, message } }, { status });
  let header: { operation?: unknown };
  try {
    header = JSON.parse(request.headers.get("x-pagewell-run") ?? "") as { operation?: unknown };
  } catch {
    return json(400, "bad_request", "x-pagewell-run must be JSON");
  }
  if (header.operation !== "sign_complete") return json(400, "bad_request", "only sign_complete goes this way");
  const send = target(env);
  if (!send) return json(503, "runner_unavailable", "Heavy jobs are not available here yet");
  const base = env.PDF_RUNNER ? "http://pdf-runner" : env.RUNNER_URL!.replace(/\/$/, "");
  const body = await request.arrayBuffer();
  try {
    const res = await send(new Request(`${base}/run`, { method: "POST", headers: { "x-pagewell-run": request.headers.get("x-pagewell-run")!, "content-length": String(body.byteLength) }, body }), SIGN_INSTANCE);
    const headers = new Headers({ "content-type": res.headers.get("content-type") ?? "application/octet-stream" });
    for (const h of ["x-pagewell-outputs", "x-pagewell-pages"]) {
      const v = res.headers.get(h);
      if (v) headers.set(h, v);
    }
    return new Response(res.body, { status: res.status, headers });
  } catch {
    return json(503, "runner_unavailable", "The PDF runner could not be reached");
  }
}
