// Builds the public site into dist/: every pages/**/*.html (a body fragment with a front-matter
// comment) goes into layout.html at pages/<path>/index.html. The pricing page's quotas are read
// from the contracts here, so the page cannot drift from what the workers enforce. A missing
// quota fails the build. Links to the editor, console and API are placeholders the worker fills.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const contracts = resolve(root, "../../packages/contracts/src");

/** A number from a contracts constant, e.g. quota("ai.ts", "AI_FREE_TIER", "asksDaily"). */
export function quota(file, constant, key, source = readFileSync(join(contracts, file), "utf8")) {
  const block = source.match(new RegExp(`export const ${constant}\\s*=\\s*\\{([\\s\\S]*?)\\}\\s*as const`));
  if (!block) throw new Error(`${constant} not found in ${file}`);
  const m = block[1].match(new RegExp(`\\b${key}\\s*:\\s*([0-9*\\s.]+)`));
  if (!m) throw new Error(`${constant}.${key} not found in ${file}`);
  const expr = m[1].trim();
  // Only digits, dots, spaces and * (so * and **) reach the evaluation: arithmetic, nothing else.
  if (!/^[0-9.\s*]+$/.test(expr)) throw new Error(`${constant}.${key} is not a plain number: ${expr}`);
  const n = Function(`"use strict"; return (${expr});`)();
  if (!Number.isFinite(n) || n <= 0) throw new Error(`${constant}.${key} is not a positive number: ${expr}`);
  return n;
}

/** A plain numeric `export const NAME = 123;` from the contracts. */
export function constant(file, name, source = readFileSync(join(contracts, file), "utf8")) {
  const m = source.match(new RegExp(`export const ${name}\\s*=\\s*([0-9]+)\\s*;`));
  if (!m) throw new Error(`${name} not found in ${file}`);
  return Number(m[1]);
}

const fmtBytes = (n) => (n >= 1024 ** 3 ? `${n / 1024 ** 3} GB` : `${n / 1024 ** 2} MB`);

export function quotas() {
  return {
    STORAGE: fmtBytes(quota("files.ts", "FILES_FREE_TIER", "storageBytes")),
    MAX_FILE: fmtBytes(quota("files.ts", "FILES_FREE_TIER", "maxFileBytes")),
    VERSIONS: String(quota("files.ts", "FILES_FREE_TIER", "versionsPerDocument")),
    ASKS_DAILY: String(quota("ai.ts", "AI_FREE_TIER", "asksDaily")),
    AGENT_DAILY: String(quota("agent.ts", "AGENT_FREE_TIER", "stepsDaily")),
    PAGES_PER_JOB: String(quota("jobs.ts", "JOBS_FREE_TIER", "pagesPerJob")),
    CONCURRENT_JOBS: String(quota("jobs.ts", "JOBS_FREE_TIER", "concurrent")),
    SIGN_DOCS: String(quota("sign.ts", "SIGN_LIMITS", "documents")),
    SIGN_SIGNERS: String(quota("sign.ts", "SIGN_LIMITS", "signers")),
    SIGN_LINK_DAYS: String(quota("sign.ts", "SIGN_LIMITS", "linkTtlDays")),
    TRASH_DAYS: String(constant("files.ts", "TRASH_RETENTION_DAYS")),
    SPACE_LINK_DAYS: String(quota("spaces.ts", "SPACE_LIMITS", "defaultLinkDays")),
    SPACE_ASKS_DAILY: String(quota("spaces.ts", "SPACE_LIMITS", "asksDaily")),
  };
}

/** `<!-- title: …\ndescription: … -->` at the top of a page. */
export function frontMatter(page) {
  const m = page.match(/^<!--([\s\S]*?)-->\s*/);
  if (!m) throw new Error("a page must start with a front-matter comment");
  const meta = Object.fromEntries(
    m[1]
      .split("\n")
      .map((l) => l.match(/^\s*([a-z]+):\s*(.+?)\s*$/))
      .filter(Boolean)
      .map((x) => [x[1], x[2]]),
  );
  if (!meta.title || !meta.description) throw new Error("a page needs a title and a description");
  return { meta, body: page.slice(m[0].length) };
}

const escapeHtml = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function render(layout, page, path, values) {
  const { meta, body } = frontMatter(page);
  let html = layout
    .replaceAll("{{title}}", escapeHtml(meta.title))
    .replaceAll("{{description}}", escapeHtml(meta.description))
    .replace("{{content}}", body);
  for (const [k, v] of Object.entries(values)) html = html.replaceAll(`{{${k}}}`, escapeHtml(v));
  // The current section is marked in the navigation.
  const section = path === "/" ? "/" : `/${path.split("/")[1]}/`;
  html = html.replace(`href="${section}" data-nav`, `href="${section}" data-nav aria-current="page"`);
  // And the current help topic in the help pages' own navigation.
  html = html.replace(`<li><a href="${path}">`, `<li><a href="${path}" aria-current="page">`);
  const left = html.match(/\{\{[A-Za-z_]+\}\}/);
  if (left) throw new Error(`${path}: unfilled ${left[0]}`);
  return html;
}

function pagesUnder(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...pagesUnder(p));
    else if (name.endsWith(".html")) out.push(p);
  }
  return out;
}

export function build(outDir = join(root, "dist")) {
  const layout = readFileSync(join(root, "layout.html"), "utf8");
  const docsNav = readFileSync(join(root, "docs-nav.html"), "utf8");
  const values = quotas();
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  cpSync(join(root, "public"), outDir, { recursive: true });
  const built = [];
  for (const file of pagesUnder(join(root, "pages"))) {
    const rel = relative(join(root, "pages"), file).replace(/\\/g, "/");
    const path = rel === "index.html" ? "/" : rel === "404.html" ? "/404" : `/${rel.replace(/(\/index)?\.html$/, "")}/`;
    const target = rel === "404.html" ? join(outDir, "404.html") : join(outDir, path, "index.html");
    mkdirSync(dirname(target), { recursive: true });
    const page = readFileSync(file, "utf8").replace("<!-- docs-nav -->", docsNav);
    writeFileSync(target, render(layout, page, path, values));
    built.push(path);
  }
  return built.sort();
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const built = build();
  if (!existsSync(join(root, "dist", "index.html"))) throw new Error("no landing page");
  console.log(`✓ site: ${built.length} pages → dist/ (${built.join(" ")})`);
}
