import type { Env } from "./env.js";
import { fromPublic, toPublic } from "./ids.js";

// Who an MCP session is. Every session is bound to one org and one principal:
//   - a Cirrus API key (a service principal with a role in one org), resolved by identity-worker;
//   - an OAuth access token issued to an MCP client for a person in one org (PW-36).
// A bearer that resolves to anything else (a console session, a key with no org) is refused:
// MCP never guesses which org a call is for.

export interface Principal {
  orgId: string;
  orgPublic: string;
  subjectType: "user" | "service_principal";
  subjectId: string;
  email: string | null;
  /** What the audit log calls the caller: agent:<client name>. */
  client: string;
  via: "api_key" | "oauth";
}

const BEARER = /^Bearer\s+([\x21-\x7e]{16,512})$/i;

export function bearerOf(request: Request): string | null {
  return request.headers.get("authorization")?.match(BEARER)?.[1] ?? null;
}

interface Resolved {
  data?: { actor?: { actorType?: string; actorId?: string; email?: string; orgId?: string } };
}

/** An API key → its principal, or null (unknown, revoked, expired, or not an org key). */
export async function resolveApiKey(env: Env, token: string, requestId: string): Promise<Principal | null> {
  if (!env.IDENTITY_WORKER) return null;
  let body: Resolved;
  try {
    const res = await env.IDENTITY_WORKER.fetch("https://identity.internal/v1/auth/resolve", {
      method: "GET",
      headers: { authorization: `Bearer ${token}`, "x-request-id": requestId },
    });
    if (!res.ok) return null;
    body = (await res.json()) as Resolved;
  } catch {
    return null;
  }
  const actor = body.data?.actor;
  if (actor?.actorType !== "service_principal" || typeof actor.actorId !== "string" || typeof actor.orgId !== "string") return null;
  // identity-worker gives the org as a UUID or its public form; carry both.
  const orgId = fromPublic("org", actor.orgId) ?? (/^[0-9a-f-]{36}$/.test(actor.orgId) ? actor.orgId : null);
  if (!orgId) return null;
  return { orgId, orgPublic: toPublic("org", orgId), subjectType: "service_principal", subjectId: actor.actorId, email: null, client: "api-key", via: "api_key" };
}
