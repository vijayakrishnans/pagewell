// PW-89: identity-worker's internal lookup of people behind user ids (for api-edge's members list).
import { createFakeRepository } from "./helpers/fake-repository";
import type { Env } from "../../../apps/identity-worker/src/env";
import { handleUsersLookup } from "../../../apps/identity-worker/src/handlers/users-lookup";

const env = {} as Env;
const ANA = "11111111-1111-4111-8111-111111111111";
const BEN = "22222222-2222-4222-8222-222222222222";
const pub = (uuid: string) => `usr_${uuid.replace(/-/g, "")}`;
const post = (body: unknown) => new Request("https://identity.internal/v1/internal/users/lookup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

describe("users lookup (PW-89)", () => {
  it("returns email and display name for each known user id, once", async () => {
    const repo = createFakeRepository();
    await repo.createUser({ id: ANA, email: "Ana@Example.com", emailLower: "ana@example.com", displayName: "Ana", createdAt: new Date() });
    await repo.createUser({ id: BEN, email: "ben@example.com", emailLower: "ben@example.com", displayName: null, createdAt: new Date() });
    const res = await handleUsersLookup(post({ ids: [pub(ANA), pub(BEN), pub(ANA), `usr_${"9".repeat(32)}`] }), env, "req", { repo });
    expect(res.status).toBe(200);
    const users = ((await res.json()) as { data: { users: unknown[] } }).data.users;
    expect(users).toEqual([
      { id: pub(ANA), email: "Ana@Example.com", displayName: "Ana" },
      { id: pub(BEN), email: "ben@example.com", displayName: null },
    ]);
  });

  it("refuses anything but up to 200 user ids, and anything but POST", async () => {
    const repo = createFakeRepository();
    for (const body of [{}, { ids: "usr_x" }, { ids: ["sk_123"] }, { ids: Array.from({ length: 201 }, () => pub(ANA)) }]) {
      expect((await handleUsersLookup(post(body), env, "req", { repo })).status).toBe(422);
    }
    expect((await handleUsersLookup(new Request("https://identity.internal/v1/internal/users/lookup"), env, "req", { repo })).status).toBe(405);
  });
});
