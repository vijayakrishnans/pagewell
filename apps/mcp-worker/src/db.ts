import type { Env } from "./env.js";

/**
 * The platform database, read from its primary (D1's Sessions API, "first-primary"). Tokens,
 * confirmations and connections must reflect a revocation at once: a read replica a few seconds
 * behind would let a disconnected app keep working (seen on stage, PW-38). Where sessions are not
 * available (local tests), the binding itself.
 */
export function primaryDb(env: Env): D1Database | null {
  const db = env.PLATFORM_DB;
  if (!db) return null;
  const withSession = (db as { withSession?: (constraint: string) => unknown }).withSession;
  return (typeof withSession === "function" ? withSession.call(db, "first-primary") : db) as D1Database;
}
