// Editor tokens (PW11, risk PW-N): minted from a session only, for one org and one document, at
// most 8 hours and never past the session, stored as a hash, dead when the session is revoked.
import { createFakeRepository } from "./helpers/fake-repository";
import crypto from "node:crypto";

if (!globalThis.crypto?.subtle) {
  Object.defineProperty(globalThis, "crypto", { value: crypto.webcrypto });
}
if (typeof globalThis.crypto.randomUUID !== "function") {
  (globalThis.crypto as unknown as { randomUUID: () => string }).randomUUID = () => crypto.randomUUID();
}

import { createAuthService, EDITOR_TOKEN_TTL_MS } from "../../../apps/identity-worker/src/services/auth";
import { hashSha256 } from "../../../apps/identity-worker/src/crypto";

const ORG = "org_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const DOC = "doc_11111111111111111111111111111111";
const T0 = new Date("2026-01-15T10:00:00.000Z");

async function signedIn() {
  const repo = createFakeRepository();
  let now = T0;
  const auth = createAuthService({ repo, now: () => now });
  const start = await auth.startLogin("user@example.com");
  if ("error" in start) throw new Error("startLogin failed");
  const complete = await auth.completeLogin(start.challengeId, start.rawCode);
  if ("error" in complete) throw new Error("completeLogin failed");
  return { repo, auth, session: complete.token, at: (d: Date) => (now = d) };
}

describe("editor tokens", () => {
  it("are minted from a session for one org and document, and resolve as that user with that scope", async () => {
    const { repo, auth, session } = await signedIn();
    const minted = await auth.mintEditorToken(session, ORG, DOC);
    if ("error" in minted) throw new Error(minted.message);
    expect(minted.token).toMatch(/^pwe_[0-9a-f]{64}$/);
    expect(minted.expiresAt.getTime() - T0.getTime()).toBe(EDITOR_TOKEN_TTL_MS);

    // Only the hash is stored.
    const stored = [...repo._editorTokens.values()];
    expect(stored).toHaveLength(1);
    expect(stored[0]!.tokenHash).toBe(await hashSha256(minted.token));
    expect(JSON.stringify(stored)).not.toContain(minted.token);

    const resolved = await auth.resolveBearer(minted.token);
    if ("error" in resolved) throw new Error(resolved.message);
    const sessionActor = await auth.resolveBearer(session);
    if ("error" in sessionActor) throw new Error(sessionActor.message);
    expect(resolved.actorType).toBe("user");
    expect(resolved.actorId).toBe(sessionActor.actorId);
    expect(resolved.scope).toEqual({ kind: "editor", orgId: ORG, documentId: DOC });
    // It is not a session: nothing session-shaped comes back for it.
    expect(resolved.session).toBeUndefined();

    expect(repo._securityEvents.some((e) => e.eventType === "editor_token.created")).toBe(true);
  });

  it("cannot be minted from an API key, from another editor token, or without a token", async () => {
    const { auth, session } = await signedIn();
    const first = await auth.mintEditorToken(session, ORG, DOC);
    if ("error" in first) throw new Error(first.message);
    for (const bearer of [first.token, `sps_key_${"0".repeat(64)}`, "", "garbage"]) {
      const r = await auth.mintEditorToken(bearer, ORG, DOC);
      expect("error" in r && r.error).toBe("unauthenticated");
    }
  });

  it("need a well-formed org and document id", async () => {
    const { auth, session } = await signedIn();
    for (const [org, doc] of [
      ["org_1", DOC],
      [ORG, "doc_1"],
      [ORG, `${DOC}/../x`],
      [undefined, DOC],
      [ORG, 42],
    ]) {
      const r = await auth.mintEditorToken(session, org, doc);
      expect("error" in r && r.error).toBe("validation_failed");
    }
  });

  it("stop working after 8 hours", async () => {
    const { auth, session, at } = await signedIn();
    const minted = await auth.mintEditorToken(session, ORG, DOC);
    if ("error" in minted) throw new Error(minted.message);
    at(new Date(T0.getTime() + EDITOR_TOKEN_TTL_MS - 1000));
    expect("error" in (await auth.resolveBearer(minted.token))).toBe(false);
    at(new Date(T0.getTime() + EDITOR_TOKEN_TTL_MS));
    expect("error" in (await auth.resolveBearer(minted.token))).toBe(true);
  });

  it("never outlive their session", async () => {
    const { repo, auth, session, at } = await signedIn();
    const s = [...repo._sessions.values()][0]!;
    s.expiresAt = new Date(T0.getTime() + 60 * 60 * 1000);
    const minted = await auth.mintEditorToken(session, ORG, DOC);
    if ("error" in minted) throw new Error(minted.message);
    expect(minted.expiresAt.getTime()).toBe(s.expiresAt.getTime());
    at(new Date(s.expiresAt.getTime()));
    expect("error" in (await auth.resolveBearer(minted.token))).toBe(true);
  });

  it("die when their session is signed out", async () => {
    const { auth, session } = await signedIn();
    const minted = await auth.mintEditorToken(session, ORG, DOC);
    if ("error" in minted) throw new Error(minted.message);
    expect("error" in (await auth.logout(session))).toBe(false);
    expect("error" in (await auth.resolveBearer(minted.token))).toBe(true);
  });

  it("are unknown when malformed or never minted", async () => {
    const { auth } = await signedIn();
    for (const t of [`pwe_${"0".repeat(64)}`, "pwe_short", `pwe_${"Z".repeat(64)}`]) {
      expect("error" in (await auth.resolveBearer(t))).toBe(true);
    }
  });
});

describe("renewing an editor token (PW-91)", () => {
  it("gives a fresh token for the same document; the old one works a minute more, then stops", async () => {
    const { auth, session, at } = await signedIn();
    const minted = await auth.mintEditorToken(session, ORG, DOC);
    if ("error" in minted) throw new Error(minted.message);
    at(new Date(T0.getTime() + 7 * 3_600_000)); // an hour before it would run out
    const renewed = await auth.renewEditorToken(minted.token);
    if ("error" in renewed) throw new Error(renewed.message);
    expect(renewed.token).not.toBe(minted.token);
    expect(renewed.expiresAt.getTime()).toBeGreaterThan(minted.expiresAt.getTime());
    const fresh = await auth.resolveBearer(renewed.token);
    if ("error" in fresh) throw new Error(fresh.message);
    expect(fresh.scope).toEqual({ kind: "editor", orgId: ORG, documentId: DOC });
    // The old token: still good for in-flight requests, gone after the grace minute.
    expect("error" in (await auth.resolveBearer(minted.token))).toBe(false);
    at(new Date(T0.getTime() + 7 * 3_600_000 + 61_000));
    expect("error" in (await auth.resolveBearer(minted.token))).toBe(true);
    expect("error" in (await auth.resolveBearer(renewed.token))).toBe(false);
  });

  it("only a live editor token renews: not a session, not an expired one, not after sign-out", async () => {
    const { auth, session, at } = await signedIn();
    expect(await auth.renewEditorToken(session)).toMatchObject({ error: "unauthenticated" });
    const minted = await auth.mintEditorToken(session, ORG, DOC);
    if ("error" in minted) throw new Error(minted.message);
    at(new Date(minted.expiresAt.getTime() + 1));
    expect(await auth.renewEditorToken(minted.token)).toMatchObject({ error: "unauthenticated" });
    at(T0);
    const again = await auth.mintEditorToken(session, ORG, DOC);
    if ("error" in again) throw new Error(again.message);
    await auth.logout(session);
    expect(await auth.renewEditorToken(again.token)).toMatchObject({ error: "unauthenticated" });
  });
});
