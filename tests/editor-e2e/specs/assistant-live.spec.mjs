// Edit by chat with the real model on a deployed stage (PW9), nothing faked: each scenario uploads
// a generated PDF, opens it in the real editor and asks the assistant in plain words; the checks
// look at the document itself (page order, text, form values), the review API and envelopes, and
// the saved version's provenance.
//
//   EDITOR_URL=https://pagewell-editor-web-stage.<sub>.workers.dev LIVE_DRIVE=1 pnpm e2e specs/assistant-live.spec.mjs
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

let session = null;
async function signIn() {
  if (session) return session;
  const run = Date.now().toString(36);
  const s = await data(await call(null, "POST", "/v1/auth/login/start", { json: { email: `pw-e2e-agent-${run}@example.com` } }));
  expect(s.delivery.mode, "this environment must return login codes inline").toBe("local_debug");
  const token = (await data(await call(null, "POST", "/v1/auth/login/complete", { json: { challengeId: s.challengeId, code: s.delivery.code } }))).token;
  const orgId = (await data(await call(token, "POST", "/v1/organizations", { json: { name: "Agent live", slug: `agent-live-${run}` } }))).organization.id;
  session = { token, orgId, run };
  return session;
}

async function open(page, { form = false } = {}) {
  const { token, orgId } = await signIn();
  const up = await call(token, "POST", `/v1/organizations/${orgId}/documents?name=Generated%20form.pdf`, { body: fixturePdf(5, { form }), headers: { "content-type": "application/pdf", "x-pagewell-page-count": "5" } });
  expect(up.status).toBe(201);
  const doc = (await data(up)).document;
  // The editor gets what the console's Open hands it: a token for this one document (PW-51).
  const editor = (await data(await call(token, "POST", "/v1/auth/editor-tokens", { json: { orgId, documentId: doc.id } }))).token;
  expect(editor).toMatch(/^pwe_/);
  await page.addInitScript(([apiBase, org, t]) => sessionStorage.setItem("pagewell.session", JSON.stringify({ token: t, apiBase, orgId: org })), [API, orgId, editor]);
  await page.goto(`/edit/${doc.id}?org=${orgId}`);
  await page.waitForFunction(() => window.pagewell?.assistant, null, { timeout: 150_000 });
  await page.locator("#ask-toggle").click();
  await page.locator("#tab-edit").click();
  return { token, orgId, doc };
}

/** Ask, and wait for the assistant to finish (the Go button comes back). */
async function tell(page, text, onConfirm = null) {
  await page.locator("#edit-request").fill(text);
  const go = page.locator("#edit-form button[type=submit]");
  await go.click();
  const deadline = Date.now() + 150_000;
  while (Date.now() < deadline) {
    if (onConfirm) {
      const pending = page.locator("#edit-log .step.confirm").filter({ has: page.getByRole("button", { name: "Yes, do it" }) });
      if (await pending.count()) await onConfirm(pending.first());
    }
    if (await go.isEnabled()) return;
    await page.waitForTimeout(500);
  }
  throw new Error("the assistant did not finish");
}

const pageText = (page, n) => page.evaluate(async (p) => (await window.pagewell.automation({ tool: "text_extract", args: { pages: [p] } })).result[0].pages[0].text, n);

test("reorder: move page 5 to the front", async ({ page }) => {
  test.setTimeout(300_000);
  await open(page);
  await tell(page, "Move page 5 so it becomes the first page.");
  expect(await pageText(page, 1)).toContain("Page 5 of 5");
});

test("rotate: rotate page 2 clockwise", async ({ page }) => {
  test.setTimeout(300_000);
  await open(page);
  await tell(page, "Rotate page 2 by 90 degrees clockwise.");
  await expect(page.locator('#edit-log .step[data-tool="rotate_pages"] .step-state').last()).toHaveText("Changed");
  // A Letter page turned a quarter is landscape when rendered.
  const size = await page.evaluate(async () => (await window.pagewell.automation({ tool: "page_render", args: { page: 2, dpi: 18 } })).result.find((c) => c.type === "image/png"));
  expect(size.width).toBeGreaterThan(size.height);
});

test("fill a form: name and company", async ({ page }) => {
  test.setTimeout(300_000);
  await open(page, { form: true });
  await tell(page, "Fill in the form: Full name is Ann Example and Company is Example Ltd.");
  const values = await page.evaluate(async () => (await window.pagewell.automation({ tool: "form_fields", args: {} })).result[0].fields.map((f) => [f.name, f.value]));
  expect(values.map(([n]) => n)).toEqual(["Full name", "Company"]);
  expect(values[0][1]).toMatch(/^Ann Example\.?$/);
  expect(values[1][1]).toMatch(/^Example Ltd\.?$/);
});

test("add a comment on page 3", async ({ page }) => {
  test.setTimeout(300_000);
  const { token, orgId, doc } = await open(page);
  await tell(page, "Add a comment on page 3 that says: Please check this page.");
  const threads = (await data(await call(token, "GET", `/v1/organizations/${orgId}/documents/${doc.id}/threads`))).threads;
  expect(threads.some((t) => t.anchor.page === 3 && t.comments[0].body.toLowerCase().includes("check this page"))).toBe(true);
});

test("redact a term with confirmation, then save with provenance", async ({ page }) => {
  test.setTimeout(300_000);
  const { token, orgId, doc } = await open(page);
  let asked = 0;
  await tell(page, "Redact the phrase 'placeholder line 3' everywhere in the document and apply the redaction.", async (card) => {
    asked++;
    await card.getByRole("button", { name: "Yes, do it" }).click();
  });
  expect(asked).toBeGreaterThan(0);
  expect(await pageText(page, 1)).not.toContain("placeholder line 3");
  expect(await pageText(page, 1)).toContain("placeholder line 4");
  await page.locator("#save").click();
  await expect(page.locator("#status")).toContainText("Saved version 2", { timeout: 60_000 });
  const versions = (await data(await call(token, "GET", `/v1/organizations/${orgId}/documents/${doc.id}/versions`))).versions;
  const v2 = versions.find((v) => v.version === 2);
  expect(v2.actorKind).toBe("agent");
  expect(v2.provenance.tools.map((t) => t.name)).toContain("apply_redactions");
  expect(JSON.stringify(v2.provenance)).not.toContain("placeholder");
});

test("request a signature with confirmation", async ({ page }) => {
  test.setTimeout(300_000);
  const { token, orgId } = await open(page);
  const run = session.run;
  let asked = 0;
  await tell(page, `Send this document for signature to Ann Example, pw-e2e-ann-${run}@example.com.`, async (card) => {
    asked++;
    await card.getByRole("button", { name: "Yes, do it" }).click();
  });
  expect(asked).toBe(1);
  const envelopes = (await data(await call(token, "GET", `/v1/organizations/${orgId}/envelopes`))).envelopes;
  expect(envelopes.some((e) => e.signers.some((s) => s.email === `pw-e2e-ann-${run}@example.com`) && e.status === "sent")).toBe(true);
});
