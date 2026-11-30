// The pdf-runner container (PW4, W4): one Cloudflare Container per job, behind this Durable
// Object class. The image is containers/pdf-runner, built and tested by the pdf-runner workflow
// and pinned in runner/runner-image.pin.json; the deploy loads it and pushes it to Cloudflare.
//
// The container has no network (enableInternet false): its inputs arrive in the request body and
// its outputs leave in the response. The only secrets it holds are the platform's signing ID
// (Worker secrets SIGN_P12_B64 / SIGN_P12_PASSWORD), used by sign_complete. When they are not
// set, every other operation still runs and sign_complete answers that no signing ID exists.
import { Container } from "@cloudflare/containers";

export interface RunnerEnv {
  SIGN_P12_B64?: string;
  SIGN_P12_PASSWORD?: string;
}

export class PdfRunner extends Container<RunnerEnv> {
  defaultPort = 8080;
  // The runner's own readiness route; any answer means the server is listening.
  pingEndpoint = "localhost/health";
  // Each job uses its own instance (runner.ts), so nothing is shared, and an instance with a
  // request in flight never expires: stop ten seconds after the job's one request ends. A longer
  // wait kept finished instances alive and used up max_instances, so back-to-back jobs failed
  // with runner_unavailable on stage (PW-62).
  sleepAfter = "10s";
  enableInternet = false;

  constructor(ctx: ConstructorParameters<typeof Container<RunnerEnv>>[0], env: RunnerEnv) {
    super(ctx, env);
    const vars: Record<string, string> = {};
    if (env.SIGN_P12_B64) vars.SIGN_P12_B64 = env.SIGN_P12_B64;
    if (env.SIGN_P12_PASSWORD) vars.SIGN_P12_PASSWORD = env.SIGN_P12_PASSWORD;
    this.envVars = vars;
  }
}
