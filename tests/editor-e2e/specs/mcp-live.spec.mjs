// Connecting an MCP client on a deployed stage (PW7), through the real console in a real browser:
// a scripted OAuth client (as Claude would be) registers and sends the person to /oauth/authorize;
// the browser lands on the console's consent page, the person (signed in) picks the org and
// allows; the client gets its code back, exchanges it with PKCE, and calls tools as the person.
// Then Settings → MCP shows the connected app, and Disconnect stops it.
//
//   EDITOR_URL=https://pagewell-editor-web-stage.<sub>.workers.dev LIVE_DRIVE=1 pnpm e2e specs/mcp-live.spec.mjs
// Tokens and codes stay in this process and the browser; they are never printed.
import { expect, test } from "@playwright/test";
import { createHash, randomBytes } from "node:crypto";

import { fixturePdf } from "../../../apps/editor-web/scripts/fixture.mjs";

const external = process.env.EDITOR_URL || "";
const API = external.replace("pagewell-editor-web-", "pagewell-api-edge-").replace(/\/$/, "");
const CONSOLE = external.replace("pagewell-editor-web-", "pagewell-web-console-next-").replace(/\/$/, "");
const REDIRECT = "http://localhost:8976/callback";

test.skip(!external || process.env.LIVE_DRIVE !== "1", "needs EDITOR_URL and LIVE_DRIVE=1 (a deployed stage)");

async function call(token, method, path, { body, headers = {}, json } = {}) {
  const h = new Headers(headers);
  if (token) h.set("authorization", `Bearer ${token}`);
  if (json !== undefined) {
    h.set("content-type", "application/json");
    body = JSON.stringify(json);
  }
  return fetch(API + path, { method, headers: h, body, redirect: "manual" });
}
const data = async (res) => (await res.json()).data;

async function signIn() {
  const run = Date.now().toString(36);
  const s = await data(await call(null, "POST", "/v1/auth/login/start", { json: { email: `pw-e2e-mcp-${run}@example.com` } }));
  expect(s.delivery.mode, "this environment must return login codes inline").toBe("local_debug");
  const done = await data(await call(null, "POST", "/v1/auth/login/complete", { json: { challengeId: s.challengeId, code: s.delivery.code } }));
  const created = await data(await call(done.token, "POST", "/v1/organizations", { json: { name: "Mcp Live", slug: `mcp-live-${run}` } }));
  return { token: done.token, orgId: created.organization.id, orgSlug: created.organization.slug, run };
}

let rpc = 0;
const mcp = async (bearer, method, params) => {
  const res = await call(bearer, "POST", "/mcp", { json: { jsonrpc: "2.0", id: ++rpc, method, ...(params ? { params } : {}) }, headers: { accept: "application/json, text/event-stream" } });
  return { status: res.status, body: res.status === 200 ? await res.json() : null };
};

test("an MCP client connects through the console's consent page, calls tools as the person, and Disconnect stops it", async ({ page }) => {
  const { token, orgId, orgSlug, run } = await signIn();
  const up = await call(token, "POST", `/v1/organizations/${orgId}/documents?name=${encodeURIComponent(`Invoice Acme ${run}.pdf`)}`, { body: fixturePdf(4), headers: { "content-type": "application/pdf", "x-pagewell-page-count": "4" } });
  expect(up.status).toBe(201);
  const invoice = (await data(up)).document;

  // The client registers and builds its authorization request.
  const client = await (await call(null, "POST", "/oauth/register", { json: { client_name: `Live test agent ${run}`, redirect_uris: [REDIRECT] } })).json();
  const verifier = randomBytes(32).toString("base64url");
  const params = new URLSearchParams({ response_type: "code", client_id: client.client_id, redirect_uri: REDIRECT, code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256", state: `st-${run}`, scope: "pagewell", resource: `${API}/mcp` });

  // The person is signed in to the console (its token in the console origin's storage).
  await page.goto(`${CONSOLE}/login`);
  await page.evaluate((t) => window.localStorage.setItem("pagewell.next.token", t), token);

  // Catch the redirect back to the client (nothing listens on localhost here).
  let callback = null;
  await page.route(`${REDIRECT}**`, (route) => {
    callback = new URL(route.request().url());
    return route.fulfill({ status: 200, contentType: "text/html", body: "<title>back at the client</title>" });
  });

  await page.goto(`${API}/oauth/authorize?${params}`);
  await expect(page).toHaveURL(new RegExp(`^${CONSOLE.replace(/[.]/g, "\\.")}/mcp/authorize\\?`));
  await expect(page.getByTestId("mcp-consent")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("mcp-client-name")).toHaveText(`Live test agent ${run}`);
  await expect(page.getByText("localhost:8976")).toBeVisible();
  // One org: it is already chosen. Allow.
  await expect(page.getByRole("button", { name: "Allow" })).toBeEnabled();
  await page.getByRole("button", { name: "Allow" }).click();
  await expect.poll(() => callback?.searchParams.get("code") ?? null, { timeout: 30_000 }).toMatch(/^pwo_ac_/);
  expect(callback.searchParams.get("state")).toBe(`st-${run}`);

  // The client exchanges the code and works as the person.
  const tok = await call(null, "POST", "/oauth/token", { body: new URLSearchParams({ grant_type: "authorization_code", code: callback.searchParams.get("code"), redirect_uri: REDIRECT, client_id: client.client_id, code_verifier: verifier }).toString(), headers: { "content-type": "application/x-www-form-urlencoded" } });
  expect(tok.status).toBe(200);
  const tokens = await tok.json();
  const init = await mcp(tokens.access_token, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "live", version: "1" } });
  expect(init.status).toBe(200);
  const found = await mcp(tokens.access_token, "tools/call", { name: "drive_search", arguments: { query: "acme" } });
  expect(found.body.result.structuredContent.documents[0].id).toBe(invoice.id);
  const ask = await mcp(tokens.access_token, "tools/call", { name: "doc_share", arguments: { documentId: invoice.id, email: `pw-e2e-rahul-${run}@example.com`, role: "viewer" } });
  expect(ask.body.result.structuredContent.error.code).toBe("confirmation_required");
  // PW-58: the person approves on the console's page the agent links to; the token alone waits.
  const pending = await mcp(tokens.access_token, "tools/call", { name: "doc_share", arguments: { documentId: invoice.id, email: `pw-e2e-rahul-${run}@example.com`, role: "viewer", confirmation: ask.body.result.structuredContent.error.confirmation } });
  expect(pending.body.result.structuredContent.error.code).toBe("confirmation_pending");
  await page.goto(ask.body.result.structuredContent.error.approvalUrl);
  await expect(page.getByTestId("approve-headline")).toHaveText(`Share a document with pw-e2e-rahul-${run}@example.com as viewer.`, { timeout: 30_000 });
  await expect(page.getByText(`Invoice Acme ${run}.pdf`)).toBeVisible();
  await page.getByTestId("approve-yes").click();
  await expect(page.getByTestId("approve-status")).toContainText("Approved");
  const shared = await mcp(tokens.access_token, "tools/call", { name: "doc_share", arguments: { documentId: invoice.id, email: `pw-e2e-rahul-${run}@example.com`, role: "viewer", confirmation: ask.body.result.structuredContent.error.confirmation } });
  expect(shared.body.result.structuredContent.shared).toBe(true);

  // Settings → MCP: the address, the connected app; Disconnect stops it.
  await page.goto(`${CONSOLE}/orgs/${orgSlug}/settings/mcp`);
  await expect(page.getByTestId("mcp-server-url")).toHaveText(`${API}/mcp`, { timeout: 30_000 });
  const apps = page.getByRole("list", { name: "Connected apps" });
  await expect(apps.getByText(`Live test agent ${run}`)).toBeVisible();
  await expect(page.getByRole("list", { name: "Tools" }).getByText("drive_search")).toBeVisible();
  await apps.getByRole("button", { name: "Disconnect" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Disconnect" }).click();
  // While the dialog is open the page behind it is hidden from the accessibility tree, so wait for
  // the outcome itself: the toast, then the empty state.
  await expect(page.getByText(`Disconnected Live test agent ${run}`).first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("No connected apps")).toBeVisible({ timeout: 15_000 });
  expect((await mcp(tokens.access_token, "ping")).status).toBe(401);
});

test("Settings → MCP fits a phone (390 px) without sideways scrolling", async ({ page }) => {
  const { token, orgSlug } = await signIn();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${CONSOLE}/login`);
  await page.evaluate((t) => window.localStorage.setItem("pagewell.next.token", t), token);
  await page.goto(`${CONSOLE}/orgs/${orgSlug}/settings/mcp`);
  await expect(page.getByTestId("mcp-server-url")).toBeVisible({ timeout: 30_000 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
