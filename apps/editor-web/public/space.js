// A space's visitor page (PW10): /space/<token>, no account. The space's documents open here
// read-only; questions are answered only from them, with citations that show the cited page,
// rendered by the engine, with the sentence highlighted. The visitor gets a random id this
// browser keeps (and may give a name); the owner sees which documents they opened and which
// pages answers cited, never the questions. Everything shown is text, never HTML.

import { answerNodes, readAnswerStream, showCitationIn, withoutMarkers } from "/ask.js";

const $ = (id) => document.getElementById(id);
const API = document.querySelector('meta[name="pagewell-api"]')?.content?.replace(/\/$/, "") ?? "";
const VISITOR_KEY = "pagewell.space.visitor";
const NAME_KEY = "pagewell.space.name";

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") node.className = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v);
  }
  for (const c of children) if (c != null) node.append(typeof c === "string" ? document.createTextNode(c) : c);
  return node;
}

function stored(key, make) {
  try {
    let v = localStorage.getItem(key);
    if (!v && make) {
      v = make();
      localStorage.setItem(key, v);
    }
    return v;
  } catch {
    return make ? make() : null;
  }
}

const randomVisitor = () => `v_${Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("")}`;

export async function startSpace({ token, say, openBytes, automation }) {
  const side = $("space");
  const visitor = stored(VISITOR_KEY, randomVisitor);
  const nameInput = $("space-visitor");
  nameInput.value = stored(NAME_KEY) ?? "";
  nameInput.addEventListener("change", () => {
    try {
      localStorage.setItem(NAME_KEY, nameInput.value.trim());
    } catch {
      /* not kept */
    }
  });
  const headers = () => ({ "x-pagewell-visitor": visitor, ...(nameInput.value.trim() ? { "x-pagewell-visitor-name": nameInput.value.trim() } : {}) });
  const base = `${API}/v1/spaces/${token}`;

  const res = await fetch(base, { headers: headers() });
  if (!res.ok) {
    say(res.status === 404 ? "This link doesn't work any more, or it was mistyped." : "Couldn't open this space. Try again in a moment.", true);
    return null;
  }
  const space = (await res.json()).data;
  side.hidden = false;
  document.title = `${space.name} — Pagewell`;
  $("space-name").textContent = space.name;
  $("space-from").textContent = space.from ? `Shared by ${space.from}` : "";
  if (space.summary) {
    $("space-summary").hidden = false;
    $("space-summary").textContent = space.summary;
  }

  // Time read (PW-97): seconds the open document is on screen in a visible tab, sent every half
  // minute, when the tab is hidden or closed, and when another document opens.
  const clock = readingClock((documentId, seconds) =>
    fetch(`${base}/time`, { method: "POST", keepalive: true, headers: { ...headers(), "content-type": "application/json" }, body: JSON.stringify({ documentId, pages: [{ page: 0, seconds }] }) }).catch(() => undefined),
  );
  setInterval(() => clock.flush(), READ_REPORT_MS);
  document.addEventListener("visibilitychange", () => clock.visibility(document.visibilityState === "visible"));
  addEventListener("pagehide", () => clock.flush());

  let current = null;
  const list = $("space-docs");
  async function open(doc) {
    if (current === doc.id) return;
    say(`Opening ${doc.name}…`);
    const r = await fetch(`${base}/documents/${doc.id}/content`, { headers: headers() });
    if (!r.ok) {
      say(`Couldn't open ${doc.name}.`, true);
      return;
    }
    // The first document opens; switching replaces it (one document at a time, read-only).
    openBytes(new Uint8Array(await r.arrayBuffer()), doc.name, { replace: current !== null });
    // The editor takes the document on its next frame: wait until the engine has it.
    for (let i = 0; i < 100; i++) {
      try {
        const info = (await automation({ tool: "doc_inspect", args: {} })).result?.[0]?.document;
        if (info?.name === doc.name && (!doc.pageCount || info?.pages === doc.pageCount)) break;
      } catch {
        /* not ready */
      }
      await new Promise((ok) => setTimeout(ok, 100));
    }
    current = doc.id;
    clock.switchTo(doc.id);
    for (const b of list.querySelectorAll("button")) b.setAttribute("aria-current", String(b.dataset.doc === doc.id));
    say(`${doc.name} — view only`);
  }
  list.replaceChildren(...space.documents.map((d) => el("li", {}, el("button", { type: "button", "data-doc": d.id, onclick: () => void open(d) }, d.name))));
  if (!space.documents.length) say("This space has no documents right now.");
  else await open(space.documents[0]);

  const preview = $("space-preview");
  async function showCitation(c) {
    const doc = space.documents.find((d) => d.id === c.documentId);
    if (doc) await open(doc);
    await showCitationIn(preview, automation, c);
  }

  const form = $("space-form");
  const input = $("space-question");
  const log = $("space-log");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const question = input.value.trim();
    if (!question) return;
    const button = form.querySelector("button[type=submit]");
    button.disabled = true;
    const item = el("li", { class: "ask-item" }, el("p", { class: "ask-q" }, question), el("p", { class: "muted" }, "Reading the documents…"));
    log.prepend(item);
    try {
      const failed = (code) => {
        const msg = code === "ai_disabled" ? "Questions are turned off for this space." : code === "quota_exceeded" ? "This space has answered all the questions it can today." : code === "ai_unavailable" ? "The assistant isn't available right now. Try again in a moment." : "Couldn't get an answer.";
        item.replaceChildren(el("p", { class: "ask-q" }, question), el("p", { class: "error", role: "alert" }, msg));
      };
      // Streamed (PW-96): the words show as they are written; the cited answer replaces them.
      const r = await fetch(`${base}/ask`, { method: "POST", headers: { ...headers(), "content-type": "application/json", accept: "text/event-stream" }, body: JSON.stringify({ question }) });
      let data;
      if (r.ok && (r.headers.get("content-type") ?? "").startsWith("text/event-stream")) {
        const live = el("p", { class: "ask-a", "aria-busy": "true" });
        item.replaceChildren(el("p", { class: "ask-q" }, question), live);
        try {
          data = await readAnswerStream(r, (soFar) => (live.textContent = withoutMarkers(soFar)));
        } catch (err) {
          failed(err?.code);
          return;
        }
      } else {
        const body = await r.json();
        if (!r.ok) {
          failed(body?.error?.code);
          return;
        }
        data = body.data;
      }
      item.replaceChildren(el("p", { class: "ask-q" }, question), el("p", { class: "ask-a" }, ...answerNodes(data.answer, data.citations, (c) => void showCitation(c))));
      input.value = "";
      if (data.citations[0]) await showCitation(data.citations[0]);
    } catch {
      item.replaceChildren(el("p", { class: "ask-q" }, question), el("p", { class: "error", role: "alert" }, "Couldn't get an answer."));
    } finally {
      button.disabled = false;
    }
  });

  return { space, visitor, open };
}

/** How often the space page reports time read (PW-97); the server takes at most a minute per report. */
export const READ_REPORT_MS = 30_000;

/**
 * Seconds a document is read (PW-97): counted only while a document is open and the tab visible.
 * `send(documentId, seconds)` gets whole seconds, at most 60 at a time (a longer gap, such as a
 * sleeping laptop, is not counted beyond that).
 */
export function readingClock(send, now = () => Date.now(), visibleAtStart = typeof document === "undefined" || document.visibilityState === "visible") {
  let doc = null;
  let visible = visibleAtStart;
  let since = null;
  let pending = 0;
  const take = () => {
    if (doc && since !== null) pending += Math.max(0, now() - since) / 1000;
    since = doc && visible ? now() : null;
  };
  const flush = () => {
    take();
    const seconds = Math.min(60, Math.floor(pending));
    if (doc && seconds >= 1) send(doc, seconds);
    pending = pending > 60 ? 0 : pending - Math.floor(pending);
  };
  return {
    flush,
    switchTo(id) {
      if (id === doc) return;
      flush();
      doc = id;
      pending = 0;
      since = visible ? now() : null;
    },
    visibility(isVisible) {
      if (!isVisible) flush();
      visible = isVisible;
      since = doc && visible ? now() : null;
    },
  };
}
