// Editor tokens in the identity schema (PW11, risk PW-N), on a real migrated SQLite: stored by
// hash, found with their user, and not found once their session is revoked or either has expired.
import type { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { createSqlExecutor } from "@saas/db/d1";
import { createIdentityRepository, type IdentityRepository } from "@saas/db/identity";
import { manifest } from "@saas/db";
import { d1Over, migratedDatabase, MIGRATIONS_ROOT } from "./sqlite-harness.js";

const ORG = "org_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const DOC = "doc_11111111111111111111111111111111";
const HOUR = 60 * 60 * 1000;

let db: DatabaseSync;
let repo: IdentityRepository;
beforeEach(() => {
  db = migratedDatabase();
  repo = createIdentityRepository(createSqlExecutor(d1Over(db)));
});
afterEach(() => db.close());
const ok = <T>(r: { ok: true; value: T } | { ok: false; error: unknown }): T => {
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value;
};

async function sessionFor(expiresAt = new Date(Date.now() + 24 * HOUR)) {
  const userId = randomUUID();
  ok(await repo.createUser({ id: userId, email: `${userId}@example.com`, emailLower: `${userId}@example.com`, createdAt: new Date() }));
  const sessionId = randomUUID();
  ok(await repo.createSession({ id: sessionId, userId, tokenHash: `session-${sessionId}`, expiresAt, createdAt: new Date() }));
  return { userId, sessionId };
}

async function mint(sessionId: string, userId: string, expiresAt = new Date(Date.now() + 8 * HOUR)) {
  const tokenHash = createHash("sha256").update(randomUUID()).digest("hex");
  const token = ok(await repo.createEditorToken({ id: randomUUID(), sessionId, userId, tokenHash, orgId: ORG, documentId: DOC, expiresAt, createdAt: new Date() }));
  return { token, tokenHash };
}

describe("migration 300_identity_editor_tokens", () => {
  it("is in the manifest under identity, with the on-disk checksum", () => {
    const entry = manifest.migrations.find((m) => m.id === "300_identity_editor_tokens");
    expect(entry?.context).toBe("identity");
    expect(entry?.checksum).toBe(createHash("sha256").update(readFileSync(resolve(MIGRATIONS_ROOT, "300_identity_editor_tokens/up.sql"), "utf8")).digest("hex"));
  });
});

describe("editor tokens", () => {
  it("are stored by hash and found with their session and user", async () => {
    const { userId, sessionId } = await sessionFor();
    const { token, tokenHash } = await mint(sessionId, userId);
    expect(token).toMatchObject({ sessionId, userId, orgId: ORG, documentId: DOC });
    const found = ok(await repo.getEditorTokenWithUserByTokenHash(tokenHash));
    expect(found.token.id).toBe(token.id);
    expect(found.session.id).toBe(sessionId);
    expect(found.user.id).toBe(userId);
    const columns = (db.prepare("PRAGMA table_info(identity_editor_tokens)").all() as Array<{ name: string }>).map((c) => c.name);
    expect(columns).not.toContain("token");
  });

  it("are not found once the session is revoked", async () => {
    const { userId, sessionId } = await sessionFor();
    const { tokenHash } = await mint(sessionId, userId);
    ok(await repo.revokeSession(sessionId, new Date()));
    const r = await repo.getEditorTokenWithUserByTokenHash(tokenHash);
    expect(r.ok).toBe(false);
  });

  it("are expired when the token or its session has expired", async () => {
    const a = await sessionFor();
    const past = await mint(a.sessionId, a.userId, new Date(Date.now() - 1000));
    expect(await repo.getEditorTokenWithUserByTokenHash(past.tokenHash)).toMatchObject({ ok: false, error: { kind: "expired" } });
    const b = await sessionFor(new Date(Date.now() - 1000));
    const live = await mint(b.sessionId, b.userId);
    expect(await repo.getEditorTokenWithUserByTokenHash(live.tokenHash)).toMatchObject({ ok: false, error: { kind: "expired" } });
  });

  it("refuse a duplicate hash", async () => {
    const { userId, sessionId } = await sessionFor();
    const { tokenHash } = await mint(sessionId, userId);
    const again = await repo.createEditorToken({ id: randomUUID(), sessionId, userId, tokenHash, orgId: ORG, documentId: DOC, expiresAt: new Date(Date.now() + HOUR), createdAt: new Date() });
    expect(again).toMatchObject({ ok: false, error: { kind: "conflict" } });
  });
});
