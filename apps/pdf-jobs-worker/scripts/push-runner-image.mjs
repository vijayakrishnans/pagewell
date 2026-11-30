#!/usr/bin/env node
// The pdf-runner image for the PdfRunner container (PW-61), zero-dependency.
//
//   node scripts/push-runner-image.mjs check   the pin and wrangler.template.jsonc agree (build)
//   node scripts/push-runner-image.mjs push    put the pinned image in Cloudflare's registry (pre-deploy)
//
// The image is built and tested by .github/workflows/pdf-runner.yml and published on the
// `runner-artifacts` release, named by the hash of its sources. runner/runner-image.pin.json pins
// that asset by sha256; the template names the same hash as the registry tag. `push` skips when the
// tag is already in the registry; otherwise it downloads the asset, refuses it unless the sha256
// matches, loads it into Docker and pushes it with wrangler (CLOUDFLARE_API_TOKEN from the lane).
import { createHash } from "node:crypto";
import { createWriteStream, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const APP = join(dirname(fileURLToPath(import.meta.url)), "..");
const REPO = "pagewell-pdf-runner";
const SOURCE_TAG = "pagewell/pdf-runner:ci"; // the tag inside the published tarball

function fail(message) {
  console.error(`push-runner-image: ${message}`);
  process.exit(1);
}

function readPin() {
  const pin = JSON.parse(readFileSync(join(APP, "runner/runner-image.pin.json"), "utf8"));
  if (!/^[0-9a-f]{32}$/.test(pin.sourceHash ?? "")) fail("pin.sourceHash is not a 32-hex source hash");
  if (!/^[0-9a-f]{64}$/.test(pin.sha256 ?? "")) fail("pin.sha256 is not a sha256");
  const expected = `https://github.com/vijayakrishnans/pagewell/releases/download/runner-artifacts/pdf-runner-${pin.sourceHash}.tar.gz`;
  if (pin.url !== expected) fail(`pin.url must be ${expected}`);
  return pin;
}

function check() {
  const pin = readPin();
  const template = readFileSync(join(APP, "wrangler.template.jsonc"), "utf8");
  const tags = [...template.matchAll(/"image":\s*"registry\.cloudflare\.com\/([^":]+):([^"]+)"/g)];
  if (tags.length === 0) fail("wrangler.template.jsonc names no registry image");
  for (const [, repo, tag] of tags) {
    if (repo !== REPO || tag !== pin.sourceHash) {
      fail(`wrangler.template.jsonc names ${repo}:${tag}; the pin is ${REPO}:${pin.sourceHash}`);
    }
  }
  console.log(`push-runner-image: pin and template agree on ${REPO}:${pin.sourceHash} (${tags.length} environments)`);
  return pin;
}

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: opts.capture ? ["ignore", "pipe", "inherit"] : "inherit", cwd: APP, encoding: "utf8" });
  if (r.status !== 0) fail(`${cmd} ${args[0]} failed (exit ${r.status})`);
  return r.stdout ?? "";
}

async function download(url, file) {
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok || !res.body) fail(`download answered HTTP ${res.status}`);
  const hash = createHash("sha256");
  const out = createWriteStream(file);
  for await (const chunk of res.body) {
    hash.update(chunk);
    if (!out.write(chunk)) await new Promise((r) => out.once("drain", r));
  }
  await new Promise((resolve, reject) => out.end((err) => (err ? reject(err) : resolve())));
  return hash.digest("hex");
}

async function push() {
  const pin = check();
  const tag = `${REPO}:${pin.sourceHash}`;
  const listed = run("pnpm", ["exec", "wrangler", "containers", "images", "list", "--json", "--filter", `^${REPO}$`], { capture: true });
  let images = [];
  try {
    images = JSON.parse(listed.slice(listed.indexOf("[")));
  } catch {
    /* no JSON: treat as not present */
  }
  if (JSON.stringify(images).includes(pin.sourceHash)) {
    console.log(`push-runner-image: ${tag} is already in the registry`);
    return;
  }
  const file = join(process.env.RUNNER_TEMP || tmpdir(), `pdf-runner-${pin.sourceHash}.tar.gz`);
  console.log(`push-runner-image: downloading ${pin.url}`);
  const got = await download(pin.url, file);
  if (got !== pin.sha256) {
    rmSync(file, { force: true });
    fail(`sha256 mismatch: got ${got}, pinned ${pin.sha256}`);
  }
  run("docker", ["load", "-i", file]);
  rmSync(file, { force: true });
  run("docker", ["tag", SOURCE_TAG, tag]);
  run("pnpm", ["exec", "wrangler", "containers", "push", tag]);
  console.log(`push-runner-image: pushed ${tag}`);
}

const cmd = process.argv[2];
if (cmd === "check") check();
else if (cmd === "push") await push();
else fail("usage: push-runner-image.mjs check|push");
