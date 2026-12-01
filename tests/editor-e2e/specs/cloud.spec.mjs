// The editor with the drive (PW2): a document opened from the console's handoff, saved as the
// next version with its thumbnail and text, and a stale save resolved by saving a copy.
//
// The drive API and the console are faked with Playwright routes on the origins this editor
// pairs with (locally http://api.test and http://console.test, passed to wrangler dev; on stage
// the real api-edge and console origins, intercepted before they reach the network). Every PDF
// is generated; none is a real document.
import { expect, test } from "@playwright/test";

import { fixturePdf } from "../../../apps/editor-web/scripts/fixture.mjs";

const external = process.env.EDITOR_URL || "";
const API = external ? external.replace("pagewell-editor-web-", "pagewell-api-edge-").replace(/\/$/, "") : "http://api.test";
const CONSOLE = external ? external.replace("pagewell-editor-web-", "pagewell-web-console-next-").replace(/\/$/, "") : "http://console.test";
const ORG = "org_" + "a".repeat(32);
const DOC = "doc_" + "d".repeat(32);
const COPY = "doc_" + "c".repeat(32);
const TOKEN = "sps_ses_generated.for-tests-only";
const base = `${API}/v1/organizations/${ORG}`;

const doc = (id, name, currentVersion) => ({ id, orgId: ORG, folderId: null, name, currentVersion, pageCount: 5, size: 1, ownerUserId: "usr_x", createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z", deletedAt: null });
// The editor calls the API cross-origin with Authorization and the drive's headers, as api-edge allows.
const cors = (req) => ({
  "access-control-allow-origin": req.headers()["origin"] ?? "*",
  "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
  "access-control-allow-headers": "authorization, content-type, x-pagewell-base-version, x-pagewell-page-count, x-pagewell-provenance",
  "access-control-expose-headers": "x-pagewell-version, etag",
});
const json = (req, data, status = 200) => ({ status, contentType: "application/json", headers: cors(req), body: JSON.stringify(data) });

/** A fake drive: one document, versions counted here; `conflictNext` makes the next save stale. */
async function fakeDrive(context, { form = false } = {}) {
  const drive = { version: 1, saves: [], thumbnails: [], texts: [], copies: [], conflictNext: false, auth: new Set() };
  await context.route(`${base}/**`, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors(req) });
    drive.auth.add(req.headers()["authorization"]);
    const url = new URL(req.url());
    const path = url.pathname.replace(`/v1/organizations/${ORG}`, "");
    const pdf = fixturePdf(5, { form });
    if (req.method() === "GET" && (path === `/documents/${DOC}` || path === `/documents/${COPY}`)) {
      const id = path.endsWith(COPY) ? COPY : DOC;
      return route.fulfill(json(req, { data: { document: doc(id, id === COPY ? "Generated (copy).pdf" : "Generated.pdf", drive.version) } }));
    }
    if (req.method() === "GET" && path.endsWith("/content")) {
      return route.fulfill({ status: 200, contentType: "application/pdf", headers: { ...cors(req), "x-pagewell-version": String(drive.version) }, body: pdf });
    }
    if (req.method() === "POST" && path === `/documents/${DOC}/versions`) {
      const baseVersion = Number(req.headers()["x-pagewell-base-version"]);
      if (drive.conflictNext || baseVersion !== drive.version) {
        drive.conflictNext = false;
        drive.version += 1;
        return route.fulfill(json(req, { error: { code: "version_conflict", message: "Someone saved a newer version.", details: { currentVersion: drive.version } } }, 409));
      }
      const prov = req.headers()["x-pagewell-provenance"];
      drive.saves.push({ baseVersion, pages: req.headers()["x-pagewell-page-count"], head: req.postDataBuffer()?.subarray(0, 5).toString("latin1"), ...(prov ? { provenance: JSON.parse(Buffer.from(prov, "base64url").toString("utf8")) } : {}) });
      drive.version += 1;
      return route.fulfill(json(req, { data: { document: doc(DOC, "Generated.pdf", drive.version), version: { version: drive.version } } }, 201));
    }
    if (req.method() === "PUT" && path.endsWith("/thumbnail")) {
      drive.thumbnails.push({ path, type: req.headers()["content-type"], head: req.postDataBuffer()?.subarray(1, 4).toString("latin1") });
      return route.fulfill({ status: 204, headers: cors(req) });
    }
    if (req.method() === "PUT" && path.endsWith("/text")) {
      drive.texts.push(JSON.parse(req.postData() ?? "{}"));
      return route.fulfill({ status: 204, headers: cors(req) });
    }
    if (req.method() === "POST" && path === "/documents") {
      drive.copies.push(url.searchParams.get("name"));
      return route.fulfill(json(req, { data: { document: doc(COPY, url.searchParams.get("name"), 1), version: { version: 1 } } }, 201));
    }
    return route.fulfill(json(req, { error: { code: "not_found", message: "Not found", details: {} } }, 404));
  });
  return drive;
}

/**
 * A stand-in console page that opens the editor and answers its hello, as the real one does.
 * `pushy` also posts the session unasked, every half second (what an impostor would try).
 */
async function fakeConsole(context, { token = TOKEN, from = CONSOLE, pushy = false } = {}) {
  await context.route(`${from}/drive`, (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/html",
      body: `<!doctype html><title>console</title><script>
        const EDITOR = ${JSON.stringify(new URL(test.info().project.use.baseURL ?? "http://127.0.0.1:8799").origin)};
        const session = { type: "pagewell:session", token: ${JSON.stringify(token)}, apiBase: ${JSON.stringify(API)}, orgId: "${ORG}" };
        const tab = window.open(EDITOR + "/edit/${DOC}?org=${ORG}", "_blank");
        addEventListener("message", (e) => {
          if (e.origin !== EDITOR || e.data?.type !== "pagewell:hello") return;
          e.source.postMessage(session, EDITOR);
        });
        if (${pushy}) setInterval(() => tab.postMessage(session, EDITOR), 500);
      </script>`,
    }),
  );
}

test("while the editor loads, a drive document shows its first page and the download's progress (PW-116)", async ({ context, page }) => {
  await fakeDrive(context);
  const PNG1 = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  let thumbnailsAsked = 0;
  await context.route(`${base}/documents/${DOC}/versions/*/thumbnail`, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors(req) });
    if (req.method() !== "GET") return route.fallback();
    thumbnailsAsked++;
    return route.fulfill({ status: 200, headers: { ...cors(req), "content-type": "image/png" }, body: PNG1 });
  });
  // Hold the engine back, so the loading view can be seen.
  let release;
  const held = new Promise((r) => (release = r));
  await page.route("**/pkg/**/pagewell_web_bridge_bg.wasm", async (route) => {
    await held;
    await route.continue();
  });
  await page.addInitScript(([apiBase, orgId, token]) => sessionStorage.setItem("pagewell.session", JSON.stringify({ token, apiBase, orgId })), [API, ORG, TOKEN]);
  await page.goto(`/edit/${DOC}?org=${ORG}`);
  const first = page.locator("#boot-page");
  await expect(first).toBeVisible({ timeout: 60_000 });
  await expect(first).toHaveAttribute("src", /^blob:/);
  await expect(page.locator("#boot-progress")).toBeVisible();
  expect(thumbnailsAsked).toBe(1);
  release();
  await page.waitForFunction(() => window.pagewell?.cloud, null, { timeout: 150_000 });
  // The document itself replaces the loading view.
  await expect(page.locator("#boot")).toBeHidden();
  await expect(page.locator("#status")).toContainText("Generated");
});

test("a document with no thumbnail loads with the progress alone (PW-116)", async ({ context, page }) => {
  await fakeDrive(context);
  await page.addInitScript(([apiBase, orgId, token]) => sessionStorage.setItem("pagewell.session", JSON.stringify({ token, apiBase, orgId })), [API, ORG, TOKEN]);
  await page.goto(`/edit/${DOC}?org=${ORG}`);
  await page.waitForFunction(() => window.pagewell?.cloud, null, { timeout: 150_000 });
  await expect(page.locator("#boot")).toBeHidden();
  await expect(page.locator("#boot-page")).toBeHidden();
});

test("a drive document opens from the console's handoff, saves as the next version with its thumbnail and text", async ({ context, page }) => {
  const drive = await fakeDrive(context);
  await fakeConsole(context);
  const popup = context.waitForEvent("page");
  await page.goto(`${CONSOLE}/drive`);
  const editor = await popup;
  await editor.waitForFunction(() => window.pagewell?.cloud, null, { timeout: 150_000 });
  await expect(editor.locator("#status")).toContainText("Generated.pdf — version 1");
  // The token reached the API in the header, and is in no URL the editor visited.
  expect([...drive.auth]).toEqual([`Bearer ${TOKEN}`]);
  expect(editor.url()).not.toContain(TOKEN);

  await editor.evaluate(() => window.pagewell.automation({ tool: "page_delete", args: { pages: [1] } }));
  await editor.locator("#save").click();
  await expect(editor.locator("#status")).toContainText("Saved version 2");
  expect(drive.saves).toEqual([{ baseVersion: 1, pages: "4", head: "%PDF-" }]);
  await expect.poll(() => drive.texts.length).toBe(1);
  expect(drive.texts[0].pages).toHaveLength(4);
  expect(JSON.stringify(drive.texts[0])).toContain("Nothing here is a real document");
  await expect.poll(() => drive.thumbnails.length).toBe(1);
  expect(drive.thumbnails[0]).toEqual({ path: `/documents/${DOC}/versions/2/thumbnail`, type: "image/png", head: "PNG" });
});

test("a stale save offers a copy, and the copy opens", async ({ context, page }) => {
  const drive = await fakeDrive(context);
  await page.addInitScript(([apiBase, orgId, token]) => sessionStorage.setItem("pagewell.session", JSON.stringify({ token, apiBase, orgId })), [API, ORG, TOKEN]);
  await page.goto(`/edit/${DOC}?org=${ORG}`);
  await page.waitForFunction(() => window.pagewell?.cloud, null, { timeout: 150_000 });
  await page.evaluate(() => window.pagewell.automation({ tool: "page_rotate", args: { pages: [1], degrees: 90 } }));

  drive.conflictNext = true;
  await page.locator("#save").click();
  const dialog = page.locator("#conflict");
  await expect(dialog).toBeVisible();
  await expect(page.locator("#conflict-version")).toHaveText("2");
  await dialog.getByRole("button", { name: "Save as a copy" }).click();
  await page.waitForURL(new RegExp(`/edit/${COPY}\\?org=${ORG}$`));
  expect(drive.copies).toEqual(["Generated (copy).pdf"]);
  await page.waitForFunction(() => window.pagewell?.cloud, null, { timeout: 150_000 });
  await expect(page.locator("#status")).toContainText("Generated (copy).pdf");
});

test("a session from anywhere but the console is ignored", async ({ context, page }) => {
  await fakeDrive(context);
  // The same stand-in page, served from an origin that is not this editor's console.
  await fakeConsole(context, { from: "http://impostor.test", pushy: true });
  const popup = context.waitForEvent("page");
  await page.goto("http://impostor.test/drive");
  const editor = await popup;
  await expect(editor.locator("#status")).toContainText("has no session", { timeout: 150_000 });
  expect(await editor.evaluate(() => sessionStorage.getItem("pagewell.session"))).toBeNull();
});

// ---- Share links (PW3): /l/<token>, view only, no account ----

const LINK = "L".repeat(43);
const linkBase = `${API}/v1/l/${LINK}`;

/** A fake share link: a document (with an optional password) or a folder, or a dead link. */
async function fakeLink(context, { kind = "document", password = null, allowDownload = true, dead = false } = {}) {
  const seen = { passwords: [], urls: [] };
  await context.route(`${linkBase}**`, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors(req) });
    seen.urls.push(req.url());
    seen.passwords.push(req.headers()["x-pagewell-link-password"] ?? null);
    if (dead) return route.fulfill(json(req, { error: { code: "not_found", message: "Not found", details: {} } }, 404));
    if (password && req.headers()["x-pagewell-link-password"] !== password) {
      return route.fulfill(json(req, { error: { code: "link_password_required", message: "This link needs its password", details: {} } }, 401));
    }
    const url = new URL(req.url());
    if (url.pathname.endsWith("/content")) {
      return route.fulfill({ status: 200, contentType: "application/pdf", headers: { ...cors(req), "x-pagewell-allow-download": allowDownload ? "1" : "0" }, body: fixturePdf(3) });
    }
    const link = { role: "viewer", allowDownload, expiresAt: null };
    if (kind === "document") return route.fulfill(json(req, { data: { link, document: doc(DOC, "Shared.pdf", 4), folder: null, folders: [], documents: [] } }));
    const folder = { id: "fld_" + "f".repeat(32), orgId: ORG, parentId: null, name: "Shared folder", createdAt: "", updatedAt: "", deletedAt: null };
    return route.fulfill(json(req, { data: { link, document: null, folder, folders: [], documents: [doc(DOC, "In the folder.pdf", 2), doc("doc_" + "9".repeat(32), "Second.pdf", 1)] } }));
  });
  return seen;
}

test("a share link with a password opens view only; the password goes in a header, never the URL", async ({ context, page }) => {
  const seen = await fakeLink(context, { password: "correct horse", allowDownload: false });
  await page.goto(`/l/${LINK}`);
  const dialog = page.locator("#link-password");
  await expect(dialog).toBeVisible({ timeout: 150_000 });
  await page.locator("#link-password-input").fill("correct horse");
  await dialog.getByRole("button", { name: "Open" }).click();
  await expect(page.locator("#status")).toContainText("Shared.pdf — view only");
  await expect(page.locator("#save")).toBeHidden();
  await expect(page.locator("#open-label")).toBeHidden();
  await expect(page.locator("#download")).toBeHidden();
  expect(seen.passwords.at(-1)).toBe("correct horse");
  expect(seen.urls.join(" ")).not.toContain("horse");
  // An edit made here is not saved anywhere.
  await page.evaluate(() => window.pagewell.automation({ tool: "page_delete", args: { pages: [1] } }));
  await page.evaluate(() => window.pagewell.editor.save()).catch(() => undefined);
  expect(seen.urls.every((u) => !u.includes("/versions"))).toBe(true);
});

test("a folder link lists its documents and opens the one chosen, with a download when allowed", async ({ context, page }) => {
  await fakeLink(context, { kind: "folder", allowDownload: true });
  await page.goto(`/l/${LINK}`);
  const dialog = page.locator("#link-folder");
  await expect(dialog).toBeVisible({ timeout: 150_000 });
  await dialog.getByRole("button", { name: "In the folder.pdf" }).click();
  await expect(page.locator("#status")).toContainText("In the folder.pdf — view only");
  await expect(page.locator("#download")).toBeVisible();
});

test("a folder link switches to another document in the same tab (PW-92)", async ({ context, page }) => {
  const seen = await fakeLink(context, { kind: "folder", allowDownload: true });
  await page.goto(`/l/${LINK}`);
  const dialog = page.locator("#link-folder");
  await expect(dialog).toBeVisible({ timeout: 150_000 });
  await dialog.getByRole("button", { name: "In the folder.pdf" }).click();
  await expect(page.locator("#status")).toContainText("In the folder.pdf — view only");
  const pages = context.pages().length;
  await page.locator("#link-other").click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Second.pdf" }).click();
  await expect(page.locator("#status")).toContainText("Second.pdf — view only");
  expect(seen.urls.some((u) => u.includes(`documentId=doc_${"9".repeat(32)}`))).toBe(true);
  expect(context.pages().length).toBe(pages);
  await expect(page.locator("#download")).toBeVisible();
  // Closing the picker keeps what is open.
  await page.locator("#link-other").click();
  await page.keyboard.press("Escape");
  await expect(page.locator("#status")).toContainText("Second.pdf — view only");
});

test("a turned-off link says so", async ({ context, page }) => {
  await fakeLink(context, { dead: true });
  await page.goto(`/l/${LINK}`);
  await expect(page.locator("#status")).toContainText("doesn't work any more", { timeout: 150_000 });
});

// ---- Print (PW4): a print-ready PDF made on the server by a print job, in a new tab ----

async function fakeJobs(context, { available = true } = {}) {
  const seen = { created: [], polls: 0, fileFetched: false };
  await context.route(`${base}/jobs**`, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors(req) });
    const url = new URL(req.url());
    const job = (status) => ({ id: "job_" + "1".repeat(32), operation: "print", status, documentIds: [DOC], output: "files", result: status === "succeeded" ? { documents: [], files: [{ name: "result.pdf", type: "application/pdf", size: 1 }] } : null, error: null });
    if (req.method() === "POST" && url.pathname.endsWith("/jobs")) {
      if (!available) return route.fulfill(json(req, { error: { code: "runner_unavailable", message: "Heavy jobs are not available here yet", details: {} } }, 503));
      seen.created.push(JSON.parse(req.postData() ?? "{}"));
      return route.fulfill(json(req, { data: { job: job("queued") } }, 202));
    }
    if (url.pathname.endsWith("/files/result.pdf")) {
      seen.fileFetched = true;
      return route.fulfill({ status: 200, contentType: "application/pdf", headers: cors(req), body: fixturePdf(2) });
    }
    seen.polls++;
    return route.fulfill(json(req, { data: { job: job(seen.polls >= 2 ? "succeeded" : "running") } }));
  });
  return seen;
}

test("Print makes a print-ready PDF of the open version on the server and opens it in a new tab", async ({ context, page }) => {
  await fakeDrive(context);
  const jobs = await fakeJobs(context);
  await page.addInitScript(([apiBase, orgId, token]) => sessionStorage.setItem("pagewell.session", JSON.stringify({ token, apiBase, orgId })), [API, ORG, TOKEN]);
  await page.goto(`/edit/${DOC}?org=${ORG}`);
  await page.waitForFunction(() => window.pagewell?.cloud, null, { timeout: 150_000 });
  await expect(page.locator("#print")).toBeVisible();
  const popup = context.waitForEvent("page");
  await page.locator("#print").click();
  const tab = await popup;
  // The PDF is fetched and the new tab is sent to it (a blob: URL of the PDF). How a browser then
  // shows it is its own: a viewer, or a download in a headless one.
  await expect.poll(() => jobs.fileFetched, { timeout: 30_000 }).toBe(true);
  await expect.poll(() => page.evaluate(() => window.pagewell.lastPrint ?? ""), { timeout: 30_000 }).toMatch(/^blob:/);
  expect(tab).toBeTruthy();
  expect(jobs.created).toEqual([{ operation: "print", documentIds: [DOC], version: 1 }]);
  expect(jobs.polls).toBeGreaterThanOrEqual(2);
});

test("Print says so when the server can't print yet", async ({ context, page }) => {
  await fakeDrive(context);
  await fakeJobs(context, { available: false });
  await page.addInitScript(([apiBase, orgId, token]) => sessionStorage.setItem("pagewell.session", JSON.stringify({ token, apiBase, orgId })), [API, ORG, TOKEN]);
  await page.goto(`/edit/${DOC}?org=${ORG}`);
  await page.waitForFunction(() => window.pagewell?.cloud, null, { timeout: 150_000 });
  await page.locator("#print").click();
  await expect(page.locator("#status")).toContainText("Printing from the server isn't available yet");
});

// ---- Split (PW-71): documents of N pages each, made on the server beside this one ----

test("Split asks how many pages, runs a split job on the open version and says what it made", async ({ context, page }) => {
  await fakeDrive(context);
  const seen = { created: [], polls: 0 };
  await context.route(`${base}/jobs**`, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors(req) });
    const job = (status) => ({ id: "job_" + "2".repeat(32), operation: "split", status, documentIds: [DOC], output: "document", result: status === "succeeded" ? { documents: [{ id: "doc_" + "a".repeat(32), version: 1 }, { id: "doc_" + "b".repeat(32), version: 1 }], files: [] } : null, error: null });
    if (req.method() === "POST") {
      seen.created.push(JSON.parse(req.postData() ?? "{}"));
      return route.fulfill(json(req, { data: { job: job("queued") } }, 202));
    }
    seen.polls++;
    return route.fulfill(json(req, { data: { job: job(seen.polls >= 2 ? "succeeded" : "running") } }));
  });
  await page.addInitScript(([apiBase, orgId, token]) => sessionStorage.setItem("pagewell.session", JSON.stringify({ token, apiBase, orgId })), [API, ORG, TOKEN]);
  await page.goto(`/edit/${DOC}?org=${ORG}`);
  await page.waitForFunction(() => window.pagewell?.cloud, null, { timeout: 150_000 });
  await expect(page.locator("#split")).toBeVisible();
  page.once("dialog", (d) => d.accept("1"));
  await page.locator("#split").click();
  await expect(page.locator("#status")).toContainText("Split into 2 documents", { timeout: 30_000 });
  expect(seen.created).toEqual([{ operation: "split", documentIds: [DOC], version: 1, options: { every: 1 } }]);
  expect(await page.evaluate(() => window.pagewell.lastSplit.length)).toBe(2);
});

test("Split refuses a page count that is not a whole number, and asks nothing of the server", async ({ context, page }) => {
  await fakeDrive(context);
  const jobs = await fakeJobs(context);
  await page.addInitScript(([apiBase, orgId, token]) => sessionStorage.setItem("pagewell.session", JSON.stringify({ token, apiBase, orgId })), [API, ORG, TOKEN]);
  await page.goto(`/edit/${DOC}?org=${ORG}`);
  await page.waitForFunction(() => window.pagewell?.cloud, null, { timeout: 150_000 });
  page.once("dialog", (d) => d.accept("two"));
  await page.locator("#split").click();
  await expect(page.locator("#status")).toContainText("A whole number");
  expect(jobs.created).toEqual([]);
});

// ---- Editor token renewal (PW-91): the tab renews its own token, in place ----

test("the editor renews its token and uses the new one from then on", async ({ context, page }) => {
  const drive = await fakeDrive(context);
  const renewals = [];
  const NEW = "pwe_" + "b".repeat(64);
  await context.route(`${API}/v1/auth/editor-tokens/renew`, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors(req) });
    renewals.push(req.headers()["authorization"]);
    return route.fulfill(json(req, { data: { token: NEW, expiresAt: new Date(Date.now() + 8 * 3600_000).toISOString() } }, 201));
  });
  await page.clock.install();
  await page.addInitScript(([apiBase, orgId, token]) => sessionStorage.setItem("pagewell.session", JSON.stringify({ token, apiBase, orgId })), [API, ORG, TOKEN]);
  await page.goto(`/edit/${DOC}?org=${ORG}`);
  await page.waitForFunction(() => window.pagewell?.cloud, null, { timeout: 150_000 });
  await page.clock.fastForward(31_000);
  await expect.poll(() => renewals.length, { timeout: 20_000 }).toBe(1);
  expect(renewals[0]).toBe(`Bearer ${TOKEN}`);
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem("pagewell.session")).token)).toBe(NEW);
  // The next call to the drive carries the new token, and only it.
  drive.auth.clear();
  await page.evaluate((doc) => window.pagewell.cloud.api(`/documents/${doc}`).catch(() => undefined), DOC);
  expect([...drive.auth]).toEqual([`Bearer ${NEW}`]);
});

test("Print is only offered for drive documents", async ({ page }) => {
  await page.goto("/edit/local");
  await page.waitForFunction(() => window.pagewell?.editor, null, { timeout: 150_000 });
  await expect(page.locator("#print")).toBeHidden();
  await expect(page.locator("#split")).toBeHidden();
});

// ---- Review (PW5): the comments panel, presence and the edit lease, against a faked room ----

const ME = "usr_" + "1".repeat(32);
const BEA = "usr_" + "2".repeat(32);
const comment = (id, body, name = "bea@example.com") => ({ id, author: { kind: "member", id: BEA, name }, body, createdAt: "2026-11-28T09:00:00Z", editedAt: null, deleted: false });
const thread = (id, page, body, extra = {}) => ({ id, documentId: DOC, anchor: { page, rect: [0, 0, 0, 0], quote: null }, version: 1, status: "open", createdAt: "2026-11-28T09:00:00Z", resolvedAt: null, comments: [comment(`cmt_${id}`, body)], ...extra });

async function fakeReview(context) {
  const seen = { posted: [], commands: [], room: null, ticketsAsked: 0 };
  await context.route(`${base}/documents/${DOC}/threads`, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors(req) });
    if (req.method() === "GET") return route.fulfill(json(req, { data: { threads: [thread("thr_1", 2, "<img src=x onerror=\"window.pwned=1\"> looks off")] } }));
    const body = JSON.parse(req.postData() ?? "{}");
    seen.posted.push(body);
    return route.fulfill(json(req, { data: { thread: thread("thr_new", body.anchor.page, body.body, { anchor: body.anchor }) } }, 201));
  });
  await context.route(`${base}/documents/${DOC}/room/ticket`, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors(req) });
    seen.ticketsAsked++;
    return route.fulfill(json(req, { data: { ticket: "t".repeat(43), expiresAt: "2026-11-28T09:01:00Z", canEdit: true, canBreak: true } }, 201));
  });
  await context.routeWebSocket(/\/room\?ticket=/, (ws) => {
    seen.room = ws;
    const send = (e) => ws.send(JSON.stringify(e));
    ws.onMessage((m) => {
      const c = JSON.parse(String(m));
      seen.commands.push(c);
      if (c.type === "lease.break") send({ type: "lease", holder: null, expiresAt: null, mine: false });
      if (c.type === "lease.take") send({ type: "lease", holder: { id: ME, name: "me@example.com" }, expiresAt: "2026-11-28T09:02:00Z", mine: true });
    });
    send({ type: "hello", you: { id: ME, name: "me@example.com" }, canEdit: true, canBreak: true });
    send({ type: "lease", holder: { id: BEA, name: "bea@example.com" }, expiresAt: "2026-11-28T09:02:00Z", mine: false });
    send({ type: "presence", people: [{ id: ME, name: "me@example.com", editing: false }, { id: BEA, name: "bea@example.com", editing: true }] });
  });
  return seen;
}

test("review: @ suggests people with access by name, and choosing one writes their email (PW-95)", async ({ context, page }) => {
  await fakeDrive(context);
  const review = await fakeReview(context);
  let asked = 0;
  await context.route(`${base}/documents/${DOC}/people`, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors(req) });
    asked++;
    return route.fulfill(json(req, { data: { people: [{ name: "Bea Bennett", email: "bea@example.com" }, { name: "Carl <b>Ortiz</b>", email: "carl@example.com" }, { name: null, email: "dee@example.com" }] } }));
  });
  await page.addInitScript(([apiBase, orgId, token]) => sessionStorage.setItem("pagewell.session", JSON.stringify({ token, apiBase, orgId })), [API, ORG, TOKEN]);
  await page.goto(`/edit/${DOC}?org=${ORG}`);
  await page.waitForFunction(() => window.pagewell?.review, null, { timeout: 150_000 });

  const box = page.locator("#comment-body");
  await box.click();
  // Any word of a name matches.
  await box.pressSequentially("Please check @benn");
  const list = page.locator("#comment-form .mention-list");
  await expect(list.getByRole("button")).toHaveText(["Bea Bennett · bea@example.com"]);
  await list.getByRole("button").click();
  await expect(box).toHaveValue("Please check @bea@example.com ");
  await expect(list).toBeHidden();
  // A name is shown as text, never markup; Enter picks the first match; the list is fetched once.
  await box.pressSequentially("and @ca");
  await expect(list.getByRole("button")).toHaveText(["Carl <b>Ortiz</b> · carl@example.com"]);
  await expect(list.locator("b")).toHaveCount(0);
  await box.press("Enter");
  await expect(box).toHaveValue("Please check @bea@example.com and @carl@example.com ");
  // Escape closes it and keeps what was typed.
  await box.pressSequentially("@d");
  await expect(list.getByRole("button")).toHaveText(["dee@example.com"]);
  await box.press("Escape");
  await expect(list).toBeHidden();
  await expect(box).toHaveValue("Please check @bea@example.com and @carl@example.com @d");
  expect(asked).toBe(1);
  await page.locator("#comment-form").getByRole("button", { name: "Comment" }).click();
  await expect.poll(() => review.posted.at(-1)?.body).toBe("Please check @bea@example.com and @carl@example.com @d");
});

test("review: comments show as text, someone else's lease turns Save off, taking over turns it on, and live events arrive", async ({ context, page }) => {
  await fakeDrive(context);
  const review = await fakeReview(context);
  await page.addInitScript(([apiBase, orgId, token]) => sessionStorage.setItem("pagewell.session", JSON.stringify({ token, apiBase, orgId })), [API, ORG, TOKEN]);
  await page.goto(`/edit/${DOC}?org=${ORG}`);
  await page.waitForFunction(() => window.pagewell?.review, null, { timeout: 150_000 });

  // The thread is there, as text: the markup in it is shown, never run.
  const first = page.locator('[data-thread="thr_1"]');
  await expect(first).toContainText('<img src=x onerror="window.pwned=1"> looks off');
  await expect(first.locator("img")).toHaveCount(0);
  expect(await page.evaluate(() => window.pwned)).toBeUndefined();

  // Bea holds the lease: Save is off, and who is here says so.
  await expect(page.locator("#presence")).toHaveText("Also here: bea@example.com (editing)");
  await expect(page.locator("#lease")).toContainText("bea@example.com is editing");
  await expect(page.locator("#save")).toBeDisabled();
  // Taking over breaks the lease; it is free, so this tab takes it, and Save comes back.
  await page.locator("#lease").getByRole("button", { name: "Take over" }).click();
  await expect(page.locator("#save")).toBeEnabled();
  expect(review.commands.map((c) => c.type)).toEqual(["lease.break", "lease.take"]);

  // A comment on page 3, with the words it is about.
  await page.locator("#comment-page").fill("3");
  await page.locator("#comment-quote").fill("payment terms");
  await page.locator("#comment-body").fill("Thirty days, not sixty.");
  await page.locator("#comment-form").getByRole("button", { name: "Comment" }).click();
  await expect(page.locator('[data-thread="thr_new"]')).toContainText("Thirty days, not sixty.");
  expect(review.posted).toEqual([{ anchor: { page: 3, rect: [0, 0, 0, 0], quote: "payment terms" }, body: "Thirty days, not sixty." }]);

  // Someone else's comment arrives live.
  review.room.send(JSON.stringify({ type: "thread", thread: thread("thr_live", 1, "Cover looks good") }));
  await expect(page.locator('[data-thread="thr_live"]')).toContainText("Cover looks good");

  // Saving tells the room the new version.
  await page.evaluate(() => window.pagewell.automation({ tool: "page_delete", args: { pages: [1] } }));
  await page.locator("#save").click();
  await expect(page.locator("#status")).toContainText("Saved version 2");
  await expect.poll(() => review.commands.find((c) => c.type === "version")).toEqual({ type: "version", version: 2 });

  // Another's save offers a reload.
  review.room.send(JSON.stringify({ type: "version", version: 3, by: "bea@example.com" }));
  await expect(page.locator("#newer")).toBeVisible();
  await expect(page.locator("#newer-text")).toHaveText("bea@example.com saved version 3.");
});

// ---- E-sign (PW6): the signer's page, against a faked signing API ----

const STOKEN = "s".repeat(43);
const sbase = `${API}/v1/s/${STOKEN}`;

async function fakeSigning(context, { yourTurn = true, gone = false } = {}) {
  const seen = { codes: 0, verifies: [], submitted: null, declined: null };
  const session = {
    envelope: { title: 'Generated <img src=x onerror="window.pwned=1"> agreement', message: "Please sign by Friday", from: "alice@example.com", orderMode: "parallel", expiresAt: null },
    signer: { name: "Ben Example", email: "ben@example.com", status: "notified", verified: false },
    yourTurn,
    documents: [{ documentId: DOC, name: "Agreement.pdf", pageCount: 5 }],
    fields: [
      { id: "fdl_sig", documentId: DOC, page: 5, rect: [72, 600, 200, 40], kind: "signature", required: true, label: null },
      { id: "fdl_ini", documentId: DOC, page: 1, rect: [500, 700, 60, 30], kind: "initials", required: true, label: null },
      { id: "fdl_date", documentId: DOC, page: 5, rect: [300, 610, 120, 20], kind: "date", required: true, label: null },
      { id: "fdl_ok", documentId: DOC, page: 5, rect: [72, 500, 14, 14], kind: "checkbox", required: false, label: "I have read the terms" },
    ],
    others: [{ name: "Ann Example", status: "signed" }],
  };
  await context.route(`${sbase}**`, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors(req) });
    const path = new URL(req.url()).pathname.replace(`/v1/s/${STOKEN}`, "");
    if (gone) return route.fulfill(json(req, { error: { code: "not_found", message: "Not found", details: {} } }, 404));
    if (path === "" && req.method() === "GET") return route.fulfill(json(req, { data: { session } }));
    if (path === "/code") return seen.codes++, route.fulfill(json(req, { data: { sent: true } }));
    if (path === "/verify") {
      const { code } = JSON.parse(req.postData() ?? "{}");
      seen.verifies.push(code);
      return code === "424242" ? route.fulfill(json(req, { data: { verified: true } })) : route.fulfill(json(req, { error: { code: "validation_failed", message: "wrong", details: { attemptsLeft: 4 } } }, 422));
    }
    if (path === `/documents/${DOC}`) return route.fulfill({ status: 200, contentType: "application/pdf", headers: cors(req), body: fixturePdf(5) });
    if (path === "/submit") return (seen.submitted = JSON.parse(req.postData() ?? "{}")), route.fulfill(json(req, { data: { signed: true, envelopeStatus: "completing" } }));
    if (path === "/decline") return (seen.declined = JSON.parse(req.postData() ?? "{}")), route.fulfill(json(req, { data: { declined: true } }));
    return route.fulfill(json(req, { error: { code: "not_found", message: "Not found", details: {} } }, 404));
  });
  return seen;
}

test("signing: a code, the document as sent, a drawn signature and typed initials, consent, signed", async ({ context, page }) => {
  const seen = await fakeSigning(context);
  await page.goto(`/s/${STOKEN}`);
  await expect(page.locator("#sign-title")).toHaveText('Generated <img src=x onerror="window.pwned=1"> agreement', { timeout: 150_000 });
  expect(await page.evaluate(() => window.pwned)).toBeUndefined();
  await expect(page.locator("#sign-from")).toHaveText("From alice@example.com to Ben Example <ben@example.com>");
  await expect(page.locator("#save")).toBeHidden();

  await page.getByRole("button", { name: "Email me a code" }).click();
  const code = page.getByLabel("Six-digit code");
  await code.fill("000000");
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.locator("#sign-body")).toContainText("4 tries left");
  await code.fill("424242");
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.locator("#status")).toContainText("Agreement.pdf", { timeout: 30_000 });
  expect(seen.codes).toBe(1);
  expect(seen.verifies).toEqual(["000000", "424242"]);

  // Draw the signature; the initials stay typed (from the name); the date is the server's.
  const sig = page.locator('[data-field="fdl_sig"]');
  await sig.getByRole("button", { name: "Draw" }).click();
  const pad = sig.locator("canvas");
  const box = await pad.boundingBox();
  await page.mouse.move(box.x + 20, box.y + 60);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(box.x + 20 + i * 15, box.y + 60 + (i % 2 ? -25 : 25));
  await page.mouse.up();
  await expect(page.locator('[data-field="fdl_ini"] input')).toHaveValue("BE");
  await page.getByLabel("I have read the terms").check();

  await page.getByRole("button", { name: "Sign", exact: true }).click();
  await expect(page.locator("#sign-body")).toContainText("Tick the box");
  expect(seen.submitted).toBeNull();
  await page.locator("#sign-consent").check();
  await page.getByRole("button", { name: "Sign", exact: true }).click();
  await expect(page.locator("#sign-body")).toContainText("You've signed");
  expect(seen.submitted.consent).toBe(true);
  const byField = Object.fromEntries(seen.submitted.values.map((v) => [v.fieldId, v]));
  expect(Object.keys(byField).sort()).toEqual(["fdl_ini", "fdl_ok", "fdl_sig"]);
  expect(byField.fdl_ini.text).toBe("BE");
  expect(byField.fdl_ok.checked).toBe(true);
  expect(Buffer.from(byField.fdl_sig.imagePng, "base64").subarray(1, 4).toString("latin1")).toBe("PNG");
});

test("signing: a spent link says so; a signer waiting for their turn is told; declining sends the reason", async ({ browser }) => {
  for (const [opts, want] of [[{ gone: true }, "doesn't work any more"], [{ yourTurn: false }, "Others sign before you"]]) {
    const context = await browser.newContext();
    await fakeSigning(context, opts);
    const page = await context.newPage();
    await page.goto(`/s/${STOKEN}`);
    await expect(page.locator("body")).toContainText(want, { timeout: 150_000 });
    await context.close();
  }
  const context = await browser.newContext();
  const seen = await fakeSigning(context);
  const page = await context.newPage();
  await page.goto(`/s/${STOKEN}`);
  await page.getByRole("button", { name: "Email me a code" }).click({ timeout: 150_000 });
  await page.getByLabel("Six-digit code").fill("424242");
  await page.getByRole("button", { name: "Verify" }).click();
  await page.getByRole("button", { name: "Decline", exact: true }).click();
  await page.getByLabel("Why you are declining (optional)").fill("Generated reason");
  await page.getByRole("button", { name: "Decline to sign" }).click();
  await expect(page.locator("#sign-body")).toContainText("You declined");
  expect(seen.declined).toEqual({ reason: "Generated reason" });
  await context.close();
});

// ---- Streamed answers (PW-94): asked with Accept: text/event-stream, read piece by piece ----

for (const ending of ["done", "error"]) {
  test(`ask streams: pieces, then ${ending === "done" ? "the cited answer" : "the error, in words"}`, async ({ context, page }) => {
    await fakeDrive(context);
    const accepts = [];
    await context.route(`${base}/ask`, async (route) => {
      const req = route.request();
      if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors(req) });
      accepts.push(req.headers()["accept"]);
      const ev = (event, data) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
      const final = {
        answer: "It is page three [1].",
        citations: [{ n: 1, documentId: DOC, documentName: "Generated.pdf", version: 1, page: 3, quote: "Page 3 of 5" }],
        withoutText: [],
        usage: { asksToday: 4, asksDailyLimit: 50 },
      };
      const body = ev("delta", { text: "It is " }) + ev("delta", { text: "page three [1" }) + ev("delta", { text: "]." }) + (ending === "done" ? ev("done", final) : ev("error", { code: "ai_unavailable", message: "stopped" }));
      return route.fulfill({ status: 200, headers: { ...cors(req), "content-type": "text/event-stream; charset=utf-8" }, body });
    });
    await page.addInitScript(([apiBase, orgId, token]) => sessionStorage.setItem("pagewell.session", JSON.stringify({ token, apiBase, orgId })), [API, ORG, TOKEN]);
    await page.goto(`/edit/${DOC}?org=${ORG}`);
    await page.waitForFunction(() => window.pagewell?.ask, null, { timeout: 150_000 });
    await page.locator("#ask-toggle").click();
    await page.locator("#ask-question").fill("Which page is this?");
    await page.locator("#ask-form button[type=submit]").click();
    const item = page.locator("#ask-log .ask-item").first();
    if (ending === "done") {
      await expect(item.locator("button.cite")).toHaveCount(1);
      await expect(item.locator(".ask-a")).toContainText("It is page three");
      await expect(item).toContainText("4 of 50 questions today");
    } else {
      await expect(item.locator(".error")).toContainText("isn't available right now");
    }
    expect(accepts).toEqual(["text/event-stream"]);
  });
}

test("withoutMarkers hides citation markers, including one still being written", async ({ page }) => {
  await page.goto(`/edit/local`);
  const out = await page.evaluate(async () => {
    const { withoutMarkers } = await import("/ask.js");
    return [withoutMarkers("Due Friday [1]. Paid [2"), withoutMarkers("Total [12] is"), withoutMarkers("A [")];
  });
  expect(out).toEqual(["Due Friday. Paid", "Total is", "A"]);
});

// ---- Ask (PW8): the answer with citations; a citation shows its page with the quote highlighted ----

test("ask: missing text is stored first, the answer shows as text with citations, and a citation shows its page highlighted", async ({ context, page }) => {
  const drive = await fakeDrive(context);
  const asked = [];
  await context.route(`${base}/ask`, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors(req) });
    asked.push({ body: JSON.parse(req.postData() ?? "{}"), textsStoredBefore: drive.texts.length });
    return route.fulfill(
      json(req, {
        data: {
          answer: 'It is page three of five <img src=x onerror="window.pwned=1"> [1]. Unknown marker [7].',
          citations: [{ n: 1, documentId: DOC, documentName: "Generated.pdf", version: 1, page: 3, quote: "Page 3 of 5" }],
          withoutText: [],
          usage: { asksToday: 3, asksDailyLimit: 50 },
        },
      }),
    );
  });
  await page.addInitScript(([apiBase, orgId, token]) => sessionStorage.setItem("pagewell.session", JSON.stringify({ token, apiBase, orgId })), [API, ORG, TOKEN]);
  await page.goto(`/edit/${DOC}?org=${ORG}`);
  await page.waitForFunction(() => window.pagewell?.ask, null, { timeout: 150_000 });

  await page.locator("#ask-toggle").click();
  await expect(page.locator("#ask")).toBeVisible();
  await page.locator("#ask-question").fill("Which page is this?");
  await page.locator("#ask-form button[type=submit]").click();

  const item = page.locator("#ask-log .ask-item").first();
  await expect(item.locator(".ask-a")).toContainText('It is page three of five <img src=x onerror="window.pwned=1">');
  await expect(item.locator("img")).toHaveCount(0);
  expect(await page.evaluate(() => window.pwned)).toBeUndefined();
  await expect(item.locator("button.cite")).toHaveCount(1);
  await expect(item.locator(".ask-a")).toContainText("Unknown marker [7]");
  await expect(item).toContainText("3 of 50 questions today");
  // The text was extracted and stored before the question went out, and the question named this document.
  expect(asked).toEqual([{ body: { question: "Which page is this?", documentIds: [DOC] }, textsStoredBefore: 1 }]);
  expect(drive.texts[0].pages).toHaveLength(5);

  // The first citation opens by itself: page 3, rendered, with the quote highlighted.
  const frame = page.locator('#ask-preview .ask-page[data-page="3"]');
  await expect(frame.locator("img")).toBeVisible();
  // The editor itself shows the cited page (PW-115, through the bridge's goToPage).
  await expect.poll(() => page.evaluate(() => window.pagewell.editor.viewState().then((v) => v?.page))).toBe(3);
  await expect(frame.locator(".ask-mark").first()).toBeVisible();
  await expect(page.locator("#ask-preview")).toContainText("“Page 3 of 5”");
  // Clicking the citation shows it again.
  await page.locator("#ask-preview").evaluate((n) => n.replaceChildren());
  await item.locator("button.cite").click();
  await expect(frame.locator(".ask-mark").first()).toBeVisible();
});

// ---- Edit by chat (PW9): the assistant's scripted scenarios on the real engine ----

/** A scripted assistant: each /agent call takes the next reply (a function of the request, or a message). */
async function fakeAgent(context, replies) {
  const seen = { steps: [], threads: [], envelopes: [], sent: [] };
  const next = [...replies];
  await context.route(`${base}/agent`, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors(req) });
    const body = JSON.parse(req.postData() ?? "{}");
    seen.steps.push(body);
    const r = next.shift() ?? { content: "Done.", tool_calls: [] };
    const message = typeof r === "function" ? r(body) : r;
    const tool_calls = (message.tool_calls ?? []).map((c, i) => ({ id: `call_${seen.steps.length}_${i}`, kind: ["add_comment", "request_signature"].includes(c.name) ? "server" : ["get_document_info", "read_pages", "find_text", "list_form_fields"].includes(c.name) ? "read" : "edit", confirm: ["delete_pages", "apply_redactions", "request_signature"].includes(c.name), ...c }));
    return route.fulfill(json(req, { data: { message: { role: "assistant", content: message.content ?? "", tool_calls }, usage: { stepsToday: seen.steps.length, stepsDailyLimit: 200 } } }));
  });
  await context.route(`${base}/documents/${DOC}/threads`, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors(req) });
    if (req.method() === "GET") return route.fulfill(json(req, { data: { threads: [] } }));
    seen.threads.push(JSON.parse(req.postData() ?? "{}"));
    return route.fulfill(json(req, { data: { thread: { id: "thr_agent" } } }, 201));
  });
  await context.route(`${base}/envelopes**`, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors(req) });
    if (req.url().endsWith("/send")) {
      seen.sent.push(req.url());
      return route.fulfill(json(req, { data: { envelope: { id: "env_1", status: "sent" } } }));
    }
    seen.envelopes.push(JSON.parse(req.postData() ?? "{}"));
    return route.fulfill(json(req, { data: { envelope: { id: "env_1", status: "draft" } } }, 201));
  });
  return seen;
}

async function openAssistant(page) {
  await page.addInitScript(([apiBase, orgId, token]) => sessionStorage.setItem("pagewell.session", JSON.stringify({ token, apiBase, orgId })), [API, ORG, TOKEN]);
  await page.goto(`/edit/${DOC}?org=${ORG}`);
  await page.waitForFunction(() => window.pagewell?.assistant, null, { timeout: 150_000 });
  await page.locator("#ask-toggle").click();
  await page.locator("#tab-edit").click();
}

async function tell(page, text) {
  await page.locator("#edit-request").fill(text);
  await page.locator("#edit-form button[type=submit]").click();
}

const pageText = (page, n) => page.evaluate(async (p) => (await window.pagewell.automation({ tool: "text_extract", args: { pages: [p] } })).result[0].pages[0].text, n);
const toolResults = (step) => step.messages.filter((m) => m.role === "tool").map((m) => [m.name, JSON.parse(m.content)]);

test("assistant: reorder and rotate run on the document, each step can be undone, and the save records the assistant's tools", async ({ context, page }) => {
  const drive = await fakeDrive(context);
  const agent = await fakeAgent(context, [{ content: "", tool_calls: [{ name: "move_pages", arguments: { pages: [4], to: 1 } }, { name: "rotate_pages", arguments: { pages: [2], degrees: 90 } }] }, { content: "Moved page 4 to the front and rotated page 2." }]);
  await openAssistant(page);
  await tell(page, "Move page 4 to the front and rotate page 2");
  await expect(page.locator("#edit-log .assistant")).toHaveText("Moved page 4 to the front and rotated page 2.");
  const steps = page.locator("#edit-log .step");
  await expect(steps).toHaveCount(2);
  await expect(steps.nth(0)).toContainText("Move page 4 to position 1");
  await expect(steps.nth(1)).toContainText("Rotate page 2 by 90°");
  await expect(steps.nth(0).locator(".step-state")).toHaveText("Changed");
  // Any change can be undone (PW-98).
  await expect(steps.nth(0).locator("button.undo-step")).toBeEnabled();
  await expect(steps.nth(1).locator("button.undo-step")).toBeEnabled();
  expect(await pageText(page, 1)).toContain("Page 4 of 5");
  // The second step got both results, and the page count.
  expect(toolResults(agent.steps[1]).map(([n, r]) => [n, r.ok, r.changed])).toEqual([["move_pages", true, true], ["rotate_pages", true, true]]);
  expect(agent.steps[0].context.pageCount).toBe(5);
  expect(agent.steps[0].documentId).toBe(DOC);

  await steps.nth(1).locator("button.undo-step").click();
  await expect(steps.nth(1)).toHaveClass(/undone/);
  await expect(steps.nth(0).locator("button.undo-step")).toBeEnabled();
  await page.locator("#save").click();
  await expect.poll(() => drive.saves.length).toBe(1);
  expect(drive.saves[0].provenance).toEqual({ agent: "assistant", conversation: expect.stringMatching(/^conv_[0-9a-f]{24}$/), tools: [{ name: "move_pages", args: { pages: [4], to: 1 } }] });
  // After the save the record starts again: a plain save carries none.
  await expect(steps.nth(0).locator("button.undo-step")).toBeDisabled();
});

test("assistant: undoing an earlier step makes the later ones again, and the save records what is left (PW-98)", async ({ context, page }) => {
  const drive = await fakeDrive(context);
  await fakeAgent(context, [
    { content: "", tool_calls: [{ name: "move_pages", arguments: { pages: [4], to: 1 } }, { name: "move_pages", arguments: { pages: [5], to: 2 } }, { name: "rotate_pages", arguments: { pages: [3], degrees: 90 } }] },
    { content: "Done." },
  ]);
  await openAssistant(page);
  await tell(page, "Rearrange it");
  const steps = page.locator("#edit-log .step");
  await expect(steps).toHaveCount(3);
  await expect(page.locator("#edit-log .assistant")).toHaveText("Done.");
  // 4,1,2,3,5 then 4,5,1,2,3.
  expect(await pageText(page, 2)).toContain("Page 5 of 5");
  await expect(steps.nth(0).locator("button.undo-step")).toHaveAttribute("title", "Undo this change; the 2 changes after it will be made again");

  await steps.nth(0).locator("button.undo-step").click();
  await expect(steps.nth(0)).toHaveClass(/undone/);
  await expect(steps.nth(1).locator(".step-state")).toHaveText("Changed (made again)");
  await expect(steps.nth(2).locator(".step-state")).toHaveText("Changed (made again)");
  // Without the first move: 1,5,2,3,4.
  expect(await pageText(page, 1)).toContain("Page 1 of 5");
  expect(await pageText(page, 2)).toContain("Page 5 of 5");
  expect(await pageText(page, 5)).toContain("Page 4 of 5");
  await expect(steps.nth(2).locator("button.undo-step")).toHaveAttribute("title", "Undo this change");

  await page.locator("#save").click();
  await expect.poll(() => drive.saves.length).toBe(1);
  expect(drive.saves[0].provenance.tools).toEqual([
    { name: "move_pages", args: { pages: [5], to: 2 } },
    { name: "rotate_pages", args: { pages: [3], degrees: 90 } },
  ]);
});

test("assistant: fills a form after reading its fields", async ({ context, page }) => {
  await fakeDrive(context, { form: true });
  const agent = await fakeAgent(context, [
    { content: "", tool_calls: [{ name: "list_form_fields", arguments: {} }] },
    (body) => {
      const fields = toolResults(body)[0][1].result[0].fields.map((f) => f.name);
      // Quoted the way real models sometimes do: the editor takes the quotes off.
      return { content: "", tool_calls: [{ name: "fill_form", arguments: { values: { [`'${fields[0]}'`]: "Ann Example", [`\u201c${fields[1]}\u201d`]: "'Example Ltd'" } } }] };
    },
    { content: "Filled in Full name and Company." },
  ]);
  await openAssistant(page);
  await tell(page, "Fill in my name, Ann Example, and company, Example Ltd");
  await expect(page.locator("#edit-log .assistant")).toHaveText("Filled in Full name and Company.");
  await expect(page.locator('#edit-log .step[data-tool="fill_form"] .step-state')).toHaveText("Changed");
  const values = await page.evaluate(async () => (await window.pagewell.automation({ tool: "form_fields", args: {} })).result[0].fields.map((f) => [f.name, f.value]));
  expect(values).toEqual([["Full name", "Ann Example"], ["Company", "Example Ltd"]]);
  expect(agent.steps).toHaveLength(3);
});

test("assistant: adds a comment through the review API", async ({ context, page }) => {
  await fakeDrive(context);
  const agent = await fakeAgent(context, [{ content: "", tool_calls: [{ name: "add_comment", arguments: { page: 2, text: "Check the totals here.", quote: "placeholder line 1" } }] }, { content: "Added a comment on page 2." }]);
  await openAssistant(page);
  await tell(page, "Leave a note on page 2 to check the totals");
  await expect(page.locator("#edit-log .assistant")).toHaveText("Added a comment on page 2.");
  expect(agent.threads).toEqual([{ anchor: { page: 2, rect: [0, 0, 0, 0], quote: "placeholder line 1" }, body: "Check the totals here." }]);
  await expect(page.locator('#edit-log .step[data-tool="add_comment"] .step-state')).toHaveText("Done");
});

test("assistant: redacting a term asks first; no leaves it, yes removes it", async ({ context, page }) => {
  await fakeDrive(context);
  const agent = await fakeAgent(context, [
    { content: "", tool_calls: [{ name: "mark_redaction", arguments: { find: "placeholder line 3" } }, { name: "apply_redactions", arguments: {} }] },
    { content: "OK, I left the marks but did not apply them." },
    { content: "", tool_calls: [{ name: "apply_redactions", arguments: {} }] },
    { content: "Redacted it." },
  ]);
  await openAssistant(page);
  await tell(page, "Redact 'placeholder line 3' everywhere");
  const confirm = page.locator('#edit-log .step.confirm[data-tool="apply_redactions"]').first();
  await expect(confirm).toContainText("removed for good");
  await confirm.getByRole("button", { name: "No" }).click();
  await expect(page.locator("#edit-log .assistant").first()).toHaveText("OK, I left the marks but did not apply them.");
  expect(toolResults(agent.steps[1]).find(([n]) => n === "apply_redactions")[1]).toMatchObject({ ok: false, declined: true });
  expect(await pageText(page, 1)).toContain("placeholder line 3");

  await tell(page, "Yes, apply it");
  await page.locator('#edit-log .step.confirm[data-tool="apply_redactions"]').nth(1).getByRole("button", { name: "Yes, do it" }).click();
  await expect(page.locator("#edit-log .assistant").nth(1)).toHaveText("Redacted it.");
  expect(await pageText(page, 1)).not.toContain("placeholder line 3");
  expect(await pageText(page, 1)).toContain("placeholder line 4");
});

test("assistant: requesting a signature asks first, then sends the saved document", async ({ context, page }) => {
  await fakeDrive(context);
  const agent = await fakeAgent(context, [{ content: "", tool_calls: [{ name: "request_signature", arguments: { signers: [{ name: "Ann Example", email: "ann@example.com" }], message: "Please sign" } }] }, { content: "Sent it to Ann for signature." }]);
  await openAssistant(page);
  await tell(page, "Send this to Ann Example, ann@example.com, to sign");
  const confirm = page.locator('#edit-log .step.confirm[data-tool="request_signature"]');
  await expect(confirm).toContainText("Send this document for signature to Ann Example <ann@example.com>");
  expect(agent.envelopes).toHaveLength(0);
  await confirm.getByRole("button", { name: "Yes, do it" }).click();
  await expect(page.locator("#edit-log .assistant")).toHaveText("Sent it to Ann for signature.");
  expect(agent.envelopes[0]).toMatchObject({ message: "Please sign", documents: [{ documentId: DOC }], signers: [{ name: "Ann Example", email: "ann@example.com", order: 1 }] });
  expect(agent.envelopes[0].fields.map((f) => [f.kind, f.page])).toEqual([["signature", 5], ["date", 5]]);
  expect(agent.sent).toEqual([`${base}/envelopes/env_1/send`]);
});

// ---- Spaces (PW10): a visitor's page, no account ----

test("readingClock counts a visible, open document per page, at most a minute per report (PW-97, PW-115)", async ({ page }) => {
  await page.goto(`/edit/local`);
  const sent = await page.evaluate(async () => {
    const { readingClock } = await import("/space.js");
    let t = 0;
    const out = [];
    const c = readingClock((doc, pages) => out.push([doc, pages]), () => t, true);
    c.switchTo("a");
    t = 10_000;
    c.page(2); // 10 s on an unknown page, then page 2
    t = 25_500;
    c.flush(); // 15.5 s on page 2: 15 sent, the half second kept
    t = 30_000;
    c.visibility(false); // 4.5 + 0.5 = 5 s more on page 2
    t = 500_000;
    c.visibility(true); // hidden time is not counted
    t = 503_000;
    c.switchTo("b"); // 3 s on a's page 2; b starts on page 0
    t = 900_000;
    c.flush(); // a long gap: at most 60
    c.flush(); // nothing left
    return out;
  });
  expect(sent).toEqual([
    ["a", [{ page: 2, seconds: 15 }, { page: 0, seconds: 10 }]],
    ["a", [{ page: 2, seconds: 5 }]],
    ["a", [{ page: 2, seconds: 3 }]],
    ["b", [{ page: 0, seconds: 60 }]],
  ]);
});

test("space: a visitor sees the documents, asks, and a citation opens the cited document at its page, highlighted", async ({ context, page }) => {
  const SPACE_TOKEN = "S".repeat(43);
  const sbase = `${API}/v1/spaces/${SPACE_TOKEN}`;
  const D1 = "doc_" + "1".repeat(32);
  const D2 = "doc_" + "2".repeat(32);
  const seen = { headers: [], asks: [], opened: [] };
  const spaceCors = (req) => ({ ...cors(req), "access-control-allow-headers": "content-type, x-pagewell-visitor, x-pagewell-visitor-name" });
  await context.route(`${sbase}**`, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: spaceCors(req) });
    seen.headers.push(req.headers());
    const path = new URL(req.url()).pathname.replace(`/v1/spaces/${SPACE_TOKEN}`, "");
    if (path === "") return route.fulfill({ status: 200, contentType: "application/json", headers: spaceCors(req), body: JSON.stringify({ data: { name: "Generated deal room", summary: "Two generated documents.", from: "owner@example.com", documents: [{ id: D1, name: "Pricing.pdf", pageCount: 2 }, { id: D2, name: "Security.pdf", pageCount: 3 }] } }) });
    if (path.endsWith("/content")) {
      seen.opened.push(path.split("/")[2]);
      return route.fulfill({ status: 200, contentType: "application/pdf", headers: spaceCors(req), body: fixturePdf(path.includes(D1) ? 2 : 3) });
    }
    if (path === "/time") {
      seen.time = [...(seen.time ?? []), JSON.parse(req.postData() ?? "{}")];
      return route.fulfill({ status: 204, headers: spaceCors(req) });
    }
    if (path === "/ask") {
      seen.asks.push(JSON.parse(req.postData() ?? "{}"));
      seen.accepts = [...(seen.accepts ?? []), req.headers()["accept"]];
      const answer = { answer: "It is on page two of the security document [1].", citations: [{ n: 1, documentId: D2, documentName: "Security.pdf", version: 1, page: 2, quote: "Page 2 of 3" }] };
      // Streamed (PW-96): pieces, then the cited answer.
      const ev = (event, data) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
      const body = ev("delta", { text: "It is on page two " }) + ev("delta", { text: "of the security document [1]." }) + ev("done", answer);
      return route.fulfill({ status: 200, contentType: "text/event-stream; charset=utf-8", headers: spaceCors(req), body });
    }
    return route.fulfill({ status: 404, headers: spaceCors(req), body: "{}" });
  });
  await page.goto(`/space/${SPACE_TOKEN}`);
  await page.waitForFunction(() => window.pagewell?.space, null, { timeout: 150_000 });
  await expect(page.locator("#space-name")).toHaveText("Generated deal room");
  await expect(page.locator("#space-from")).toHaveText("Shared by owner@example.com");
  await expect(page.locator("#space-summary")).toHaveText("Two generated documents.");
  await expect(page.locator("#space-docs button")).toHaveText(["Pricing.pdf", "Security.pdf"]);
  await expect(page.locator('#space-docs button[data-doc="' + D1 + '"]')).toHaveAttribute("aria-current", "true");
  await expect(page.locator("#save")).toBeHidden();

  // Read the first document a moment, so it has whole seconds to report (PW-97).
  await page.waitForTimeout(1_500);
  await page.locator("#space-visitor").fill("Gina");
  await page.locator("#space-question").fill("Where is the security page?");
  await page.locator("#space-form button[type=submit]").click();
  await expect(page.locator("#space-log .ask-a")).toContainText("It is on page two of the security document");
  // The citation opened the other document and shows its page 2 highlighted.
  await expect(page.locator('#space-docs button[data-doc="' + D2 + '"]')).toHaveAttribute("aria-current", "true");
  const frame = page.locator('#space-preview .ask-page[data-page="2"]');
  await expect(frame.locator(".ask-mark").first()).toBeVisible();
  expect(seen.asks).toEqual([{ question: "Where is the security page?" }]);
  expect(seen.accepts).toEqual(["text/event-stream"]);
  // Time read (PW-97): opening the cited document reports the time spent on the first one.
  // Per page now (PW-115): the first document's first page, as the editor reports it.
  await expect.poll(() => (seen.time ?? []).find((t) => t.documentId === D1)?.pages?.map((p) => p.page), { timeout: 30_000 }).toContain(1);
  expect((seen.time ?? []).every((t) => t.pages.every((p) => p.seconds >= 1 && p.seconds <= 60))).toBe(true);
  expect(seen.opened).toEqual([D1, D2]);
  // The visitor's id and name go with each request; no session or token ever does.
  const visitors = new Set(seen.headers.map((h) => h["x-pagewell-visitor"]));
  expect(visitors.size).toBe(1);
  expect([...visitors][0]).toMatch(/^v_[0-9a-f]{32}$/);
  expect(seen.headers.at(-1)["x-pagewell-visitor-name"]).toBe("Gina");
  expect(seen.headers.every((h) => !h.authorization && !h.cookie)).toBe(true);
});
