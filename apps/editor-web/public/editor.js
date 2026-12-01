// The editor page: mounts PagewellEditor (crates/pagewell-web-bridge) on the canvas and wires
// open, save and undo.
//
//   /edit/local                 a file from this device, saved back to disk
//   /edit/fixture               the generated 100-page fixture
//   /edit/<doc_…>?org=<org_…>   a document in the drive (cloud.js): opened with the session the
//                               console hands this tab, saved as the next version
//   /l/<token>                  a share link (cloud.js), view only: nothing is saved anywhere
//   /s/<token>                  a signing link (signing.js), view only: the signer fills their fields
//
// `window.pagewell` exposes the editor and the page's helpers to tests (Playwright drives the
// bridge API through it).

const pkg = document.querySelector("script[data-pkg]").dataset.pkg;
const { default: init, PagewellEditor } = await import(`/pkg/${pkg}/pagewell_web_bridge.js`);
const cloudModule = import("/cloud.js");

const $ = (id) => document.getElementById(id);
const status = $("status");
const saveButton = $("save");
const undoButton = $("undo");
const downloadButton = $("download");
const canvas = $("editor");

let fileName = "document.pdf";
let fileHandle = null;
/** The review panel and edit lease (review.js), for a drive document. */
let review = null;
/** Set when the open document lives in the drive: saves go there instead of to disk. */
let cloud = null;
/** Set on a share link: nothing is saved, and a download is offered only if the link allows it. */
let viewOnly = false;

function say(text, isError = false) {
  status.textContent = text;
  status.classList.toggle("error", isError);
}

const linkToken = location.pathname.match(/^\/l\/([A-Za-z0-9_-]{20,128})\/?$/)?.[1] ?? null;
// A signing link (PW6): the signer's page, view only.
const signToken = location.pathname.match(/^\/s\/([A-Za-z0-9_-]{20,100})\/?$/)?.[1] ?? null;
const spaceToken = location.pathname.match(/^\/space\/([A-Za-z0-9_-]{32,100})\/?$/)?.[1] ?? null;
const docId = linkToken ? "link" : signToken ? "sign" : spaceToken ? "space" : location.pathname.replace(/^\/edit\/?/, "").replace(/\/$/, "") || "local";

// The editor draws with WebGL2. Without it eframe never starts, so say why instead of waiting.
const probe = document.createElement("canvas").getContext("webgl2");
if (!probe) {
  say("This browser can't run the editor: WebGL2 is off or unavailable. Turn on hardware acceleration, or try another browser.", true);
  throw new Error("WebGL2 unavailable");
}
probe.getExtension("WEBGL_lose_context")?.loseContext();

// While the engine downloads (PW-116): show the document's first page, if it has a thumbnail, and
// how far the download is. The engine is about 10 MB the first time; after that it is cached.
const boot = $("boot");
const bootProgress = $("boot-progress");
const wasmBytes = Number(document.querySelector("script[data-pkg]").dataset.wasmBytes) || 0;
cloudModule
  .then((m) => m.firstPageThumbnail?.())
  .then((url) => {
    if (!url || boot.hidden) return;
    const img = $("boot-page");
    img.src = url;
    img.hidden = false;
  })
  .catch(() => undefined);
await init({ module_or_path: loadWithProgress(`/pkg/${pkg}/pagewell_web_bridge_bg.wasm`, wasmBytes, (fraction) => {
  bootProgress.value = Math.round(fraction * 100);
  say(`Loading the editor… ${Math.round(fraction * 100)}%`);
}) });
say("Starting the editor…");
const editor = await PagewellEditor.mount("editor");
// The engine runs: the progress bar goes; the first page stays until the document itself shows
// (and no longer than half a minute, if opening fails).
bootProgress.hidden = true;
if ($("boot-page").hidden) bootDone();
else setTimeout(bootDone, 30_000);
window.pagewell = { editor, open: openBytes, save: saveBytes, automation, docId, get cloud() { return cloud; }, get review() { return review; } };

canvas.addEventListener("pagewell:dirty", (e) => {
  say(e.detail.dirty ? `${fileName} — unsaved changes` : fileName);
});
canvas.addEventListener("pagewell:error", (e) => say(e.detail.message, true));
// A save started inside the editor (its menu or Ctrl+S) arrives as an event.
canvas.addEventListener("pagewell:save", (e) => {
  store(e.detail.bytes, e.detail.name || fileName).catch((err) => say(String(err), true));
});

/** Save where the document came from: the drive, or this device. */
async function store(bytes, name) {
  if (viewOnly) {
    say("This is a shared link: it's view only, so changes aren't saved.", true);
    return null;
  }
  if (cloud) {
    if (review && !review.canSave) {
      say("Someone else is editing this document: saving is off until they finish.", true);
      return null;
    }
    const version = await cloud.save(bytes);
    if (version && review) review.saved(version.version);
    return version;
  }
  return writeOut(bytes, name);
}

function openBytes(bytes, name, { replace = false } = {}) {
  bootDone();
  fileName = name || "document.pdf";
  if (replace) editor.replace(bytes, fileName);
  else editor.open(bytes, fileName);
  saveButton.disabled = viewOnly || Boolean(review && !review.canSave);
  undoButton.disabled = true;
  say(fileName);
}

async function saveBytes() {
  return editor.save();
}

async function writeOut(bytes, name) {
  if (fileHandle && "createWritable" in fileHandle) {
    const w = await fileHandle.createWritable();
    await w.write(bytes);
    await w.close();
  } else if ("showSaveFilePicker" in window) {
    fileHandle = await window.showSaveFilePicker({ suggestedName: name, types: [{ description: "PDF", accept: { "application/pdf": [".pdf"] } }] });
    return writeOut(bytes, name);
  } else {
    const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
  say(`Saved ${name}`);
}

$("open").addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  fileHandle = null;
  openBytes(new Uint8Array(await file.arrayBuffer()), file.name);
  e.target.value = "";
});

saveButton.addEventListener("click", async () => {
  try {
    await store(await editor.save(), fileName);
  } catch (err) {
    if (err?.name !== "AbortError") say(String(err), true);
  }
});

function undoLast() {
  const undone = editor.undo();
  undoButton.disabled = !editor.canUndo();
  return undone;
}
undoButton.addEventListener("click", () => {
  // Not while the assistant is changing the document or making steps again (PW-98).
  if (window.pagewell.assistant?.busy) return;
  undoLast();
  window.pagewell.assistant?.undone();
});
// Tool calls (the assistant, from PW5) go through here so Undo follows them.
async function automation(call) {
  const reply = await editor.automation(call);
  undoButton.disabled = !reply.canUndo;
  return reply;
}

// Set when the page navigates on purpose (to a copy it just saved), so the guard stays quiet.
let leaving = false;
window.addEventListener("beforeunload", (e) => {
  if (!leaving && !viewOnly && editor.isDirty()) e.preventDefault();
});
function leave(href) {
  leaving = true;
  location.assign(href);
}

if (spaceToken) {
  viewOnly = true;
  for (const el of [saveButton, undoButton, $("open-label")]) el.hidden = true;
  $("open").disabled = true;
  const { startSpace } = await import("/space.js");
  window.pagewell.space = await startSpace({ token: spaceToken, say, openBytes, automation });
} else if (signToken) {
  viewOnly = true;
  for (const el of [saveButton, undoButton, $("open-label")]) el.hidden = true;
  $("open").disabled = true;
  const { startSigning } = await import("/signing.js");
  await startSigning({ token: signToken, say, openBytes });
} else if (linkToken) {
  viewOnly = true;
  for (const el of [saveButton, undoButton, $("open-label")]) el.hidden = true;
  $("open").disabled = true;
  const { openFromLink } = await cloudModule;
  const shared = await openFromLink({ token: linkToken, say, openBytes });
  if (shared?.another) {
    // A folder link (PW-92): switch to another document in the folder, in this tab.
    const other = $("link-other");
    other.hidden = false;
    other.addEventListener("click", () => {
      other.disabled = true;
      shared
        .another()
        .then(() => (downloadButton.hidden = !shared.allowDownload))
        .catch((err) => say(String(err), true))
        .finally(() => (other.disabled = false));
    });
  }
  if (shared?.allowDownload || shared?.another) {
    downloadButton.hidden = !shared.allowDownload;
    // The file as it was shared, not any changes made here.
    downloadButton.addEventListener("click", () => {
      const url = URL.createObjectURL(new Blob([shared.bytes], { type: "application/pdf" }));
      const a = Object.assign(document.createElement("a"), { href: url, download: shared.name });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    });
  }
} else if (docId === "local") {
  say("Open a PDF from this device to start.");
} else if (docId.startsWith("doc_")) {
  const { openFromDrive } = await cloudModule;
  cloud = await openFromDrive({ docId, say, openBytes, automation, leave });
  if (cloud) {
    $("open-label").hidden = true;
    const { startReview } = await import("/review.js");
    review = startReview({
      cloud,
      say,
      setEditable: (on) => {
        saveButton.disabled = !on;
        saveButton.title = on ? "" : "Someone else is editing, or you can only comment";
      },
      reload: () => leave(location.href),
    });
    const { startAsk } = await import("/ask.js");
    window.pagewell.ask = startAsk({ cloud, automation });
    const { startAssistant } = await import("/assistant.js");
    window.pagewell.assistant = startAssistant({ cloud, automation, undo: undoLast });
    const printButton = $("print");
    printButton.hidden = false;
    printButton.addEventListener("click", () => {
      // The tab opens now, on the click; it gets the PDF when the job is done.
      const tab = window.open("", "_blank");
      cloud
        .print(tab)
        .then((url) => {
          // What the tab was sent to, for tests (a headless browser has no PDF viewer to show it).
          if (url) window.pagewell.lastPrint = url;
        })
        .catch((err) => say(String(err), true));
    });
    const splitButton = $("split");
    splitButton.hidden = false;
    splitButton.addEventListener("click", () => {
      const answer = window.prompt("Split into documents of how many pages each?", "1");
      if (answer === null) return;
      splitButton.disabled = true;
      cloud
        .split(Number(answer.trim()))
        .then((made) => {
          // What the split made, for tests.
          if (made) window.pagewell.lastSplit = made;
        })
        .catch((err) => say(String(err), true))
        .finally(() => (splitButton.disabled = false));
    });
  }
} else {
  say("Opening…");
  const res = await fetch(`/fixtures/${encodeURIComponent(docId)}.pdf`);
  if (res.ok) {
    openBytes(new Uint8Array(await res.arrayBuffer()), `${docId}.pdf`);
  } else {
    say(`No document ${docId}. Sign-in and the drive arrive in a later release.`, true);
  }
}
canvas.focus();


/**
 * Fetch the engine, calling `onProgress(fraction)` as it streams in (PW-116). The response stays a
 * stream, so the browser still compiles it while it downloads. `total` is its decompressed size
 * (stamped into the page at build time); without one, no progress is shown.
 */
export async function loadWithProgress(url, total, onProgress) {
  const res = await fetch(url);
  if (!res.ok || !res.body || !(total > 0)) return res;
  let got = 0;
  let shown = -1;
  const counter = new TransformStream({
    transform(chunk, controller) {
      got += chunk.byteLength;
      const fraction = Math.min(1, got / total);
      const step = Math.floor(fraction * 100);
      if (step !== shown) {
        shown = step;
        onProgress(fraction);
      }
      controller.enqueue(chunk);
    },
  });
  return new Response(res.body.pipeThrough(counter), { status: res.status, statusText: res.statusText, headers: res.headers });
}

/** The editor has a document to show: the loading view goes away. */
function bootDone() {
  boot.hidden = true;
  const img = $("boot-page");
  if (img.src.startsWith("blob:")) URL.revokeObjectURL(img.src);
}
