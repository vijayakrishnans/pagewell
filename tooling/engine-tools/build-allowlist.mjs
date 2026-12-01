#!/usr/bin/env node
// The engine tools a stored document may run through the PDF runner (PW-107), generated from the
// engine's catalog (specs/epics/pagewell-pdf-workspace/pdf-tools.json):
//
//   node tooling/engine-tools/build-allowlist.mjs          write containers/pdf-runner/engine-tools.json
//   node tooling/engine-tools/build-allowlist.mjs --check  fail if it is out of date (CI)
//
// Kept: tools that act on the open document (`doc`) with plain arguments. Left out: any argument
// that names a file, folder, output, identity or certificate; tools that open, save, combine or
// sign files; JavaScript; the clipboard and undo/redo (one-shot runs have none); passwords;
// image and 3D renders (the render job covers pages); and redaction, which stays behind pdf_run's
// confirmation. `doc` is removed from each schema: the runner sets it.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const CATALOG = join(ROOT, "specs/epics/pagewell-pdf-workspace/pdf-tools.json");
const OUT = join(ROOT, "containers/pdf-runner/engine-tools.json");

const PATHY = /(^|_)(path|paths|out|out_dir|output|file|files|dir|folder|p12|pfx|keychain|identity|cert|certificate|attachment)($|_)/;
const NAME_OUT = /^(sign_|doc_open|doc_close|doc_save|doc_new|doc_combine|doc_split|app_|settings_|batch_|bates_|compare_|watch_|ocr_model|js_|redact_)/;
const EXCLUDE = new Set([
  "link_run_javascript", "link_open", "form_set_script", "form_actions", "form_set_actions",
  "edit_undo", "edit_redo", "command_list",
  "comments_copy", "comments_paste", "object_copy", "object_paste", "content_copy",
  "doc_protect", "doc_unprotect", "doc_rename",
  "page_render", "render_preview", "comment_image_preview", "model_render", "accessibility_autotag_preview",
]);

export function allowlist(catalog) {
  return catalog
    .filter((t) => {
      const props = t.input_schema?.properties ?? {};
      if (!("doc" in props)) return false;
      if (NAME_OUT.test(t.name) || EXCLUDE.has(t.name)) return false;
      return !Object.keys(props).some((k) => PATHY.test(k));
    })
    .map((t) => {
      const schema = structuredClone(t.input_schema);
      delete schema.properties.doc;
      if (Array.isArray(schema.required)) schema.required = schema.required.filter((r) => r !== "doc");
      return { name: t.name, readOnly: Boolean(t.read_only), description: t.description, inputSchema: schema };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

const text = `${JSON.stringify(allowlist(JSON.parse(readFileSync(CATALOG, "utf8"))), null, 1)}\n`;
if (process.argv.includes("--check")) {
  if (readFileSync(OUT, "utf8") !== text) {
    console.error("engine-tools.json is out of date: run node tooling/engine-tools/build-allowlist.mjs");
    process.exit(1);
  }
  console.log("engine-tools.json is up to date");
} else {
  writeFileSync(OUT, text);
  console.log(`wrote ${OUT}`);
}
