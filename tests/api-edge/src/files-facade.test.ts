import { isFilesRoute, handleFilesRoute, isShareLinkRoute, handleShareLinkRoute } from "@api-edge/files-facade";
import { isAllowedOrigin } from "@api-edge/cors";
import { isSoloSuppressed } from "@api-edge/solo-mode";

interface FetchCall {
  url: string;
  init: RequestInit;
}

function createFakeFetcher(
  response: Response = Response.json({ data: {}, meta: { requestId: "req_test", cursor: null } }),
): { fetcher: Fetcher; calls: FetchCall[] } {
  const calls: FetchCall[] = [];
  const fetcher = {
    fetch(input: string | Request | URL, init?: RequestInit): Promise<Response> {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      calls.push({ url, init: init ?? {} });
      return Promise.resolve(response.clone());
    },
    connect() {
      throw new Error("not implemented");
    },
  } as unknown as Fetcher;
  return { fetcher, calls };
}

function createThrowingFetcher(): Fetcher {
  return {
    fetch(): Promise<Response> {
      return Promise.reject(new Error("network error"));
    },
    connect() {
      throw new Error("not implemented");
    },
  } as unknown as Fetcher;
}

function createSessionFetcher(userId: string): { fetcher: Fetcher; calls: FetchCall[] } {
  const calls: FetchCall[] = [];
  const fetcher = {
    fetch(input: string | Request | URL, init?: RequestInit): Promise<Response> {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      calls.push({ url, init: init ?? {} });
      if (url.includes("/v1/auth/resolve")) {
        return Promise.resolve(
          Response.json({
            data: { actor: { actorType: "user", actorId: userId, email: "user@test.com" }, session: { id: "ses_abc", expiresAt: "2026-12-01T00:00:00Z", createdAt: "2026-01-01T00:00:00Z" }, user: { id: userId, email: "user@test.com", displayName: "Test" } },
            meta: { requestId: "req_inner", cursor: null },
          }),
        );
      }
      return Promise.resolve(Response.json({ data: {}, meta: { requestId: "req_test", cursor: null } }));
    },
    connect() {
      throw new Error("not implemented");
    },
  } as unknown as Fetcher;
  return { fetcher, calls };
}

// Pagewell's drive facade (PW-12): /v1/organizations/{org}/folders|documents|
// uploads|trash|quota → FILES_WORKER, with the actor resolved at the edge and
// bodies streamed both ways.

const ORG = "org_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const env = (files: Fetcher, identity: Fetcher) => ({ IDENTITY_WORKER: identity, FILES_WORKER: files, ENVIRONMENT: "test" });

describe("api-edge files facade", () => {
  it.each([
    `/v1/organizations/${ORG}/folders`,
    `/v1/organizations/${ORG}/folders/fld_1`,
    `/v1/organizations/${ORG}/documents`,
    `/v1/organizations/${ORG}/documents/doc_1/versions/2/restore`,
    `/v1/organizations/${ORG}/documents/doc_1/content`,
    `/v1/organizations/${ORG}/uploads/upl_1/parts/3`,
    `/v1/organizations/${ORG}/trash`,
    `/v1/organizations/${ORG}/quota`,
    `/v1/organizations/${ORG}/guests`,
    `/v1/organizations/${ORG}/guests/gst_1`,
    `/v1/organizations/${ORG}/folders/fld_1/grants`,
    `/v1/organizations/${ORG}/documents/doc_1/links/lnk_1`,
    `/v1/organizations/${ORG}/documents/doc_1/activity`,
    "/v1/me/shared",
  ])("routes %s to the drive", (path) => {
    expect(isFilesRoute(path)).toBe(true);
  });

  it.each([`/v1/organizations/${ORG}`, `/v1/organizations/${ORG}/projects`, `/v1/organizations/${ORG}/members`, "/v1/auth/resolve", `/v1/organizations/${ORG}/documentsx`])(
    "leaves %s alone",
    (path) => {
      expect(isFilesRoute(path)).toBe(false);
    },
  );

  it("is not hidden by the Solo profile", () => {
    expect(isSoloSuppressed(`/v1/organizations/${ORG}/documents`, "GET")).toBe(false);
  });

  it("streams an upload to FILES_WORKER with the actor and the drive's headers, never the bearer token", async () => {
    const { fetcher: identity } = createSessionFetcher("usr_abc123");
    const { fetcher: files, calls } = createFakeFetcher(Response.json({ data: { document: { id: "doc_1" } } }, { status: 201 }));
    const pdf = new TextEncoder().encode("%PDF-1.7 generated");
    const path = `/v1/organizations/${ORG}/documents/doc_1/versions`;
    const res = await handleFilesRoute(
      new Request(`https://api.example.com${path}?x=1`, {
        method: "POST",
        headers: {
          authorization: "Bearer sps_ses_secret.token",
          "content-type": "application/pdf",
          "x-pagewell-base-version": "3",
          "x-pagewell-page-count": "2",
          "x-not-forwarded": "1",
        },
        body: pdf,
      }),
      env(files, identity),
      "req_test",
      path,
    );
    expect(res.status).toBe(201);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(`https://files.internal${path}?x=1`);
    const forwarded = new Headers(calls[0]!.init.headers as HeadersInit);
    expect(forwarded.get("x-actor-subject-id")).toBe("usr_abc123");
    expect(forwarded.get("x-pagewell-base-version")).toBe("3");
    expect(forwarded.get("x-pagewell-page-count")).toBe("2");
    expect(forwarded.get("content-type")).toBe("application/pdf");
    expect(forwarded.get("authorization")).toBeNull();
    expect(forwarded.get("x-not-forwarded")).toBeNull();
    expect(new Uint8Array(await new Response(calls[0]!.init.body as BodyInit).arrayBuffer())).toEqual(pdf);
  });

  it("passes a content response through untouched, headers included", async () => {
    const { fetcher: identity } = createSessionFetcher("usr_abc123");
    const pdf = new TextEncoder().encode("%PDF-1.7 generated");
    const { fetcher: files, calls } = createFakeFetcher(
      new Response(pdf, { status: 200, headers: { "content-type": "application/pdf", etag: '"abc"', "x-pagewell-version": "2" } }),
    );
    const path = `/v1/organizations/${ORG}/documents/doc_1/content`;
    const res = await handleFilesRoute(
      new Request(`https://api.example.com${path}`, { headers: { authorization: "Bearer sps_ses_abc.secret", "if-none-match": '"old"' } }),
      env(files, identity),
      "req_test",
      path,
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("x-pagewell-version")).toBe("2");
    expect(res.headers.get("etag")).toBe('"abc"');
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(pdf);
    expect(new Headers(calls[0]!.init.headers as HeadersInit).get("if-none-match")).toBe('"old"');
    expect(calls[0]!.init.body).toBeUndefined();
  });

  it("refuses an unknown method and answers 503 when the drive is not bound", async () => {
    const { fetcher: identity } = createSessionFetcher("usr_abc123");
    const path = `/v1/organizations/${ORG}/folders`;
    const odd = await handleFilesRoute(new Request(`https://api.example.com${path}`, { method: "OPTIONS" }), env(createThrowingFetcher(), identity), "req", path);
    expect(odd.status).toBe(405);
    const unbound = await handleFilesRoute(
      new Request(`https://api.example.com${path}`, { headers: { authorization: "Bearer sps_ses_abc.secret" } }),
      { IDENTITY_WORKER: identity, ENVIRONMENT: "test" },
      "req",
      path,
    );
    expect(unbound.status).toBe(503);
    const down = await handleFilesRoute(
      new Request(`https://api.example.com${path}`, { headers: { authorization: "Bearer sps_ses_abc.secret" } }),
      env(createThrowingFetcher(), identity),
      "req",
      path,
    );
    expect(down.status).toBe(503);
  });

  it("lets Pagewell's editor origin call the API on stage and prod, and no other editor's", () => {
    const stage = { ENVIRONMENT: "stage" } as never;
    expect(isAllowedOrigin("https://pagewell-editor-web-stage.vijayakrishnan12994.workers.dev", stage)).toBe(true);
    expect(isAllowedOrigin("https://pagewell-editor-web-prod.vijayakrishnan12994.workers.dev", stage)).toBe(false);
    expect(isAllowedOrigin("https://pagewell-editor-web-stage.evil.workers.dev", stage)).toBe(false);
  });

  it("forwards the signed-in person's email, which guest grants match", async () => {
    const { fetcher: identity } = createSessionFetcher("usr_abc123");
    const { fetcher: files, calls } = createFakeFetcher();
    const path = "/v1/me/shared";
    const res = await handleFilesRoute(new Request(`https://api.example.com${path}`, { headers: { authorization: "Bearer sps_ses_abc.secret" } }), env(files, identity), "req", path);
    expect(res.status).toBe(200);
    expect(calls[0]!.url).toBe("https://files.internal/v1/me/shared");
    expect(new Headers(calls[0]!.init.headers as HeadersInit).get("x-actor-email")).toBe("user@test.com");
  });
});

describe("api-edge share links", () => {
  const TOKEN = "A".repeat(43);

  it.each([`/v1/l/${TOKEN}`, `/v1/l/${TOKEN}/content`])("routes %s as a public share link", (path) => {
    expect(isShareLinkRoute(path)).toBe(true);
    expect(isFilesRoute(path)).toBe(false);
  });

  it.each(["/v1/l/short", `/v1/l/${TOKEN}/other`, `/v1/l/${TOKEN}/content/x`, "/v1/l/has.dot.in.it.aaaaaaaaaaaaaaa"])("leaves %s alone", (path) => {
    expect(isShareLinkRoute(path)).toBe(false);
  });

  it("forwards with no session: the password and client hints only, never a bearer token or cookie", async () => {
    const { fetcher: files, calls } = createFakeFetcher(new Response("%PDF-1.7", { status: 200, headers: { "content-type": "application/pdf", "x-pagewell-allow-download": "0" } }));
    const path = `/v1/l/${TOKEN}/content`;
    const res = await handleShareLinkRoute(
      new Request(`https://api.example.com${path}?documentId=doc_1`, {
        headers: { authorization: "Bearer sps_ses_should.not.pass", cookie: "a=b", "x-pagewell-link-password": "correct horse", "cf-connecting-ip": "203.0.113.9", "user-agent": "ua" },
      }),
      { FILES_WORKER: files, ENVIRONMENT: "test" },
      "req",
      path,
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("x-pagewell-allow-download")).toBe("0");
    expect(calls[0]!.url).toBe(`https://files.internal${path}?documentId=doc_1`);
    const forwarded = new Headers(calls[0]!.init.headers as HeadersInit);
    expect(forwarded.get("x-pagewell-link-password")).toBe("correct horse");
    expect(forwarded.get("cf-connecting-ip")).toBe("203.0.113.9");
    expect(forwarded.get("authorization")).toBeNull();
    expect(forwarded.get("cookie")).toBeNull();
    expect(forwarded.get("x-actor-subject-id")).toBeNull();
  });

  it("reads only, and answers 503 when the drive is not bound", async () => {
    const path = `/v1/l/${TOKEN}`;
    const post = await handleShareLinkRoute(new Request(`https://api.example.com${path}`, { method: "POST" }), { FILES_WORKER: createThrowingFetcher(), ENVIRONMENT: "test" }, "req", path);
    expect(post.status).toBe(405);
    const unbound = await handleShareLinkRoute(new Request(`https://api.example.com${path}`), { ENVIRONMENT: "test" }, "req", path);
    expect(unbound.status).toBe(503);
  });
});

// PW-73: a new document or version gets its text extracted for Ask, as the uploader, after the
// response (waitUntil). Editor tokens, failures and other routes start nothing.
describe("text on upload (PW-73)", () => {
  const DOC = "doc_" + "1".repeat(32);
  const post = (path: string) =>
    new Request(`https://api.example.com${path}`, { method: "POST", headers: { authorization: "Bearer sps_ses_secret.token", "content-type": "application/pdf" }, body: new TextEncoder().encode("%PDF-1.7 generated") });
  const ctx = () => {
    const waits: Promise<unknown>[] = [];
    return { waits, ctx: { waitUntil: (p: Promise<unknown>) => void waits.push(p) } };
  };
  const jobsFake = () => {
    const started: Array<{ url: string; actor: string | null; body: unknown }> = [];
    const fetcher = {
      async fetch(input: string | Request, init?: RequestInit) {
        const url = typeof input === "string" ? input : input.url;
        started.push({ url, actor: new Headers(init?.headers).get("x-actor-subject-id"), body: JSON.parse(String(init?.body)) });
        return new Response("{}", { status: 202 });
      },
    } as unknown as Fetcher;
    return { started, fetcher };
  };

  it("an upload starts one stored-text job for its first version, as the uploader; the response is unchanged", async () => {
    const { fetcher: identity } = createSessionFetcher("usr_abc123");
    const { fetcher: files } = createFakeFetcher(Response.json({ data: { document: { id: DOC, currentVersion: 1 } } }, { status: 201 }));
    const jobs = jobsFake();
    const c = ctx();
    const path = `/v1/organizations/${ORG}/documents`;
    const res = await handleFilesRoute(post(path), { ...env(files, identity), JOBS_WORKER: jobs.fetcher }, "req_up", path, c.ctx);
    expect(res.status).toBe(201);
    expect(((await res.json()) as { data: { document: { id: string } } }).data.document.id).toBe(DOC);
    await Promise.all(c.waits);
    expect(jobs.started).toEqual([{ url: `https://jobs.internal/v1/organizations/${ORG}/jobs`, actor: "usr_abc123", body: { operation: "text", documentIds: [DOC], version: 1, options: { store: true } } }]);
  });

  it("a new version starts one for that version", async () => {
    const { fetcher: identity } = createSessionFetcher("usr_abc123");
    const { fetcher: files } = createFakeFetcher(Response.json({ data: { version: { version: 4 } } }, { status: 201 }));
    const jobs = jobsFake();
    const c = ctx();
    const path = `/v1/organizations/${ORG}/documents/${DOC}/versions`;
    await handleFilesRoute(post(path), { ...env(files, identity), JOBS_WORKER: jobs.fetcher }, "req_v", path, c.ctx);
    await Promise.all(c.waits);
    expect(jobs.started.map((s) => (s.body as { version: number }).version)).toEqual([4]);
  });

  it("starts nothing for an editor token: the editor stores its own text", async () => {
    const identity = {
      fetch: () =>
        Promise.resolve(Response.json({ data: { actor: { actorType: "user", actorId: "usr_abc123", email: "user@test.com", scope: { kind: "editor", orgId: ORG, documentId: DOC } } }, meta: { requestId: "r", cursor: null } })),
      connect() {
        throw new Error("not implemented");
      },
    } as unknown as Fetcher;
    const { fetcher: files } = createFakeFetcher(Response.json({ data: { version: { version: 2 } } }, { status: 201 }));
    const jobs = jobsFake();
    const c = ctx();
    const path = `/v1/organizations/${ORG}/documents/${DOC}/versions`;
    const req = new Request(`https://api.example.com${path}`, { method: "POST", headers: { authorization: `Bearer pwe_${"a".repeat(64)}`, "content-type": "application/pdf" }, body: new TextEncoder().encode("%PDF-1.7") });
    expect((await handleFilesRoute(req, { ...env(files, identity), JOBS_WORKER: jobs.fetcher }, "r_ed", path, c.ctx)).status).toBe(201);
    await Promise.all(c.waits);
    expect(jobs.started).toEqual([]);
  });

  it("starts nothing for a refused upload, another route, or without a jobs binding", async () => {
    const { fetcher: identity } = createSessionFetcher("usr_abc123");
    const jobs = jobsFake();
    const c = ctx();
    const refused = createFakeFetcher(Response.json({ error: { code: "quota_exceeded" } }, { status: 402 })).fetcher;
    await handleFilesRoute(post(`/v1/organizations/${ORG}/documents`), { ...env(refused, identity), JOBS_WORKER: jobs.fetcher }, "r1", `/v1/organizations/${ORG}/documents`, c.ctx);
    const folder = createFakeFetcher(Response.json({ data: { folder: { id: "fld_1" } } }, { status: 201 })).fetcher;
    await handleFilesRoute(post(`/v1/organizations/${ORG}/folders`), { ...env(folder, identity), JOBS_WORKER: jobs.fetcher }, "r2", `/v1/organizations/${ORG}/folders`, c.ctx);
    const ok = createFakeFetcher(Response.json({ data: { document: { id: DOC, currentVersion: 1 } } }, { status: 201 })).fetcher;
    await handleFilesRoute(post(`/v1/organizations/${ORG}/documents`), env(ok, identity), "r3", `/v1/organizations/${ORG}/documents`, c.ctx);
    await Promise.all(c.waits);
    expect(jobs.started).toEqual([]);
    expect(c.waits).toHaveLength(0);
  });
});

// PW-74: a sharing change on one document asks its live room to re-check who may stay, now.
describe("room re-check after a sharing change (PW-74)", () => {
  const DOC = "doc_" + "2".repeat(32);
  const reviewFake = () => {
    const calls: Array<{ url: string; actor: string | null }> = [];
    const fetcher = {
      async fetch(input: string | Request, init?: RequestInit) {
        calls.push({ url: typeof input === "string" ? input : input.url, actor: new Headers(init?.headers).get("x-actor-subject-id") });
        return new Response(null, { status: 204 });
      },
    } as unknown as Fetcher;
    return { calls, fetcher };
  };
  const run = async (method: string, path: string, status: number) => {
    const { fetcher: identity } = createSessionFetcher("usr_abc123");
    const { fetcher: files } = createFakeFetcher(new Response(status === 204 ? null : "{}", { status }));
    const review = reviewFake();
    const waits: Promise<unknown>[] = [];
    const req = new Request(`https://api.example.com${path}`, { method, headers: { authorization: "Bearer sps_ses_secret.token", "content-type": "application/json" }, ...(method === "GET" || method === "DELETE" ? {} : { body: "{}" }) });
    const res = await handleFilesRoute(req, { ...env(files, identity), REVIEW_WORKER: review.fetcher }, "req_rc", path, { waitUntil: (p) => void waits.push(p) });
    await Promise.all(waits);
    return { res, calls: review.calls };
  };
  const roomUrl = `https://review.internal/v1/organizations/${ORG}/internal/documents/${DOC}/room/recheck`;

  it.each([
    ["DELETE", `/v1/organizations/${ORG}/documents/${DOC}/grants/grt_1`, 204],
    ["POST", `/v1/organizations/${ORG}/documents/${DOC}/grants`, 201],
    ["PATCH", `/v1/organizations/${ORG}/documents/${DOC}`, 200],
    ["DELETE", `/v1/organizations/${ORG}/documents/${DOC}`, 204],
  ])("%s %s re-checks the document's room as the person who changed it", async (method, path, status) => {
    const { res, calls } = await run(method, path, status);
    expect(res.status).toBe(status);
    expect(calls).toEqual([{ url: roomUrl, actor: "usr_abc123" }]);
  });

  it.each([
    ["GET", `/v1/organizations/${ORG}/documents/${DOC}/grants`, 200],
    ["DELETE", `/v1/organizations/${ORG}/documents/${DOC}/grants/grt_1`, 404],
    ["POST", `/v1/organizations/${ORG}/documents/${DOC}/versions`, 201],
    ["POST", `/v1/organizations/${ORG}/documents`, 201],
  ])("%s %s (%s) leaves the room alone", async (method, path, status) => {
    expect((await run(method, path, status)).calls).toEqual([]);
  });
});
