// Editor tokens at the edge (PW11, risk PW-N): a `pwe_` token reaches only the editor's routes
// for its one document; everything else answers 404, as if it did not exist.
import worker from "@api-edge/index";
import { editorScopeAllows } from "@api-edge/editor-scope";

const ORG = "org_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const OTHER_ORG = "org_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const DOC = "doc_11111111111111111111111111111111";
const OTHER_DOC = "doc_22222222222222222222222222222222";
const scope = { kind: "editor" as const, orgId: ORG, documentId: DOC };
const A = `/v1/organizations/${ORG}`;

describe("editorScopeAllows", () => {
  it.each([
    ["GET", `${A}/documents/${DOC}`],
    ["GET", `${A}/documents/${DOC}/content`],
    ["POST", `${A}/documents/${DOC}/versions`],
    ["PUT", `${A}/documents/${DOC}/versions/3/thumbnail`],
    ["PUT", `${A}/documents/${DOC}/versions/3/text`],
    ["GET", `${A}/documents/${DOC}/versions/3/text`],
    ["GET", `${A}/documents/${DOC}/threads`],
    ["POST", `${A}/documents/${DOC}/threads`],
    ["POST", `${A}/threads/thr_1/comments`],
    ["PATCH", `${A}/threads/thr_1`],
    ["POST", `${A}/documents/${DOC}/room/ticket`],
    ["POST", `${A}/documents`],
    ["POST", `${A}/ask`],
    ["POST", `${A}/agent`],
    ["POST", `${A}/envelopes`],
    ["POST", `${A}/envelopes/env_1/send`],
    ["POST", `${A}/jobs`],
    ["GET", `${A}/jobs/job_1`],
    ["GET", `${A}/jobs/job_1/files/result.pdf`],
  ])("allows %s %s", (method, path) => {
    expect(editorScopeAllows(scope, method, path)).toBe(true);
  });

  it.each([
    // Another document, another org, the org itself.
    ["GET", `${A}/documents/${OTHER_DOC}`],
    ["GET", `${A}/documents/${OTHER_DOC}/content`],
    ["GET", `/v1/organizations/${OTHER_ORG}/documents/${DOC}`],
    ["GET", `/v1/organizations/${ORG}`],
    ["GET", `/v1/organizations`],
    // Listing, trashing, renaming or resharing the document.
    ["GET", `${A}/documents`],
    ["DELETE", `${A}/documents/${DOC}`],
    ["PATCH", `${A}/documents/${DOC}`],
    ["GET", `${A}/documents/${DOC}/grants`],
    ["POST", `${A}/documents/${DOC}/grants`],
    ["POST", `${A}/documents/${DOC}/links`],
    ["POST", `${A}/documents/${DOC}/versions/2/restore`],
    // The org's people, keys, settings, money, MCP, spaces, audit.
    ["GET", `${A}/members`],
    ["POST", `${A}/api-keys`],
    ["GET", `${A}/billing`],
    ["GET", `${A}/mcp/connections`],
    ["POST", `${A}/spaces`],
    ["GET", `${A}/audit`],
    ["GET", `${A}/envelopes`],
    ["GET", `${A}/jobs`],
    // Identity: no minting from an editor token, no session, no logout, no profile.
    ["POST", "/v1/auth/editor-tokens"],
    ["GET", "/v1/auth/session"],
    ["GET", "/v1/auth/profile"],
    // Tricks.
    ["GET", `${A}/documents/${DOC}/../${OTHER_DOC}`],
    ["GET", `${A}/documents/${DOC}%2f..%2f${OTHER_DOC}`],
    ["GET", `${A}/documents/${DOC}x`],
    ["GET", `${A}x/documents/${DOC}`],
  ])("refuses %s %s", (method, path) => {
    expect(editorScopeAllows(scope, method, path)).toBe(false);
  });
});

describe("worker.fetch with an editor token", () => {
  const editorToken = `pwe_${"a".repeat(64)}`;
  const calls: string[] = [];
  const identity = (resolved: unknown, status = 200) =>
    ({
      fetch(input: string | Request | URL): Promise<Response> {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        calls.push(url);
        return Promise.resolve(Response.json({ data: resolved, meta: { requestId: "req_inner", cursor: null } }, { status }));
      },
      connect() {
        throw new Error("not implemented");
      },
    }) as unknown as Fetcher;
  const files = {
    fetch(): Promise<Response> {
      return Promise.resolve(Response.json({ data: { document: { id: DOC } }, meta: { requestId: "req_files", cursor: null } }));
    },
    connect() {
      throw new Error("not implemented");
    },
  } as unknown as Fetcher;
  const user = { actorType: "user", actorId: "usr_1", email: "user@example.com" };
  const req = (path: string, method = "GET") =>
    new Request(`https://api.example.com${path}`, { method, headers: { authorization: `Bearer ${editorToken}` } });

  beforeEach(() => {
    calls.length = 0;
  });

  it("reaches its document", async () => {
    const env = { IDENTITY_WORKER: identity({ actor: { ...user, scope } }), FILES_WORKER: files, ENVIRONMENT: "test" };
    const res = await worker.fetch(req(`${A}/documents/${DOC}`), env as never);
    expect(res.status).toBe(200);
  });

  it("gets 404 on another document and on the org's members, without reaching a worker beyond identity", async () => {
    const env = { IDENTITY_WORKER: identity({ actor: { ...user, scope } }), FILES_WORKER: files, ENVIRONMENT: "test" };
    for (const path of [`${A}/documents/${OTHER_DOC}`, `${A}/members`, "/v1/auth/editor-tokens"]) {
      const res = await worker.fetch(req(path, path.endsWith("editor-tokens") ? "POST" : "GET"), env as never);
      expect(res.status).toBe(404);
    }
    expect(calls.every((u) => u.includes("/v1/auth/resolve"))).toBe(true);
  });

  it("is refused (401) when identity resolves it without a scope, never acting with full access", async () => {
    const env = { IDENTITY_WORKER: identity({ actor: user }), FILES_WORKER: files, ENVIRONMENT: "test" };
    const res = await worker.fetch(req(`${A}/documents/${DOC}`), env as never);
    expect(res.status).toBe(401);
  });

  it("is refused (401) when identity does not know it", async () => {
    const env = { IDENTITY_WORKER: identity({}, 401), FILES_WORKER: files, ENVIRONMENT: "test" };
    const res = await worker.fetch(req(`${A}/documents/${DOC}`), env as never);
    expect(res.status).toBe(401);
  });
});
