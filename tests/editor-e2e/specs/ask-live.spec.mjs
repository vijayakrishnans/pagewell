// Ask in the real editor on a deployed stage (PW8), nothing faked: a throwaway user uploads a
// generated PDF that has no stored text, opens it in the editor, asks; the editor stores the text
// first, the real model answers with a citation, and the cited page shows with the quote
// highlighted.
//
//   EDITOR_URL=https://pagewell-editor-web-stage.<sub>.workers.dev LIVE_DRIVE=1 pnpm e2e specs/ask-live.spec.mjs
// The session token stays in this process and the editor tab; it is never printed.
import { expect, test } from "@playwright/test";

import { fixturePdf } from "../../../apps/editor-web/scripts/fixture.mjs";

const external = process.env.EDITOR_URL || "";
const API = external.replace("pagewell-editor-web-", "pagewell-api-edge-").replace(/\/$/, "");

test.skip(!external || process.env.LIVE_DRIVE !== "1", "needs EDITOR_URL and LIVE_DRIVE=1 (a deployed stage)");

async function call(token, method, path, { body, headers = {}, json } = {}) {
  const h = new Headers(headers);
  if (token) h.set("authorization", `Bearer ${token}`);
  if (json !== undefined) {
    h.set("content-type", "application/json");
    body = JSON.stringify(json);
  }
  return fetch(API + path, { method, headers: h, body });
}
const data = async (res) => (await res.json()).data;

test("the real editor asks about a drive document: text stored first, a cited answer, the page highlighted", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36);
  const s = await data(await call(null, "POST", "/v1/auth/login/start", { json: { email: `pw-e2e-ask-${run}@example.com` } }));
  expect(s.delivery.mode, "this environment must return login codes inline").toBe("local_debug");
  const token = (await data(await call(null, "POST", "/v1/auth/login/complete", { json: { challengeId: s.challengeId, code: s.delivery.code } }))).token;
  const orgId = (await data(await call(token, "POST", "/v1/organizations", { json: { name: "Ask live", slug: `ask-live-${run}` } }))).organization.id;
  const up = await call(token, "POST", `/v1/organizations/${orgId}/documents?name=Generated%20report.pdf`, { body: fixturePdf(5), headers: { "content-type": "application/pdf", "x-pagewell-page-count": "5" } });
  expect(up.status).toBe(201);
  const doc = (await data(up)).document;
  expect((await call(token, "GET", `/v1/organizations/${orgId}/documents/${doc.id}/versions/1/text`)).status).toBe(404);

  // The editor gets what the console's Open hands it: a token for this one document (PW-51).
  const editor = (await data(await call(token, "POST", "/v1/auth/editor-tokens", { json: { orgId, documentId: doc.id } }))).token;
  expect(editor).toMatch(/^pwe_/);
  await page.addInitScript(([apiBase, org, t]) => sessionStorage.setItem("pagewell.session", JSON.stringify({ token: t, apiBase, orgId: org })), [API, orgId, editor]);
  await page.goto(`/edit/${doc.id}?org=${orgId}`);
  await page.waitForFunction(() => window.pagewell?.ask, null, { timeout: 150_000 });
  await page.locator("#ask-toggle").click();
  await page.locator("#ask-question").fill("Which page is labelled 'Page 3 of 5'?");
  await page.locator("#ask-form button[type=submit]").click();

  const item = page.locator("#ask-log .ask-item").first();
  await expect(item.locator("button.cite").first()).toBeVisible({ timeout: 90_000 });
  // The editor stored the text before asking.
  expect((await call(token, "GET", `/v1/organizations/${orgId}/documents/${doc.id}/versions/1/text`)).status).toBe(200);
  // The cited page is rendered with the quote highlighted.
  const frame = page.locator("#ask-preview .ask-page");
  await expect(frame.locator("img")).toBeVisible({ timeout: 30_000 });
  await expect(frame).toHaveAttribute("data-page", "3");
  await expect(frame.locator(".ask-mark").first()).toBeVisible();
});
