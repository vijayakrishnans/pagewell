// Edge-side idempotency replay store tests (Task 0095).
//
// Asserts the durable KV-backed replay behaviour added in
// `apps/api-edge/src/idempotency.ts::replayOrExecute`:
//   - cache miss on POST → downstream invoked, response cached
//   - cache hit on POST  → downstream NOT invoked, cached envelope replayed
//   - GET request → never cached, never validated, always passthrough
//   - absent Idempotency-Key on POST → not cached (header is optional)
//   - missing IDEMPOTENCY_KV binding → degrades open (downstream only)
//   - non-text response body → base64-encoded round trip
//   - replay marks response with x-saas-replay-source header
//   - 5xx responses are NOT cached (transient errors)
//   - TTL of 86400 seconds (24h) is set on KV.put
//   - H3: the replay belongs to WHO asked — a caller with no credential, a
//     bad one, or a different identity never reads another's stored response;
//     the same person across a token refresh still does
//
// The credential-less auth doors go through the full facade pipeline
// (handleAuthRoute); the rest drive the helper with a fake identity worker.

import { handleAuthRoute } from "@api-edge/auth-facade";
import { replayOrExecute } from "@api-edge/idempotency";

interface KvPutCall {
  key: string;
  value: string;
  options: { expirationTtl?: number } | undefined;
}

interface FakeKv {
  binding: KVNamespace;
  store: Map<string, string>;
  putCalls: KvPutCall[];
  getCalls: string[];
}

function createFakeKv(seed: Record<string, string> = {}): FakeKv {
  const store = new Map<string, string>(Object.entries(seed));
  const putCalls: KvPutCall[] = [];
  const getCalls: string[] = [];
  const binding = {
    get(key: string, _type?: string): Promise<string | null> {
      getCalls.push(key);
      return Promise.resolve(store.get(key) ?? null);
    },
    put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void> {
      putCalls.push({ key, value, options });
      store.set(key, value);
      return Promise.resolve();
    },
    delete(key: string): Promise<void> {
      store.delete(key);
      return Promise.resolve();
    },
    list(): Promise<{ keys: { name: string }[]; list_complete: true; cacheStatus: null }> {
      return Promise.resolve({
        keys: Array.from(store.keys()).map((name) => ({ name })),
        list_complete: true,
        cacheStatus: null,
      });
    },
  } as unknown as KVNamespace;
  return { binding, store, putCalls, getCalls };
}

interface FetchCall {
  url: string;
  init: RequestInit;
}

function createFakeFetcher(
  responseFactory: () => Response = () =>
    Response.json({
      data: { ok: true },
      meta: { requestId: "req_inner", cursor: null },
    }),
): { fetcher: Fetcher; calls: FetchCall[] } {
  const calls: FetchCall[] = [];
  const fetcher = {
    fetch(input: string | Request | URL, init?: RequestInit): Promise<Response> {
      const url =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;
      calls.push({ url, init: init ?? {} });
      return Promise.resolve(responseFactory());
    },
    connect() {
      throw new Error("not implemented");
    },
  } as unknown as Fetcher;
  return { fetcher, calls };
}

/** Bearer → actor, as identity-worker's /v1/auth/resolve would answer. */
const ACTORS: Record<string, { actorType: string; actorId: string }> = {
  "tok-alice": { actorType: "user", actorId: "usr_alice" },
  "tok-alice-refreshed": { actorType: "user", actorId: "usr_alice" },
  "tok-bob": { actorType: "user", actorId: "usr_bob" },
};

function createFakeIdentity(): { fetcher: Fetcher; resolves: string[] } {
  const resolves: string[] = [];
  const fetcher = {
    fetch(input: string | Request | URL, init?: RequestInit): Promise<Response> {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (!url.includes("/v1/auth/resolve")) {
        throw new Error(`unexpected identity call: ${url}`);
      }
      const auth = new Headers(init?.headers).get("authorization") ?? "";
      const token = auth.replace(/^Bearer /, "");
      resolves.push(token);
      const actor = ACTORS[token];
      if (!actor) return Promise.resolve(new Response("{}", { status: 401 }));
      return Promise.resolve(Response.json({ data: { actor } }));
    },
    connect() {
      throw new Error("not implemented");
    },
  } as unknown as Fetcher;
  return { fetcher, resolves };
}

const VALID_KEY_A = "550e8400-e29b-41d4-a716-446655440000";
const VALID_KEY_B = "11111111-2222-3333-4444-555555555555";

function makePost(key?: string, body: string = '{"email":"u@test.com"}'): Request {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (key) headers["idempotency-key"] = key;
  return new Request("https://api.example.com/v1/auth/login/start", {
    method: "POST",
    headers,
    body,
  });
}

describe("api-edge idempotency replay store (Task 0095)", () => {
  describe("credential-less auth doors (handleAuthRoute)", () => {
    it("login start with a key is never looked up or stored — a retry runs again", async () => {
      const kv = createFakeKv();
      const { fetcher, calls } = createFakeFetcher();
      const env = { IDENTITY_WORKER: fetcher, IDEMPOTENCY_KV: kv.binding, ENVIRONMENT: "test" };

      const first = await handleAuthRoute(makePost(VALID_KEY_A), env, "req_a", "/v1/auth/login/start");
      const second = await handleAuthRoute(makePost(VALID_KEY_A), env, "req_b", "/v1/auth/login/start");

      expect(first.status).toBe(200);
      expect(second.status).toBe(200);
      expect(calls).toHaveLength(2);
      expect(second.headers.get("x-saas-replay-source")).toBeNull();
      expect(kv.getCalls.filter(k => k.startsWith("idem:"))).toHaveLength(0);
      expect(kv.putCalls.filter(c => c.key.startsWith("idem:"))).toHaveLength(0);
    });

    it("absent Idempotency-Key on POST → passthrough, NOT cached", async () => {
      const kv = createFakeKv();
      const { fetcher, calls } = createFakeFetcher();

      const response = await handleAuthRoute(
        makePost(),
        { IDENTITY_WORKER: fetcher, IDEMPOTENCY_KV: kv.binding, ENVIRONMENT: "test" },
        "req_test",
        "/v1/auth/login/start",
      );

      expect(response.status).toBe(200);
      expect(calls).toHaveLength(1);
      expect(kv.putCalls.filter(c => c.key.startsWith("idem:"))).toHaveLength(0);
      expect(kv.getCalls.filter(k => k.startsWith("idem:"))).toHaveLength(0);
    });
  });

  describe("replayOrExecute (authenticated caller)", () => {
    const ORG_PATH = "https://api.example.com/v1/organizations/org_abc/api-keys";

    function makeEnv(kvBinding: KVNamespace | undefined, identity?: Fetcher) {
      return {
        IDEMPOTENCY_KV: kvBinding,
        IDENTITY_WORKER: identity ?? createFakeIdentity().fetcher,
        ENVIRONMENT: "test",
      } as unknown as Parameters<typeof replayOrExecute>[2];
    }

    function orgPost(token: string | null, key: string | null = VALID_KEY_A, url = ORG_PATH): Request {
      const headers: Record<string, string> = { "content-type": "application/json" };
      if (key) headers["idempotency-key"] = key;
      if (token) headers.authorization = `Bearer ${token}`;
      return new Request(url, { method: "POST", headers, body: "{}" });
    }

    function counter(status = 201) {
      const state = { calls: 0 };
      const downstream = () => {
        state.calls += 1;
        return Promise.resolve(
          Response.json({ data: { secret: `sk_${state.calls}` } }, { status }),
        );
      };
      return { state, downstream };
    }

    it("cache miss → downstream called, response stored with TTL=86400", async () => {
      const kv = createFakeKv();
      const { state, downstream } = counter();

      const response = await replayOrExecute(orgPost("tok-alice"), "req_a", makeEnv(kv.binding), "org", downstream);

      expect(response.status).toBe(201);
      expect(state.calls).toBe(1);
      const idemPuts = kv.putCalls.filter(c => c.key.startsWith("idem:"));
      expect(idemPuts).toHaveLength(1);
      expect(idemPuts[0]!.key.startsWith("idem:v2:org_abc:")).toBe(true);
      expect(idemPuts[0]!.options?.expirationTtl).toBe(86400);
    });

    it("same caller + same key → downstream NOT called, replayed with x-saas-replay-source", async () => {
      const kv = createFakeKv();
      const { state, downstream } = counter();
      const env = makeEnv(kv.binding);

      await replayOrExecute(orgPost("tok-alice"), "req_a", env, "org", downstream);
      const second = await replayOrExecute(orgPost("tok-alice"), "req_b", env, "org", downstream);

      expect(state.calls).toBe(1);
      expect(second.headers.get("x-saas-replay-source")).toBe("edge-idempotency");
      expect(await second.json()).toEqual({ data: { secret: "sk_1" } });
    });

    it("same person after a token refresh → still a replay, not a second create", async () => {
      const kv = createFakeKv();
      const { state, downstream } = counter();
      const env = makeEnv(kv.binding);

      await replayOrExecute(orgPost("tok-alice"), "req_a", env, "org", downstream);
      const retry = await replayOrExecute(orgPost("tok-alice-refreshed"), "req_b", env, "org", downstream);

      expect(state.calls).toBe(1);
      expect(retry.headers.get("x-saas-replay-source")).toBe("edge-idempotency");
    });

    it("H3: no credential + a known key → never reads the stored response", async () => {
      const kv = createFakeKv();
      const { state, downstream } = counter();
      const env = makeEnv(kv.binding);

      await replayOrExecute(orgPost("tok-alice"), "req_a", env, "org", downstream);
      const getsBefore = kv.getCalls.filter(k => k.startsWith("idem:")).length;
      const anon = await replayOrExecute(orgPost(null), "req_b", env, "org", downstream);

      // Downstream ran (a real facade answers it 401); nothing replayed or stored.
      expect(state.calls).toBe(2);
      expect(anon.headers.get("x-saas-replay-source")).toBeNull();
      expect(kv.getCalls.filter(k => k.startsWith("idem:")).length).toBe(getsBefore);
      expect(kv.putCalls.filter(c => c.key.startsWith("idem:"))).toHaveLength(1);
    });

    it("H3: a bearer that resolves to no one → never reads the stored response", async () => {
      const kv = createFakeKv();
      const { state, downstream } = counter();
      const env = makeEnv(kv.binding);

      await replayOrExecute(orgPost("tok-alice"), "req_a", env, "org", downstream);
      const forged = await replayOrExecute(orgPost("tok-random-garbage"), "req_b", env, "org", downstream);

      expect(state.calls).toBe(2);
      expect(forged.headers.get("x-saas-replay-source")).toBeNull();
      expect(kv.putCalls.filter(c => c.key.startsWith("idem:"))).toHaveLength(1);
    });

    it("H3: another member, same org + route + key → their own execution, not alice's response", async () => {
      const kv = createFakeKv();
      const { state, downstream } = counter();
      const env = makeEnv(kv.binding);

      await replayOrExecute(orgPost("tok-alice"), "req_a", env, "org", downstream);
      const bob = await replayOrExecute(orgPost("tok-bob"), "req_b", env, "org", downstream);

      expect(state.calls).toBe(2);
      expect(bob.headers.get("x-saas-replay-source")).toBeNull();
      expect(await bob.json()).toEqual({ data: { secret: "sk_2" } });
      const keys = kv.putCalls.filter(c => c.key.startsWith("idem:")).map(c => c.key);
      expect(new Set(keys).size).toBe(2);
    });

    it("the key never carries the subject id in clear", async () => {
      const kv = createFakeKv();
      const { downstream } = counter();

      await replayOrExecute(orgPost("tok-alice"), "req_a", makeEnv(kv.binding), "org", downstream);

      const key = kv.putCalls.find(c => c.key.startsWith("idem:"))!.key;
      expect(key).not.toContain("usr_alice");
      expect(key).not.toContain("tok-alice");
    });

    it("different idempotency keys → cache miss for each, downstream called for both", async () => {
      const kv = createFakeKv();
      const { state, downstream } = counter();
      const env = makeEnv(kv.binding);

      await replayOrExecute(orgPost("tok-alice", VALID_KEY_A), "req_a", env, "org", downstream);
      await replayOrExecute(orgPost("tok-alice", VALID_KEY_B), "req_b", env, "org", downstream);

      expect(state.calls).toBe(2);
      expect([...kv.store.keys()].filter(k => k.startsWith("idem:")).length).toBe(2);
    });

    it("IDEMPOTENCY_KV unbound → degrades open, downstream still called", async () => {
      const { state, downstream } = counter();

      const response = await replayOrExecute(orgPost("tok-alice"), "req_a", makeEnv(undefined), "org", downstream);

      expect(response.status).toBe(201);
      expect(state.calls).toBe(1);
    });

    it("5xx response is NOT cached (transient errors should be retryable)", async () => {
      const kv = createFakeKv();
      const { downstream } = counter(503);

      await replayOrExecute(orgPost("tok-alice"), "req_a", makeEnv(kv.binding), "org", downstream);

      expect(kv.putCalls.filter(c => c.key.startsWith("idem:"))).toHaveLength(0);
    });

    it("4xx response IS cached (stable client errors replay deterministically)", async () => {
      const kv = createFakeKv();
      const { downstream } = counter(400);

      await replayOrExecute(orgPost("tok-alice"), "req_a", makeEnv(kv.binding), "org", downstream);

      expect(kv.putCalls.filter(c => c.key.startsWith("idem:"))).toHaveLength(1);
    });

    it("GET request → downstream invoked once, never touches KV or identity", async () => {
      const kv = createFakeKv();
      const identity = createFakeIdentity();
      let downstreamCalls = 0;
      const get = new Request(ORG_PATH, { method: "GET", headers: { authorization: "Bearer tok-alice" } });

      const response = await replayOrExecute(get, "req_test", makeEnv(kv.binding, identity.fetcher), "org", () => {
        downstreamCalls += 1;
        return Promise.resolve(new Response("ok", { status: 200 }));
      });

      expect(response.status).toBe(200);
      expect(downstreamCalls).toBe(1);
      expect(identity.resolves).toHaveLength(0);
      expect(kv.getCalls.filter(k => k.startsWith("idem:"))).toHaveLength(0);
      expect(kv.putCalls.filter(c => c.key.startsWith("idem:"))).toHaveLength(0);
    });

    it("malformed Idempotency-Key on POST → 400 validation_failed, downstream NOT called", async () => {
      const kv = createFakeKv();
      let downstreamCalls = 0;

      const response = await replayOrExecute(
        orgPost("tok-alice", "a".repeat(256)),
        "req_test",
        makeEnv(kv.binding),
        "org",
        () => {
          downstreamCalls += 1;
          return Promise.resolve(new Response("ok"));
        },
      );

      expect(response.status).toBe(400);
      expect(downstreamCalls).toBe(0);
      expect(kv.getCalls.filter(k => k.startsWith("idem:"))).toHaveLength(0);
    });

    it("KV get failure → degrades to cache-miss, downstream still called once", async () => {
      const failing = {
        get(): Promise<string | null> {
          return Promise.reject(new Error("kv unavailable"));
        },
        put(): Promise<void> {
          return Promise.resolve();
        },
      } as unknown as KVNamespace;
      const { state, downstream } = counter(200);

      const response = await replayOrExecute(orgPost("tok-alice"), "req_test", makeEnv(failing), "org", downstream);

      expect(response.status).toBe(200);
      expect(state.calls).toBe(1);
    });

    it("non-text response body → base64-encoded in envelope, replay round-trips bytes", async () => {
      const kv = createFakeKv();
      const bytes = new Uint8Array([0xff, 0x00, 0x42, 0xab, 0xcd]);
      let downstreamCalls = 0;
      const downstream = () => {
        downstreamCalls += 1;
        return Promise.resolve(
          new Response(bytes, {
            status: 200,
            headers: { "content-type": "application/octet-stream" },
          }),
        );
      };
      const env = makeEnv(kv.binding);

      const first = await replayOrExecute(orgPost("tok-alice"), "req_a", env, "org", downstream);
      expect(first.status).toBe(200);
      expect(downstreamCalls).toBe(1);
      const stored = kv.putCalls.find(c => c.key.startsWith("idem:"))!.value;
      const envelope = JSON.parse(stored) as { bodyEncoding: string; v: number };
      expect(envelope.bodyEncoding).toBe("base64");
      expect(envelope.v).toBe(1);

      const replay = await replayOrExecute(orgPost("tok-alice"), "req_b", env, "org", downstream);
      expect(downstreamCalls).toBe(1);
      const replayBytes = new Uint8Array(await replay.arrayBuffer());
      expect(Array.from(replayBytes)).toEqual(Array.from(bytes));
    });
  });
});
