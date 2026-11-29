// Spaces on a deployed stage (PW10), nothing faked: an owner makes a space of three generated
// documents and shares it by link; a visitor with no account opens the link in the real editor,
// asks, and gets cited answers only from those documents (a fourth document in the org shares
// the words and is never cited); the owner's console shows the visitor's visit.
//
//   EDITOR_URL=https://pagewell-editor-web-stage.<sub>.workers.dev LIVE_DRIVE=1 pnpm e2e specs/spaces-live.spec.mjs
// The session token stays in this process and the console tab; it is never printed.
import { expect, test } from "@playwright/test";

import { fixturePdf } from "../../../apps/editor-web/scripts/fixture.mjs";

const external = process.env.EDITOR_URL || "";
const API = external.replace("pagewell-editor-web-", "pagewell-api-edge-").replace(/\/$/, "");
const CONSOLE = external.replace("pagewell-editor-web-", "pagewell-web-console-next-").replace(/\/$/, "");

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

const DOCS = [
  ["Pricing.pdf", "Pricing sheet. The Pro plan costs $49 per seat per month, billed yearly. Generated test document."],
  ["Security.pdf", "Security overview. Customer data is encrypted at rest with AES-256. Generated test document."],
  ["Roadmap.pdf", "Roadmap. Single sign-on ships in the second quarter. Generated test document."],
];
const OUTSIDE = ["Internal costs.pdf", "Internal only. The Pro plan costs us $7 per seat to run. Generated test document."];

test("a space of three documents: a visitor asks by link and gets cited answers only from them; the owner sees the visit", async ({ browser }) => {
  test.setTimeout(300_000);
  const run = Date.now().toString(36);
  const s = await data(await call(null, "POST", "/v1/auth/login/start", { json: { email: `pw-e2e-space-${run}@example.com` } }));
  expect(s.delivery.mode, "this environment must return login codes inline").toBe("local_debug");
  const token = (await data(await call(null, "POST", "/v1/auth/login/complete", { json: { challengeId: s.challengeId, code: s.delivery.code } }))).token;
  const org = (await data(await call(token, "POST", "/v1/organizations", { json: { name: "Space live", slug: `space-live-${run}` } }))).organization;
  const A = `/v1/organizations/${org.id}`;
  const upload = async ([name, text]) => {
    const doc = (await data(await call(token, "POST", `${A}/documents?name=${encodeURIComponent(name)}`, { body: fixturePdf(1), headers: { "content-type": "application/pdf", "x-pagewell-page-count": "1" } }))).document;
    expect((await call(token, "PUT", `${A}/documents/${doc.id}/versions/1/text`, { json: { pages: [{ page: 1, text }] } })).status).toBe(204);
    return doc.id;
  };
  const ids = [];
  for (const d of DOCS) ids.push(await upload(d));
  const outside = await upload(OUTSIDE);
  const space = (await data(await call(token, "POST", `${A}/spaces`, { json: { name: `Acme deal room ${run}`, assistantPrompt: "Answer briefly, for a prospective customer.", documentIds: ids } }))).space;
  const link = await data(await call(token, "POST", `${A}/spaces/${space.id}/links`, { json: {} }));

  // The visitor: a fresh browser, no account.
  const visitorCtx = await browser.newContext();
  const visitor = await visitorCtx.newPage();
  await visitor.goto(`/space/${link.token}`);
  await visitor.waitForFunction(() => window.pagewell?.space, null, { timeout: 150_000 });
  await expect(visitor.locator("#space-name")).toHaveText(`Acme deal room ${run}`);
  await expect(visitor.locator("#space-docs button")).toHaveText(["Pricing.pdf", "Security.pdf", "Roadmap.pdf"]);
  await visitor.locator("#space-visitor").fill("Gina");
  await visitor.locator("#space-visitor").dispatchEvent("change");
  await visitor.locator("#space-question").fill("How much does the Pro plan cost per seat?");
  await visitor.locator("#space-form button[type=submit]").click();
  const answer = visitor.locator("#space-log .ask-a").first();
  await expect(answer.locator("button.cite").first()).toBeVisible({ timeout: 90_000 });
  await expect(visitor.locator("#space-preview")).toContainText("Pricing.pdf · page 1", { timeout: 30_000 });
  await expect(visitor.locator("#space-preview")).not.toContainText("Internal costs");
  await expect(answer).not.toContainText("$7");
  // Switching documents in place.
  await visitor.locator("#space-docs button", { hasText: "Security.pdf" }).click();
  await expect(visitor.locator('#space-docs button[aria-current="true"]')).toHaveText("Security.pdf");
  await visitorCtx.close();

  // The owner: the API and the console page show the visit.
  const views = (await data(await call(token, "GET", `${A}/spaces/${space.id}/views`))).views;
  expect(views.map((v) => v.kind)).toEqual(expect.arrayContaining(["opened", "viewed_document", "asked"]));
  expect(views.find((v) => v.kind === "asked").cited.every((c) => ids.includes(c.documentId) && c.documentId !== outside)).toBe(true);
  const ownerCtx = await browser.newContext();
  const owner = await ownerCtx.newPage();
  await owner.goto(`${CONSOLE}/login`);
  await owner.evaluate((t) => window.localStorage.setItem("pagewell.next.token", t), token);
  await owner.goto(`${CONSOLE}/orgs/${org.slug}/spaces/${space.id}`);
  await expect(owner.getByTestId("space-title")).toHaveText(`Acme deal room ${run}`, { timeout: 30_000 });
  const row = owner.getByTestId("space-visitor").first();
  await expect(row).toContainText("Gina");
  await expect(row).toContainText("Answers cited: Pricing.pdf p. 1");
  await expect(row).toContainText("Read: Pricing.pdf, Security.pdf");
  await ownerCtx.close();
});
