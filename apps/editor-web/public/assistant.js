// Edit by chat in the editor (PW9). The person says what to change; the assistant (ai-worker's
// /agent step) answers with tool calls; this page runs them: engine tools on the open document
// in the browser (each change is a card with Undo), comments and signature requests through the
// API. Tools that remove content for good or send something out show a confirm card first.
// A save after the assistant changed the document carries its tools (version provenance).
//
// - The conversation lives in this tab only. Everything shown is text, never HTML.
// - Undo follows the editor's history. The latest change undoes directly (its card or the Undo
//   button). An earlier one (PW-98) steps back over it and every change after it, then runs the
//   later steps again with the same arguments; a step that no longer applies says so. An undone
//   change leaves the record.

const MAX_STEPS = 8;
const RESULT_MAX = 4000;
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

const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("");
const list = (pages) => (Array.isArray(pages) && pages.length ? pages.join(", ") : "all pages");

/** What a tool call will do, in words, for its card. */
export function describe(call) {
  const a = call.arguments ?? {};
  switch (call.name) {
    case "get_document_info":
      return "Looked at the document";
    case "read_pages":
      return `Read ${Array.isArray(a.pages) ? `page${a.pages.length > 1 ? "s" : ""} ${list(a.pages)}` : "the document"}`;
    case "find_text":
      return `Looked for “${a.query}”`;
    case "list_form_fields":
      return "Read the form's fields";
    case "move_pages":
      return `Move page${a.pages?.length > 1 ? "s" : ""} ${list(a.pages)} to position ${a.to}`;
    case "rotate_pages":
      return `Rotate ${Array.isArray(a.pages) ? `page${a.pages.length > 1 ? "s" : ""} ${list(a.pages)}` : "every page"} by ${a.degrees}°`;
    case "delete_pages":
      return `Delete page${a.pages?.length > 1 ? "s" : ""} ${list(a.pages)}`;
    case "fill_form":
      return `Fill ${Object.keys(a.values ?? {}).length} form field${Object.keys(a.values ?? {}).length === 1 ? "" : "s"}: ${Object.entries(a.values ?? {}).map(([k, v]) => `${k} = ${v}`).join("; ")}`;
    case "mark_redaction":
      return `Mark “${a.find}” for redaction${a.pages ? ` on ${list(a.pages)}` : ""}`;
    case "apply_redactions":
      return "Apply the redactions: what is under the marks is removed for good when you save";
    case "add_comment":
      return `Comment on page ${a.page}: “${a.text}”`;
    case "request_signature":
      return `Send this document for signature to ${(a.signers ?? []).map((s) => `${s.name} <${s.email}>`).join(", ")}`;
    default:
      return call.name;
  }
}

/** The engine tool and its arguments for an assistant tool (browser executor). */
export function engineCall(call) {
  const a = call.arguments ?? {};
  switch (call.name) {
    case "get_document_info":
      return { tool: "doc_inspect", args: {} };
    case "read_pages":
      return { tool: "text_extract", args: Array.isArray(a.pages) ? { pages: a.pages } : {} };
    case "find_text":
      return { tool: "text_find", args: { query: a.query, limit: 20, ...(a.page ? { start_page: a.page } : {}) } };
    case "list_form_fields":
      return { tool: "form_fields", args: {} };
    case "move_pages":
      return { tool: "page_move", args: { pages: a.pages, to: a.to } };
    case "rotate_pages":
      return { tool: "page_rotate", args: { degrees: a.degrees, ...(Array.isArray(a.pages) ? { pages: a.pages } : {}) } };
    case "delete_pages":
      return { tool: "page_delete", args: { pages: a.pages } };
    case "fill_form":
      return { tool: "form_fill", args: { values: Object.fromEntries(Object.entries(a.values ?? {}).map(([k, v]) => [unquote(k), unquote(v)])) } };
    case "mark_redaction":
      return { tool: "redact_mark", args: { find: a.find, ...(Array.isArray(a.pages) ? { pages: a.pages } : {}) } };
    case "apply_redactions":
      return { tool: "redact_apply", args: {} };
    default:
      return null;
  }
}

/** Models sometimes quote names ('Company'); a field name or value never needs its own quotes. */
export const unquote = (v) => (typeof v === "string" ? v.trim().replace(/^(['"`\u2018\u201c])([\s\S]*)['"`\u2019\u201d]$/, "$2") : v);

const clip = (v) => {
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return s.length > RESULT_MAX ? `${s.slice(0, RESULT_MAX)}… (cut)` : s;
};

export function startAssistant({ cloud, automation, undo }) {
  const form = $("edit-form");
  const input = $("edit-request");
  const log = $("edit-log");
  const conversationId = `conv_${randomId()}`;
  const messages = [];
  /** Changes made since the last save, newest last: {name, args, card}. */
  const edits = [];

  cloud.useProvenance(() =>
    edits.length
      ? {
          record: { agent: "assistant", conversation: conversationId, tools: edits.map((e) => ({ name: e.name, args: e.args })) },
          saved: () => {
            edits.length = 0;
            refreshUndo();
          },
        }
      : null,
  );

  /** True while the assistant works or an undo replays steps: nothing else may change the document. */
  let working = false;

  function refreshUndo() {
    for (const b of log.querySelectorAll("button.undo-step")) b.disabled = true;
    edits.forEach((e, i) => {
      const b = e.card.querySelector("button.undo-step");
      const after = edits.length - 1 - i;
      b.disabled = working;
      b.title = after === 0 ? "Undo this change" : `Undo this change; the ${after === 1 ? "change" : `${after} changes`} after it will be made again`;
    });
  }

  const markUndone = (e, text = "Undone") => {
    e.card.classList.add("undone");
    e.card.querySelector(".step-state").textContent = text;
  };

  /**
   * Undo one change (PW-98): step back over it and the changes after it, then make the later ones
   * again, in order, with the same arguments. One that no longer changes anything, or fails, is
   * marked and left out; the rest still run.
   */
  async function undoStep(target) {
    const i = edits.indexOf(target);
    if (i < 0 || working) return;
    working = true;
    refreshUndo();
    const later = edits.slice(i + 1);
    try {
      for (let n = 0; n < later.length + 1; n++) undo();
      edits.splice(i);
      markUndone(target);
      for (const e of later) {
        e.card.querySelector(".step-state").textContent = "Making it again…";
        try {
          const reply = await automation(engineCall({ name: e.name, arguments: e.args }));
          if (reply.changed) {
            edits.push(e);
            e.card.querySelector(".step-state").textContent = "Changed (made again)";
          } else {
            markUndone(e, "Left out: it no longer changes anything");
          }
        } catch (err) {
          markUndone(e, `Left out: ${String(err?.message ?? err).slice(0, 200)}`);
        }
      }
    } finally {
      working = false;
      refreshUndo();
    }
  }

  /** Ask the person; resolves to whether they said yes. */
  function confirmCard(call) {
    return new Promise((resolve) => {
      const yes = el("button", { type: "button", class: "button primary" }, "Yes, do it");
      const no = el("button", { type: "button", class: "button" }, "No");
      const card = el("li", { class: "step confirm", "data-tool": call.name, role: "group", "aria-label": "Confirm a step" }, el("p", {}, el("strong", {}, "The assistant wants to: "), describe(call)), el("div", { class: "step-actions" }, yes, no));
      log.append(card);
      const done = (ok) => {
        yes.remove();
        no.remove();
        card.querySelector(".step-actions").append(el("span", { class: "muted" }, ok ? "You said yes" : "You said no"));
        resolve(ok);
      };
      yes.addEventListener("click", () => done(true));
      no.addEventListener("click", () => done(false));
      yes.focus();
    });
  }

  async function runServerTool(call) {
    const a = call.arguments;
    const docId = cloud.document.id;
    if (call.name === "add_comment") {
      const res = await cloud.api(`/documents/${docId}/threads`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ anchor: { page: a.page, rect: [0, 0, 0, 0], ...(a.quote ? { quote: a.quote } : {}) }, body: a.text }) });
      return { ok: true, thread: (await res.json()).data.thread.id };
    }
    if (call.name === "request_signature") {
      if (window.pagewell.editor.isDirty()) return { ok: false, error: "The document has unsaved changes. Ask the person to save first; signers get the saved version." };
      const page = cloud.document.pageCount ?? 1;
      const signers = a.signers.map((s, i) => ({ key: `s${i + 1}`, name: s.name, email: s.email, order: i + 1 }));
      const fields = signers.flatMap((s, i) => {
        const x = i % 2 === 0 ? 72 : 340;
        const y = 632 - Math.floor(i / 2) * 92;
        return [
          { signer: s.key, documentId: docId, page, rect: [x, y, 200, 40], kind: "signature" },
          { signer: s.key, documentId: docId, page, rect: [x, y + 46, 120, 20], kind: "date" },
        ];
      });
      const created = await cloud.api("/envelopes", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: cloud.document.name.replace(/\.pdf$/i, ""), message: a.message ?? null, orderMode: "parallel", reminderDays: 3, documents: [{ documentId: docId }], signers, fields }) });
      const env = (await created.json()).data.envelope;
      await cloud.api(`/envelopes/${env.id}/send`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      return { ok: true, envelope: env.id, sentTo: a.signers.map((s) => s.email) };
    }
    return { ok: false, error: "unknown tool" };
  }

  async function runCall(call) {
    if (call.confirm && !(await confirmCard(call))) return { ok: false, declined: true, error: "The person said no; do not try this again unless they ask." };
    const card = el("li", { class: "step", "data-tool": call.name }, el("p", {}, describe(call)), el("span", { class: "step-state muted" }, "Working…"));
    log.append(card);
    try {
      if (call.kind === "server") {
        const out = await runServerTool(call);
        card.querySelector(".step-state").textContent = out.ok ? "Done" : `Not done: ${out.error}`;
        return out;
      }
      const engine = engineCall(call);
      const reply = await automation(engine);
      if (reply.changed) {
        const edit = { name: call.name, args: call.arguments, card };
        const button = el("button", { type: "button", class: "button undo-step", onclick: () => void undoStep(edit) }, "Undo");
        card.append(button);
        edits.push(edit);
        refreshUndo();
        card.querySelector(".step-state").textContent = "Changed";
      } else {
        card.querySelector(".step-state").textContent = call.kind === "edit" ? "Nothing changed" : "Done";
      }
      return { ok: true, changed: Boolean(reply.changed), result: reply.result };
    } catch (err) {
      card.querySelector(".step-state").textContent = `Failed: ${String(err?.message ?? err).slice(0, 200)}`;
      card.classList.add("failed");
      return { ok: false, error: String(err?.message ?? err).slice(0, 500) };
    }
  }

  async function step() {
    let pageCount = null;
    try {
      pageCount = Number((await automation({ tool: "doc_inspect", args: {} })).result?.[0]?.document?.pages) || null;
    } catch {
      /* the server goes without it */
    }
    const res = await cloud.api("/agent", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ documentId: cloud.document.id, messages, context: { pageCount } }) });
    return (await res.json()).data;
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    if (working) return;
    const button = form.querySelector("button[type=submit]");
    button.disabled = true;
    working = true;
    refreshUndo();
    input.value = "";
    log.append(el("li", { class: "you" }, text));
    messages.push({ role: "user", content: text });
    try {
      for (let i = 0; i < MAX_STEPS; i++) {
        const thinking = el("li", { class: "muted" }, "Thinking…");
        log.append(thinking);
        const data = await step();
        thinking.remove();
        const m = data.message;
        messages.push({ role: "assistant", content: m.content, ...(m.tool_calls.length ? { tool_calls: m.tool_calls.map(({ id, name, arguments: args }) => ({ id, name, arguments: args })) } : {}) });
        if (m.content) log.append(el("li", { class: "assistant" }, m.content));
        if (!m.tool_calls.length) break;
        for (const call of m.tool_calls) {
          const out = await runCall(call);
          messages.push({ role: "tool", tool_call_id: call.id, name: call.name, content: clip(out) });
        }
        if (i === MAX_STEPS - 1) log.append(el("li", { class: "muted" }, "Stopped after several steps. Say what to do next."));
      }
    } catch (err) {
      const code = err?.code;
      log.append(el("li", { class: "error", role: "alert" }, code === "ai_disabled" ? "AI is turned off for this organization. An admin can turn it on in Settings → AI." : code === "quota_exceeded" ? "Your organization has used today's assistant steps." : code === "ai_unavailable" ? "The assistant isn't available right now. Try again in a moment." : "Something went wrong."));
    } finally {
      working = false;
      refreshUndo();
      button.disabled = false;
      input.focus();
    }
  });

  return {
    /** The editor's Undo button undid the latest change. */
    undone() {
      const last = edits.pop();
      if (!last) return;
      last.card.classList.add("undone");
      last.card.querySelector(".step-state").textContent = "Undone";
      refreshUndo();
    },
    /** True while the assistant works or an undo replays steps (the editor's Undo waits). */
    get busy() {
      return working;
    },
    get edits() {
      return edits.map((e) => ({ name: e.name, args: e.args }));
    },
    conversationId,
  };
}
