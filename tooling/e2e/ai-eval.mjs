#!/usr/bin/env node
// The golden eval for chat with documents (PW8), on a deployed environment. Five generated
// documents (every name, number and company is made up) with facts on known pages, and thirty
// questions. Each question is asked across all five documents; it passes when the answer cites
// at least one source and every citation is on a page that holds the fact. The target is 90%.
//
//   node tooling/e2e/ai-eval.mjs [--api https://pagewell-api-edge-stage.<sub>.workers.dev] [--json out.json]
//
// Signs in with the codes stage returns inline (refuses elsewhere); the session stays in memory.
import { writeFileSync } from "node:fs";

const arg = (n, f) => {
  const i = process.argv.indexOf(`--${n}`);
  return i >= 0 ? process.argv[i + 1] : f;
};
const API = arg("api", "https://pagewell-api-edge-stage.vijayakrishnan12994.workers.dev").replace(/\/$/, "");
const TARGET = 0.9;
const run = Date.now().toString(36);

export const CORPUS = [
  {
    name: "Invoice Acme 2026-114.pdf",
    pages: [
      "Invoice 2026-114. Vendor: Acme Supplies Ltd, 12 Quarry Road, Sheffield. Invoice date: 3 October 2026. Generated test document; nothing here is real.",
      "Line items. 40 boxes of recycled copier paper at $12.50 per box. 6 toner cartridges at $89.00 each. Delivered to the north warehouse on 5 October 2026.",
      "Summary. The total amount due is $4,812.50. Payment is due within 30 days of the invoice date. Late payments incur a fee of 2% per month.",
      "Remittance. Pay by bank transfer to Acme Supplies Ltd, quoting reference ACM-114. Send remittance advice to accounts@acme.example.",
    ],
  },
  {
    name: "Invoice Globex 2026-207.pdf",
    pages: [
      "Invoice 2026-207. Vendor: Globex Logistics plc, Dock 9, Felixstowe. Invoice date: 12 October 2026. Generated test document; nothing here is real.",
      "Services. Freight of 3 pallets from Rotterdam to Leeds, £1,150 per pallet. Customs clearance fee £110.",
      "Summary. The total amount due is £3,560.00. Payment is due within 14 days. Late payments incur a fee of 5% of the amount outstanding.",
      "Questions about this invoice go to Priya Raman, credit controller, on extension 4471.",
    ],
  },
  {
    name: "Lease Unit 4B.pdf",
    pages: [
      "Lease of Unit 4B, Harbour Works. Landlord: Harbour Estates Ltd. Tenant: Northwind Studio Ltd. Generated test document; nothing here is real.",
      "Rent. The rent is £2,300 per calendar month, payable in advance on the first day of each month. The deposit is two months' rent, £4,600.",
      "Term. The lease runs for 36 months from 1 January 2027. The tenant may end it after 18 months by giving 3 months' written notice.",
      "Use. No pets are allowed in the unit. The tenant has two parking spaces, numbers 14 and 15.",
    ],
  },
  {
    name: "Employee handbook.pdf",
    pages: [
      "Working hours. The office is open from 9:30 to 17:30. Core hours, when everyone should be available, are 10:00 to 16:00. Generated test document.",
      "Annual leave. Every employee has 27 days of annual leave plus public holidays. Up to 5 unused days can be carried over to the next year.",
      "Sickness. You can self-certify sickness for up to 7 calendar days. After that a doctor's note is needed.",
      "Expenses. Claim expenses within 60 days of spending. Mileage in your own car is paid at 45p per mile.",
    ],
  },
  {
    name: "Project Kestrel status.pdf",
    pages: [
      "Project Kestrel status report. Project lead: Tomasz Nowak. The project started on 4 August 2026. Generated test document; nothing here is real.",
      "Budget. The approved budget is £180,000. Spent to date: £96,500. Forecast at completion: £172,000.",
      "Risks. The main risk is a supplier delay on the humidity sensors. Mitigation: a second supplier has been qualified (dual sourcing).",
      "Next milestone. The pilot runs at the Bristol depot, starting on 15 February 2027, with 12 delivery vans.",
    ],
  },
];

// [question, document index, page] — the page that holds the fact.
export const QUESTIONS = [
  ["What is the invoice date of the Acme invoice?", 0, 1],
  ["How much does one box of copier paper cost on the Acme invoice?", 0, 2],
  ["How many toner cartridges did Acme supply?", 0, 2],
  ["What is the total amount due on the Acme invoice?", 0, 3],
  ["Within how many days must the Acme invoice be paid?", 0, 3],
  ["What reference should be quoted when paying Acme?", 0, 4],
  ["Where should remittance advice for Acme be sent?", 0, 4],
  ["Which company issued invoice 2026-207?", 1, 1],
  ["How many pallets did Globex ship, and from where to where?", 1, 2],
  ["What is the customs clearance fee on the Globex invoice?", 1, 2],
  ["What is the total due on the Globex invoice?", 1, 3],
  ["What is the late payment fee on the Globex invoice?", 1, 3],
  ["Who should I contact about the Globex invoice?", 1, 4],
  ["Who is the landlord of Unit 4B?", 2, 1],
  ["What is the monthly rent for Unit 4B?", 2, 2],
  ["How much is the deposit for Unit 4B?", 2, 2],
  ["How long is the lease of Unit 4B and when does it start?", 2, 3],
  ["Can the tenant of Unit 4B end the lease early?", 2, 3],
  ["Are pets allowed in Unit 4B?", 2, 4],
  ["Which parking spaces come with Unit 4B?", 2, 4],
  ["What are the core hours in the employee handbook?", 3, 1],
  ["How many days of annual leave do employees get?", 3, 2],
  ["How many unused leave days can be carried over?", 3, 2],
  ["For how long can an employee self-certify sickness?", 3, 3],
  ["What is the mileage rate for using your own car?", 3, 4],
  ["Who leads Project Kestrel?", 4, 1],
  ["What is the approved budget of Project Kestrel?", 4, 2],
  ["How much has Project Kestrel spent so far?", 4, 2],
  ["What is the main risk on Project Kestrel and how is it mitigated?", 4, 3],
  ["Where and when does the Kestrel pilot start?", 4, 4],
];

// The PDFs hold their pages' real text (PW-112). Since PW-73 every upload starts a text job that
// stores what the PDF actually says, replacing the text this eval stores: a PDF that only said
// "Generated eval page N" left Ask nothing to find (0/30 on stage, 2026-12-01).
const WIN_ANSI = { "€": 0x80, "‚": 0x82, "„": 0x84, "…": 0x85, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "–": 0x96, "—": 0x97 };

/** A PDF string literal in WinAnsi: \\, ( and ) escaped, anything past ASCII as an octal escape. */
function pdfString(text) {
  let out = "(";
  for (const ch of text) {
    const code = WIN_ANSI[ch] ?? ch.codePointAt(0);
    if (ch === "\\" || ch === "(" || ch === ")") out += `\\${ch}`;
    else if (code >= 0x20 && code < 0x7f) out += ch;
    else if (code <= 0xff) out += `\\${code.toString(8).padStart(3, "0")}`;
    else out += "?";
  }
  return `${out})`;
}

function wrap(text, width = 80) {
  const lines = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    if (line && line.length + 1 + word.length > width) {
      lines.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  return lines;
}

function fixturePdf(pageTexts) {
  const n = pageTexts.length;
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", `<< /Type /Pages /Kids [${Array.from({ length: n }, (_, i) => `${4 + i * 2} 0 R`).join(" ")}] /Count ${n} >>`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"];
  pageTexts.forEach((pageText, i) => {
    const body = wrap(pageText).map((l) => `${pdfString(l)} Tj T*`).join(" ");
    const text = `BT /F1 11 Tf 14 TL 72 740 Td ${body} ET`;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`);
    objects.push(`<< /Length ${text.length} >>\nstream\n${text}\nendstream`);
  });
  // Everything above is ASCII (octal escapes), so string offsets are byte offsets.
  let out = "%PDF-1.7\n";
  const offsets = [];
  objects.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}

async function call(token, method, path, { body, headers = {}, json } = {}) {
  const h = new Headers(headers);
  if (token) h.set("authorization", `Bearer ${token}`);
  if (json !== undefined) {
    h.set("content-type", "application/json");
    body = JSON.stringify(json);
  }
  return fetch(API + path, { method, headers: h, body });
}
const data = async (res) => (await res.json()).data;

if (process.argv[1]?.endsWith("ai-eval.mjs")) {
  const s = await data(await call(null, "POST", "/v1/auth/login/start", { json: { email: `pw-ai-eval-${run}@example.com` } }));
  if (s?.delivery?.mode !== "local_debug") {
    console.error("This environment does not return login codes inline (not stage?); stopping.");
    process.exit(2);
  }
  const token = (await data(await call(null, "POST", "/v1/auth/login/complete", { json: { challengeId: s.challengeId, code: s.delivery.code } }))).token;
  const org = (await data(await call(token, "POST", "/v1/organizations", { json: { name: "AI eval", slug: `ai-eval-${run}` } }))).organization.id;
  const A = `/v1/organizations/${org}`;
  const ids = [];
  for (const d of CORPUS) {
    const doc = (await data(await call(token, "POST", `${A}/documents?name=${encodeURIComponent(d.name)}`, { body: fixturePdf(d.pages), headers: { "content-type": "application/pdf", "x-pagewell-page-count": String(d.pages.length) } }))).document;
    const put = await call(token, "PUT", `${A}/documents/${doc.id}/versions/1/text`, { json: { pages: d.pages.map((text, i) => ({ page: i + 1, text })) } });
    if (put.status !== 204) throw new Error(`storing text failed: ${put.status}`);
    ids.push(doc.id);
  }
  console.log(`corpus: ${CORPUS.length} documents, ${QUESTIONS.length} questions`);
  const results = [];
  for (const [question, di, page] of QUESTIONS) {
    const t0 = Date.now();
    const res = await call(token, "POST", `${A}/ask`, { json: { question, documentIds: ids } });
    const ms = Date.now() - t0;
    if (res.status !== 200) {
      results.push({ question, pass: false, error: res.status, ms });
      console.log(`✗ ${question} — HTTP ${res.status}`);
      continue;
    }
    const d = await data(res);
    const cited = d.citations.map((c) => ({ doc: ids.indexOf(c.documentId), page: c.page }));
    const pass = cited.length > 0 && cited.every((c) => c.doc === di && c.page === page);
    results.push({ question, expected: { doc: di, page }, cited, pass, ms, answer: d.answer });
    console.log(`${pass ? "✓" : "✗"} ${question} — cited ${cited.map((c) => `d${c.doc}p${c.page}`).join(",") || "nothing"} (${ms} ms)`);
  }
  const passed = results.filter((r) => r.pass).length;
  const score = passed / results.length;
  const median = [...results.map((r) => r.ms)].sort((a, b) => a - b)[Math.floor(results.length / 2)];
  console.log(`\ncitation correctness: ${passed}/${results.length} = ${(score * 100).toFixed(1)}% (target ${TARGET * 100}%), median ${median} ms per answer`);
  const out = arg("json", null);
  if (out) writeFileSync(out, JSON.stringify({ api: API, score, passed, total: results.length, median, results }, null, 2));
  process.exit(score >= TARGET ? 0 : 1);
}
