// PW-101: the access-deciding workers read the platform database from its primary.
import { createSqlExecutor, primarySession, withPrimaryDb, type D1Binding } from "@saas/db/d1";

describe("primarySession", () => {
  it("opens a first-primary session when the binding has the Sessions API", async () => {
    const asked: string[] = [];
    const statement = (sql: string) => {
      const s = { all: async () => ({ results: [{ sql }], meta: {} }), run: async () => ({ results: [], meta: { changes: 0 } }), bind: () => s };
      return s;
    };
    const session = { prepare: statement } as unknown as D1Binding;
    const db = { withSession: (c: string) => (asked.push(c), session), prepare: () => { throw new Error("the replica was used"); } };
    const primary = primarySession(db);
    expect(asked).toEqual(["first-primary"]);
    const rows = await createSqlExecutor(primary as unknown as D1Binding).execute("SELECT 1");
    expect(rows.rows).toEqual([{ sql: "SELECT 1" }]);
  });

  it("uses the binding itself without the Sessions API, and leaves the rest of env alone", () => {
    const plain = { prepare: () => null };
    expect(primarySession(plain)).toBe(plain);
    const env = { PLATFORM_DB: { withSession: () => "session" }, ENVIRONMENT: "test" };
    expect(withPrimaryDb(env)).toEqual({ PLATFORM_DB: "session", ENVIRONMENT: "test" });
    expect(env.PLATFORM_DB).not.toBe("session");
    const none = { ENVIRONMENT: "test" } as { ENVIRONMENT: string; PLATFORM_DB?: unknown };
    expect(withPrimaryDb(none)).toBe(none);
  });
});
