// The PDF features the editor gets from the engine (PW11 verifies the feature-matrix rows): view,
// search, organize, and forms fill and author — run in the browser editor on generated documents,
// through the same automation surface the editor's tools and the assistant use. Merge and split
// name files, which the browser has none of; they run as runner jobs (containers/pdf-runner).
import { expect, test } from "@playwright/test";

import { fixturePdf } from "../../../apps/editor-web/scripts/fixture.mjs";

const run = (page, tool, args = {}) => page.evaluate(([tool, args]) => window.pagewell.automation({ tool, args }), [tool, args]);
const info = async (page) => (await run(page, "doc_inspect")).result[0].document;
const pageText = async (page, n) => (await run(page, "text_extract", { pages: [n] })).result[0].pages[0].text;

async function open(page, name, bytes) {
  await page.goto("/edit/local");
  await page.waitForFunction(() => window.pagewell?.editor, null, { timeout: 150_000 });
  await page.locator("#open").setInputFiles({ name, mimeType: "application/pdf", buffer: bytes });
  await expect(page.locator("#status")).toContainText(name);
  await expect.poll(async () => (await info(page))?.name, { timeout: 30_000 }).toBe(name);
}

test("view and search: a page renders, and text is found on the right pages with positions", async ({ page }) => {
  await open(page, "view.pdf", fixturePdf(4));
  const png = (await run(page, "page_render", { page: 3, dpi: 36 })).result.find((c) => c.type === "image/png");
  expect(png?.data?.length).toBeGreaterThan(200);
  const bytes = Buffer.from(png.data, "base64");
  expect(bytes.subarray(1, 4).toString("latin1")).toBe("PNG");
  // US Letter at 36 dpi is 306 × 396.
  expect(bytes.readUInt32BE(16)).toBe(306);
  expect(bytes.readUInt32BE(20)).toBe(396);

  const found = (await run(page, "text_find", { query: "Page 3 of 4" })).result[0];
  expect(found.matches.map((m) => m.page)).toEqual([3]);
  expect(found.matches[0].rects.length).toBeGreaterThan(0);
  const all = (await run(page, "text_find", { query: "Pagewell fixture" })).result[0];
  expect(all.matches.map((m) => m.page)).toEqual([1, 2, 3, 4]);
  expect((await run(page, "text_find", { query: "not in this document" })).result[0].matches).toEqual([]);
});

test("organize: move, insert a blank page, duplicate, rotate and delete, each undoable", async ({ page }) => {
  await open(page, "organize.pdf", fixturePdf(4));
  await run(page, "page_move", { pages: [4], to: 1 });
  expect(await pageText(page, 1)).toContain("Page 4 of 4");
  expect(await pageText(page, 2)).toContain("Page 1 of 4");

  await run(page, "page_insert_blank", { at: 2 });
  expect((await info(page)).pages).toBe(5);
  expect((await pageText(page, 2)).trim()).toBe("");

  await run(page, "page_duplicate", { pages: [1], at: 6 });
  expect((await info(page)).pages).toBe(6);
  expect(await pageText(page, 6)).toContain("Page 4 of 4");

  const rotated = await run(page, "page_rotate", { pages: [3], degrees: 90 });
  expect(rotated.changed).toBe(true);
  const sideways = Buffer.from((await run(page, "page_render", { page: 3, dpi: 36 })).result.find((c) => c.type === "image/png").data, "base64");
  expect(sideways.readUInt32BE(16)).toBe(396);

  await run(page, "page_delete", { pages: [2] });
  expect((await info(page)).pages).toBe(5);

  // Undo walks back one step at a time: the delete, then the rotation.
  await page.locator("#undo").click();
  await expect.poll(async () => (await info(page)).pages).toBe(6);
  await page.locator("#undo").click();
  await expect
    .poll(async () => Buffer.from((await run(page, "page_render", { page: 3, dpi: 36 })).result.find((c) => c.type === "image/png").data, "base64").readUInt32BE(16))
    .toBe(306);
});

test("forms: fields are listed and filled, a new field is authored, and the values survive a save", async ({ page }) => {
  await page.addInitScript(() => {
    delete window.showSaveFilePicker;
  });
  await open(page, "form.pdf", fixturePdf(2, { form: true }));
  const names = async () => (await run(page, "form_fields")).result[0].fields.map((f) => [f.name, f.value ?? ""]);
  expect((await names()).map(([n]) => n)).toEqual(expect.arrayContaining(["Full name", "Company"]));

  await run(page, "form_fill", { values: { "Full name": "Ada Example", Company: "Example Ltd" } });
  expect(await names()).toEqual(expect.arrayContaining([["Full name", "Ada Example"], ["Company", "Example Ltd"]]));

  const added = await run(page, "form_add_field", { page: 2, type: "text", name: "Reference", rect: [72, 600, 300, 624] });
  expect(added.changed).toBe(true);
  await run(page, "form_fill", { values: { Reference: "PW-11" } });
  expect(await names()).toEqual(expect.arrayContaining([["Reference", "PW-11"]]));

  const download = page.waitForEvent("download");
  await page.locator("#save").click();
  const saved = await (await download).createReadStream().then(async (s) => Buffer.concat(await s.toArray()));
  // Reopen the saved bytes: the values are in the file, not only in the editor.
  await open(page, "form-saved.pdf", saved);
  expect(await names()).toEqual(expect.arrayContaining([["Full name", "Ada Example"], ["Company", "Example Ltd"], ["Reference", "PW-11"]]));
});
