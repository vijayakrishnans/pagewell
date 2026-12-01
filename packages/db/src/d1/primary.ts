/**
 * The platform database read from its primary (PW-101): D1's Sessions API with "first-primary".
 * With read replication on, a replica a few seconds behind would let a signed-out session, a
 * revoked key, a removed grant or a turned-off link keep working (seen on stage, PW-38). The
 * workers that decide access open one session per request with this. Where sessions are not
 * available (local tests, a hand-written binding), the binding itself.
 */
export function primarySession<T>(db: T): T {
  if (!db) return db;
  const withSession = (db as { withSession?: (constraint: string) => unknown }).withSession;
  return (typeof withSession === "function" ? withSession.call(db, "first-primary") : db) as T;
}

/** The same env with PLATFORM_DB read from its primary, for one request (PW-101). */
export function withPrimaryDb<E extends { PLATFORM_DB?: unknown }>(env: E): E {
  return env.PLATFORM_DB ? { ...env, PLATFORM_DB: primarySession(env.PLATFORM_DB) } : env;
}
