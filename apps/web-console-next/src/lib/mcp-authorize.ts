import { MCP_AUTHORIZE_KEYS } from "@saas/contracts/mcp";

// The consent step when an MCP client connects (PW7). /oauth/authorize sends the person to
// /mcp/authorize?<the client's parameters>; when they are not signed in yet, the page remembers
// that address, sends them to /login, and the post-sign-in step comes back to it.

const RETURN_KEY = "pagewell.mcp.returnTo";
const CONSENT_PATH = /^\/mcp\/authorize\?[^\s#\\]{1,4000}$/;
// An agent's request waiting for this person's approval (PW-58).
const APPROVE_PATH = /^\/mcp\/approve\/mca_[0-9a-f]{32}\?org=org_[0-9a-f]{32}$/;

/** Only the OAuth parameters the server checks; anything else in the address is dropped. */
export function pickAuthorizeParams(search: string): Record<string, string> {
  const sp = new URLSearchParams(search);
  const out: Record<string, string> = {};
  for (const k of MCP_AUTHORIZE_KEYS) {
    const v = sp.get(k);
    if (v !== null) out[k] = v;
  }
  return out;
}

export function isConsentPath(path: string): boolean {
  return CONSENT_PATH.test(path) || APPROVE_PATH.test(path);
}

export function saveReturnTo(path: string): void {
  if (!isConsentPath(path)) return;
  try {
    sessionStorage.setItem(RETURN_KEY, path);
  } catch {
    /* private mode: the person starts the connection again */
  }
}

/** The consent page to come back to after signing in, once. */
export function takeReturnTo(): string | null {
  try {
    const v = sessionStorage.getItem(RETURN_KEY);
    sessionStorage.removeItem(RETURN_KEY);
    return v && isConsentPath(v) ? v : null;
  } catch {
    return null;
  }
}
