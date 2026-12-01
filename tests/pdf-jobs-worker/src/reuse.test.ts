// PW-99: an org's jobs reuse one warm container instance (never another org's), and a job starts
// at once from its Durable Object, with an alarm only as the watchdog.
import { runnerFor, forwardSignComplete, runnerInstanceName, SIGN_INSTANCE } from "@jobs-worker/runner";
import { JobRunner, WATCHDOG_MS } from "@jobs-worker/dispatch";
import { jobsWorld } from "./harness.js";

function fakeContainers() {
  const names: string[] = [];
  const ns = {
    idFromName: (name: string) => name,
    newUniqueId: () => {
      throw new Error("each job must not get a fresh instance");
    },
    get: (id: string) => ({
      fetch: async () => {
        names.push(id);
        return new Response(new Uint8Array([37, 80, 68, 70]), { headers: { "x-pagewell-outputs": JSON.stringify([{ name: "result.pdf", type: "application/pdf", size: 4 }]), "x-pagewell-pages": "1" } });
      },
    }),
  };
  return { names, ns: ns as unknown as DurableObjectNamespace };
}

describe("one runner instance per organization (PW-99)", () => {
  it("an org's jobs go to its own instance; another org's to another; e-sign to the platform's", async () => {
    const { names, ns } = fakeContainers();
    const runner = runnerFor({ ENVIRONMENT: "test", PDF_RUNNER: ns } as never)!;
    const job = (orgId: string) => ({ orgId, operation: "compress", options: {}, limits: {} });
    await runner.run(job("org-a"), [new Uint8Array([1])]);
    await runner.run(job("org-a"), [new Uint8Array([2])]);
    await runner.run(job("org-b"), [new Uint8Array([3])]);
    const signed = await forwardSignComplete({ ENVIRONMENT: "test", PDF_RUNNER: ns } as never, new Request("http://jobs/run", { method: "POST", headers: { "x-pagewell-run": JSON.stringify({ operation: "sign_complete" }) }, body: new Uint8Array([4]) }));
    expect(signed.status).toBe(200);
    expect(names).toEqual([runnerInstanceName("org-a"), runnerInstanceName("org-a"), runnerInstanceName("org-b"), SIGN_INSTANCE]);
    expect(new Set(names).size).toBe(3);
  });
});

function fakeState() {
  const store = new Map<string, unknown>();
  const pending: Promise<unknown>[] = [];
  const s = {
    alarm: null as number | null,
    pending,
    storage: {
      get: async (k: string) => store.get(k),
      put: async (k: string, v: unknown) => void store.set(k, v),
      deleteAll: async () => void store.clear(),
      setAlarm: async (at: number) => void (s.alarm = at),
      deleteAlarm: async () => void (s.alarm = null),
    },
    waitUntil: (p: Promise<unknown>) => void pending.push(p),
    store,
  };
  return s;
}

describe("a job starts at once (PW-99)", () => {
  it("runs from /start without waiting for an alarm; when it is done, the watchdog is cleared", async () => {
    const w = jobsWorld();
    const state = fakeState();
    const runner = new JobRunner(state as never, w.env as never);
    const before = Date.now();
    const res = await runner.fetch(new Request("https://job-runner/start", { method: "POST", body: JSON.stringify({ orgId: "00000000-0000-4000-8000-000000000001", jobId: "00000000-0000-4000-8000-0000000000aa" }) }));
    expect(res.status).toBe(202);
    // The watchdog is set a minute out, and the run is already under way.
    expect(state.alarm).toBeGreaterThanOrEqual(before + WATCHDOG_MS);
    expect(state.pending).toHaveLength(1);
    await Promise.all(state.pending);
    // No such job: the run skips it, and nothing is left behind.
    expect(state.store.size).toBe(0);
    expect(state.alarm).toBeNull();
  });

  it("the watchdog does not start a second run while the first is going", async () => {
    const w = jobsWorld();
    const state = fakeState();
    const runner = new JobRunner(state as never, w.env as never);
    await runner.fetch(new Request("https://job-runner/start", { method: "POST", body: JSON.stringify({ orgId: "00000000-0000-4000-8000-000000000001", jobId: "00000000-0000-4000-8000-0000000000bb" }) }));
    const t = Date.now();
    await runner.alarm(); // while the first run is in flight
    expect(state.alarm).toBeGreaterThanOrEqual(t + WATCHDOG_MS);
    await Promise.all(state.pending);
    expect(state.store.size).toBe(0);
  });
});
