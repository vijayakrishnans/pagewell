// The public site's build (PW11): the pricing page's numbers come from the contracts, every page
// is filled, every internal link leads to a built page, and nothing on a page needs a script or
// an inline style (the worker's CSP allows neither).
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, statSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { build, constant, frontMatter, quota, quotas } from "./build.mjs";

test("quotas are read from the contracts, including power expressions", () => {
  assert.equal(quota("x.ts", "X", "a", "export const X = { a: 2 * 1024 ** 3, b: 7 } as const;"), 2 * 1024 ** 3);
  assert.equal(quota("x.ts", "X", "b", "export const X = { a: 2 * 1024 ** 3, b: 7 } as const;"), 7);
  assert.throws(() => quota("x.ts", "X", "c", "export const X = { a: 1 } as const;"), /X\.c not found/);
  assert.throws(() => quota("x.ts", "X", "a", "export const X = { a: process.exit() } as const;"), /not found|not a plain number/);
  assert.equal(constant("x.ts", "N", "export const N = 30;"), 30);
  const q = quotas();
  assert.match(q.STORAGE, /^\d+(\.\d+)? (GB|MB)$/);
  assert.match(q.ASKS_DAILY, /^\d+$/);
});

test("a page needs a title and a description", () => {
  assert.throws(() => frontMatter("<h1>x</h1>"), /front-matter/);
  assert.throws(() => frontMatter("<!--\ntitle: x\n-->\n<h1>x</h1>"), /description/);
  assert.deepEqual(frontMatter("<!--\ntitle: T\ndescription: D\n-->\n<p>b</p>").meta, { title: "T", description: "D" });
});

test("the built site: filled pages, live internal links, no scripts or inline styles", () => {
  const out = mkdtempSync(join(tmpdir(), "pagewell-site-"));
  try {
    const built = build(out);
    for (const p of ["/", "/pricing/", "/docs/", "/mcp/", "/compare/", "/docs/security/", "/docs/e-signatures/"]) assert.ok(built.includes(p), `missing ${p}`);
    const files = [];
    const walk = (d) => {
      for (const n of readdirSync(d)) {
        const f = join(d, n);
        if (statSync(f).isDirectory()) walk(f);
        else if (n.endsWith(".html")) files.push(f);
      }
    };
    walk(out);
    const pricing = readFileSync(join(out, "pricing/index.html"), "utf8");
    const q = quotas();
    assert.ok(pricing.includes(`${q.STORAGE} per organization`));
    assert.ok(pricing.includes(`${q.ASKS_DAILY} questions a day`));
    for (const f of files) {
      const html = readFileSync(f, "utf8");
      assert.doesNotMatch(html, /\{\{[A-Za-z_]+\}\}/, `${f}: unfilled placeholder`);
      assert.doesNotMatch(html, /<script|\son[a-z]+=|\sstyle=/i, `${f}: script, handler or inline style`);
      assert.doesNotMatch(html, /art\s*craft|pdf\s*craft/i, `${f}: a mark that must not show`);
      assert.match(html, /<title>[^<]+<\/title>/);
      for (const [, href] of html.matchAll(/href="(\/[^"#]*)"/g)) {
        const target = href.endsWith("/") ? join(out, href, "index.html") : join(out, href);
        assert.ok(statSync(target, { throwIfNoEntry: false }), `${f}: broken link ${href}`);
      }
    }
    // Links into the product are left for the worker to fill per environment.
    assert.ok(readFileSync(join(out, "index.html"), "utf8").includes('href="__EDITOR__/edit/local"'));
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test("the sitemap, robots.txt, the social card and each page's Open Graph tags (PW-88)", () => {
  const out = mkdtempSync(join(tmpdir(), "pagewell-site-"));
  try {
    const built = build(out);
    const xml = readFileSync(join(out, "sitemap.xml"), "utf8");
    const locs = [...xml.matchAll(/<loc>__SITE__([^<]*)<\/loc>/g)].map((m) => m[1]);
    assert.deepEqual(locs, built.filter((p) => p !== "/404"));
    assert.match(readFileSync(join(out, "robots.txt"), "utf8"), /^Sitemap: __SITE__\/sitemap\.xml$/m);
    const card = readFileSync(join(out, "social-card.png"));
    assert.deepEqual([...card.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
    assert.deepEqual([card.readUInt32BE(16), card.readUInt32BE(20)], [1200, 630]);
    const pricing = readFileSync(join(out, "pricing/index.html"), "utf8");
    assert.match(pricing, /<link rel="canonical" href="__SITE__\/pricing\/">/);
    assert.match(pricing, /<meta property="og:url" content="__SITE__\/pricing\/">/);
    assert.match(pricing, /<meta property="og:image" content="__SITE__\/social-card\.png">/);
    assert.match(pricing, /<meta property="og:title" content="[^"]+">/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
