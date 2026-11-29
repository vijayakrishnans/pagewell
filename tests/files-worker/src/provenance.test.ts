import { toPublic } from "@files-worker/ids";
import { fixturePdf, world, type World } from "./harness.js";

// Edit by chat (PW9): a save made with the assistant carries its tools (x-pagewell-provenance);
// the version is recorded as the agent's, and its provenance never repeats document content.

const ORG_A = "aaaaaaaa-0000-4000-8000-00000000000a";
const A = `/v1/organizations/${toPublic("org", ORG_A)}`;
const ALICE = "usr_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const SP = "sp_a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1";
type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const json = async (res: Response) => (await res.json()) as Json;
const b64url = (o: unknown) => Buffer.from(typeof o === "string" ? o : JSON.stringify(o), "utf8").toString("base64url");

function setup(): World {
  const w = world();
  w.directory.add(ALICE, ORG_A, "owner");
  w.directory.add(SP, ORG_A, "builder");
  return w;
}

async function doc(w: World) {
  const r = await w.request("POST", `${A}/documents?name=Form.pdf`, { user: ALICE, body: fixturePdf(3), headers: { "content-type": "application/pdf", "x-pagewell-page-count": "3" } });
  return (await json(r)).data.document.id as string;
}

const save = (w: World, docId: string, base: number, provenance: string | null, user = ALICE, type?: string) =>
  w.request("POST", `${A}/documents/${docId}/versions`, {
    ...(type ? {} : { user }),
    body: fixturePdf(3),
    headers: { "content-type": "application/pdf", "x-pagewell-base-version": String(base), ...(provenance ? { "x-pagewell-provenance": provenance } : {}), ...(type ? { "x-actor-subject-id": user, "x-actor-subject-type": type } : {}) },
  });

describe("files-worker: agent provenance on a save", () => {
  it("records the version as the assistant's, with its tools and only numbers and names", async () => {
    const w = setup();
    const id = await doc(w);
    const prov = {
      agent: "assistant",
      conversation: "conv_abc12345",
      tools: [
        { name: "rotate_pages", args: { pages: [2], degrees: 90 } },
        { name: "fill_form", args: { values: { "Full name": "Ann Example", "Date of birth": "1990-01-01" } } },
        { name: "mark_redaction", args: { find: "Secret Codename", pages: [3] } },
        { name: "apply_redactions", args: {} },
      ],
    };
    const res = await save(w, id, 1, b64url(prov));
    expect(res.status).toBe(201);
    const v = (await json(res)).data.version;
    expect(v.actorKind).toBe("agent");
    expect(v.provenance).toEqual({
      agent: "assistant",
      conversation: "conv_abc12345",
      tools: [
        { name: "rotate_pages", args: { pages: [2], degrees: 90 } },
        { name: "fill_form", args: { fields: ["Full name", "Date of birth"] } },
        { name: "mark_redaction", args: { pages: [3] } },
        { name: "apply_redactions", args: {} },
      ],
    });
    const listed = (await json(await w.request("GET", `${A}/documents/${id}/versions`, { user: ALICE }))).data.versions as Json[];
    expect(listed.find((x) => x.version === 2)!.provenance.tools).toHaveLength(4);
    expect(listed.find((x) => x.version === 1)!.provenance).toBeNull();
    const stored = JSON.stringify(w.db.prepare("SELECT provenance_json FROM files_versions").all());
    expect(stored).not.toContain("Secret Codename");
    expect(stored).not.toContain("Ann Example");
    const audit = w.db.prepare("SELECT description FROM events_audit_entries ORDER BY rowid DESC LIMIT 1").get() as Json;
    expect(audit.description).toBe('Saved version 2 of "Form.pdf" with the assistant');
    // A plain save stays the person's.
    const plain = (await json(await save(w, id, 2, null))).data.version;
    expect([plain.actorKind, plain.provenance]).toEqual(["user", null]);
  });

  it("refuses a malformed record, read-only tools, and provenance from anything but a person", async () => {
    const w = setup();
    const id = await doc(w);
    const good = { agent: "assistant", conversation: "conv_abc12345", tools: [{ name: "rotate_pages", args: { degrees: 90 } }] };
    for (const bad of ["not base64!", b64url("{not json"), b64url({ ...good, agent: "someone" }), b64url({ ...good, conversation: "x" }), b64url({ ...good, tools: [] }), b64url({ ...good, tools: [{ name: "read_pages", args: {} }] }), b64url({ ...good, tools: [{ name: "format_disk", args: {} }] }), b64url("x".repeat(9000))]) {
      expect((await save(w, id, 1, bad)).status).toBe(422);
    }
    expect((await save(w, id, 1, b64url(good), SP, "service_principal")).status).toBe(422);
    expect((await save(w, id, 1, b64url(good))).status).toBe(201);
  });
});
