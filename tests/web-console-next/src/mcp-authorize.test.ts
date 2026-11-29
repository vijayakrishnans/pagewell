import { isConsentPath, pickAuthorizeParams, saveReturnTo, takeReturnTo } from "@web-console-next/lib/mcp-authorize";
import { resolvePostAuthDestination } from "@web-console-next/lib/last-org";

// Connecting an MCP client (PW7): the consent page keeps only the OAuth parameters, and a
// person who had to sign in first comes back to it, and only to it.

class MemoryStorage {
  private m = new Map<string, string>();
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, v);
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
}

describe("mcp-authorize", () => {
  beforeEach(() => {
    (globalThis as { sessionStorage?: unknown }).sessionStorage = new MemoryStorage();
  });
  afterAll(() => {
    delete (globalThis as { sessionStorage?: unknown }).sessionStorage;
  });

  it("keeps only the OAuth parameters", () => {
    expect(pickAuthorizeParams("?client_id=mcc_1&redirect_uri=http%3A%2F%2Flocalhost%2Fcb&state=x&code_challenge=c&code_challenge_method=S256&response_type=code&evil=1&scope=pagewell&resource=r")).toEqual({
      client_id: "mcc_1",
      redirect_uri: "http://localhost/cb",
      state: "x",
      code_challenge: "c",
      code_challenge_method: "S256",
      response_type: "code",
      scope: "pagewell",
      resource: "r",
    });
  });

  it("remembers only the consent page, once", () => {
    expect(isConsentPath("/mcp/authorize?client_id=mcc_1")).toBe(true);
    for (const p of ["https://evil.example/mcp/authorize?x", "//evil.example/mcp/authorize?x", "/mcp/authorize", "/orgs/a/drive?x", "/mcp/authorize?x#y"]) expect(isConsentPath(p)).toBe(false);
    saveReturnTo("https://evil.example/");
    expect(takeReturnTo()).toBeNull();
    saveReturnTo("/mcp/authorize?client_id=mcc_1&state=s");
    expect(takeReturnTo()).toBe("/mcp/authorize?client_id=mcc_1&state=s");
    expect(takeReturnTo()).toBeNull();
  });

  it("sends a person who signed in for an MCP client back to the consent page", async () => {
    saveReturnTo("/mcp/authorize?client_id=mcc_1");
    const client = { auth: { getProfile: async () => ({ user: { lastOrgSlug: "acme" } }) }, organizations: { list: async () => ({ organizations: [] }) } };
    expect(await resolvePostAuthDestination(client as never)).toBe("/mcp/authorize?client_id=mcc_1");
    expect(await resolvePostAuthDestination(client as never)).toBe("/orgs/acme/drive");
  });
});
