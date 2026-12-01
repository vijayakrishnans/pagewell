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
  // One instance per organization (runner.ts, PW-99): its next job within half a minute skips the
  // container start. An instance with a request in flight never expires. Per job (PW-62), a long
  // wait used up max_instances; per org, instances are bounded by the orgs running jobs at once.
  sleepAfter = "30s";
  enableInternet = false;

  constructor(ctx: ConstructorParameters<typeof Container<RunnerEnv>>[0], env: RunnerEnv) {
    super(ctx, env);
    const vars: Record<string, string> = {};
    if (env.SIGN_P12_B64) vars.SIGN_P12_B64 = env.SIGN_P12_B64;
    if (env.SIGN_P12_PASSWORD) vars.SIGN_P12_PASSWORD = env.SIGN_P12_PASSWORD;
    this.envVars = vars;
  }
}
