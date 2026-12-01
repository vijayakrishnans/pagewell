// Ask in the editor (PW8): a question about the open drive document, answered from its text with
// page citations. The answer's [n] markers become buttons; a citation shows its page, rendered
// here by the engine, with the supporting sentence highlighted where the engine finds it.
//
// - The document's current version needs its text stored on the server; when it is missing (a
//   version saved elsewhere), the editor extracts it once and stores it before the first question.
// - Everything from the server is rendered as text, never as HTML.

const $ = (id) => document.getElementById(id);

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

/** The answer as text and citation buttons: "… due [1]." → ["… due ", <button>1</button>, "."]. */
export function answerNodes(answer, citations, onCite) {
  const byN = new Map(citations.map((c) => [c.n, c]));
  const out = [];
  let at = 0;
  for (const m of answer.matchAll(/\[(\d+)\]/g)) {
    const c = byN.get(Number(m[1]));
    if (!c) continue;
    if (m.index > at) out.push(answer.slice(at, m.index));
    out.push(el("button", { type: "button", class: "cite", title: `${c.documentName}, page ${c.page}`, "aria-label": `Source ${c.n}: page ${c.page}`, onclick: () => onCite(c) }, String(c.n)));
    at = m.index + m[0].length;
  }
  if (at < answer.length) out.push(answer.slice(at));
  return out;
}

const fromBase64 = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

/** Show a citation's page in `preview`, rendered by the engine, its sentence highlighted (72 dpi: one pixel per point). */
export async function showCitationIn(preview, automation, c) {
  // The editor itself goes to the cited page and highlights the quote (PW-115), where the engine
  // offers it (bridge PW-114); the picture beside it stays, for an editor without the hooks.
  void goToCitation(c);
  preview.hidden = false;
  preview.replaceChildren(el("p", { class: "muted" }, `Page ${c.page}…`));
  let png = null;
  let rects = [];
  try {
    const r = await automation({ tool: "page_render", args: { page: c.page, dpi: 72 } });
    png = r.result?.find?.((x) => x?.type === "image/png" && typeof x.data === "string")?.data ?? null;
  } catch {
    /* shown without the picture */
  }
  for (const query of [c.quote, c.quote.slice(0, 80)]) {
    if (rects.length || !query.trim()) continue;
    try {
      const f = await automation({ tool: "text_find", args: { query, start_page: c.page, limit: 1, stop_at_limit: true } });
      const m = f.result?.[0]?.matches?.[0];
      if (m && m.page === c.page) rects = m.rects ?? [];
    } catch {
      /* no highlight */
    }
  }
  const caption = el("p", { class: "ask-quote" }, el("strong", {}, `${c.documentName} · page ${c.page}`), ` — “${c.quote}”`);
  if (!png) {
    preview.replaceChildren(caption);
    return;
  }
  const img = el("img", { alt: `Page ${c.page} of ${c.documentName}`, src: URL.createObjectURL(new Blob([fromBase64(png)], { type: "image/png" })) });
  const frame = el("div", { class: "ask-page", "data-page": String(c.page) }, img);
  img.addEventListener("load", () => {
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    for (const [x0, y0, x1, y1] of rects) {
      frame.append(el("div", { class: "ask-mark", style: `left:${(x0 / w) * 100}%;top:${(y0 / h) * 100}%;width:${((x1 - x0) / w) * 100}%;height:${((y1 - y0) / h) * 100}%` }));
    }
    URL.revokeObjectURL(img.src);
  });
  preview.replaceChildren(caption, frame);
  preview.scrollIntoView({ block: "nearest" });
}

/**
 * Start Ask for an open drive document. `cloud` is openFromDrive's handle; `automation` runs an
 * engine tool on the open document (page_render, text_find).
 */
export function startAsk({ cloud, automation }) {
  const side = $("ask");
  const toggle = $("ask-toggle");
  const form = $("ask-form");
  const input = $("ask-question");
  const log = $("ask-log");
  const preview = $("ask-preview");
  let textReady = null;
  toggle.hidden = false;
  // The Ask and Edit tabs (Edit is assistant.js).
  for (const [tab, pane, other, otherPane] of [["tab-ask", "ask-pane", "tab-edit", "edit-pane"], ["tab-edit", "edit-pane", "tab-ask", "ask-pane"]]) {
    $(tab).addEventListener("click", () => {
      $(tab).setAttribute("aria-selected", "true");
      $(other).setAttribute("aria-selected", "false");
      $(pane).hidden = false;
      $(otherPane).hidden = true;
      $(pane).querySelector("textarea")?.focus();
    });
  }
  toggle.addEventListener("click", () => {
    side.hidden = !side.hidden;
    toggle.setAttribute("aria-expanded", String(!side.hidden));
    if (!side.hidden) {
      input.focus();
      textReady ??= cloud.ensureText();
    }
  });

  const showCitation = (c) => showCitationIn(preview, automation, c);

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const question = input.value.trim();
    if (!question) return;
    const button = form.querySelector("button[type=submit]");
    button.disabled = true;
    const pending = el("li", { class: "ask-item" }, el("p", { class: "ask-q" }, question), el("p", { class: "muted" }, "Reading the document…"));
    log.prepend(pending);
    try {
      textReady ??= cloud.ensureText();
      await textReady;
      // Streamed (PW-94): the words show as they are written; the cited answer replaces them at the end.
      const res = await cloud.api("/ask", { method: "POST", headers: { "content-type": "application/json", accept: "text/event-stream" }, body: JSON.stringify({ question, documentIds: [cloud.document.id] }) });
      let data;
      if ((res.headers.get("content-type") ?? "").startsWith("text/event-stream")) {
        const live = el("p", { class: "ask-a", "aria-busy": "true" });
        pending.replaceChildren(el("p", { class: "ask-q" }, question), live);
        data = await readAnswerStream(res, (soFar) => (live.textContent = withoutMarkers(soFar)));
      } else {
        data = (await res.json()).data;
      }
      const body = el("p", { class: "ask-a" }, ...answerNodes(data.answer, data.citations, showCitation));
      const extra = data.withoutText.length ? el("p", { class: "muted" }, "This document has no text to read (a scanned page needs OCR first).") : null;
      const usage = data.usage.asksDailyLimit === null ? null : el("p", { class: "muted small" }, `${data.usage.asksToday} of ${data.usage.asksDailyLimit} questions today`);
      pending.replaceChildren(el("p", { class: "ask-q" }, question), body, extra, usage);
      input.value = "";
      if (data.citations[0]) void showCitation(data.citations[0]);
    } catch (err) {
      const code = err?.code;
      const msg = code === "ai_disabled" ? "AI is turned off for this organization. An admin can turn it on in Settings → AI." : code === "quota_exceeded" ? "Your organization has used today's questions. They reset at midnight UTC." : code === "ai_unavailable" ? "The assistant isn't available right now. Try again in a moment." : "Couldn't get an answer.";
      pending.replaceChildren(el("p", { class: "ask-q" }, question), el("p", { class: "error", role: "alert" }, msg));
    } finally {
      button.disabled = false;
    }
  });

  return { showCitation };
}

/** The answer so far without its [n] markers (they become citation links once the answer is done). */
export function withoutMarkers(text) {
  return text.replace(/\s*\[\d*\]?$/, "").replace(/\s*\[\d+\]/g, "");
}

/**
 * Read a streamed answer (PW-94): `delta` events add text (shown through `onText`), `done` carries
 * the whole answer, as the JSON route returns it; `error` (the model stopped) throws with its code.
 */
export async function readAnswerStream(res, onText) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let text = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (value) buffer += decoder.decode(value, { stream: true });
    let end;
    while ((end = buffer.indexOf("\n\n")) >= 0) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      const event = /^event: (.*)$/m.exec(block)?.[1] ?? "message";
      const raw = /^data: (.*)$/m.exec(block)?.[1];
      if (raw === undefined) continue;
      const data = JSON.parse(raw);
      if (event === "delta") {
        text += data.text;
        onText(text);
      } else if (event === "done") {
        void reader.cancel().catch(() => undefined);
        return data;
      } else if (event === "error") {
        throw Object.assign(new Error(data.message ?? "The answer stopped"), { code: data.code ?? "error" });
      }
    }
    if (done) throw Object.assign(new Error("The answer stopped"), { code: "ai_unavailable" });
  }
}

/**
 * Show a citation in the editor (PW-115): its page, then its quote highlighted with the find bar.
 * Resolves to whether the editor could; an older engine without the hooks resolves to false.
 */
export async function goToCitation(c, editor = globalThis.window?.pagewell?.editor) {
  if (typeof editor?.goToPage !== "function") return false;
  try {
    const shown = await editor.goToPage(c.page);
    const quote = (c.quote ?? "").trim().slice(0, 80);
    if (shown && quote && typeof editor.findText === "function") await editor.findText(quote);
    return Boolean(shown);
  } catch {
    return false;
  }
}
