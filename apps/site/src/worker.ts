// Pagewell's public site (PW11): landing, pricing, help docs, the MCP page and a comparison.
// Static pages built by scripts/build.mjs; this worker fills in the links to the editor, console
// and API of its own environment (from its host name, like the editor does) and adds the
// security headers. The pages carry no script at all.

export interface Env {
  ASSETS: Fetcher;
  /** Overrides for local runs (wrangler dev --var). */
  EDITOR_ORIGIN?: string;
  CONSOLE_ORIGIN?: string;
  API_ORIGIN?: string;
}

const SITE_HOST = /^pagewell-site-(stage|prod|dev)\.([a-z0-9-]+\.workers\.dev)$/;
const ORIGIN = /^https?:\/\/[a-z0-9.-]+(:\d{1,5})?$/;

export interface Peers {
  editor: string;
  console: string;
  api: string;
}

/** The editor, console and API this site deploy links to. Local runs fall back to stage-like placeholders. */
export function peers(host: string, env: Pick<Env, "EDITOR_ORIGIN" | "CONSOLE_ORIGIN" | "API_ORIGIN">): Peers {
  const m = host.toLowerCase().match(SITE_HOST);
  const pick = (override: string | undefined, service: string) =>
    override && ORIGIN.test(override) ? override : m ? `https://pagewell-${service}-${m[1]}.${m[2]}` : `https://pagewell-${service}.invalid`;
  return { editor: pick(env.EDITOR_ORIGIN, "editor-web"), console: pick(env.CONSOLE_ORIGIN, "web-console-next"), api: pick(env.API_ORIGIN, "api-edge") };
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Fill the build's placeholders: the peers, and __SITE__ (this deploy's own origin, for the
 *  canonical and Open Graph URLs, the sitemap and robots.txt, PW-88). */
export function fill(html: string, p: Peers, site = ""): string {
  return html
    .replaceAll("__EDITOR__", escapeHtml(p.editor))
    .replaceAll("__CONSOLE__", escapeHtml(p.console))
    .replaceAll("__API__", escapeHtml(p.api))
    .replaceAll("__SITE__", escapeHtml(site));
}

/** The responses that carry placeholders: pages, the sitemap, robots.txt. */
const FILLED = /^(text\/html|application\/xml|text\/xml|text\/plain)\b/;

export const SECURITY_HEADERS: Record<string, string> = {
  "content-security-policy": "default-src 'none'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "strict-origin-when-cross-origin",
  "strict-transport-security": "max-age=31536000; includeSubDomains",
  "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=()",
};

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/health") return Response.json({ ok: true }, { headers: SECURITY_HEADERS });
    if (request.method !== "GET" && request.method !== "HEAD") return new Response("Method not allowed", { status: 405, headers: { allow: "GET, HEAD", ...SECURITY_HEADERS } });

    const asset = await env.ASSETS.fetch(request);
    const headers = new Headers(asset.headers);
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) headers.set(k, v);
    if (!FILLED.test(headers.get("content-type") ?? "") || request.method === "HEAD" || !asset.body) {
      return new Response(asset.body, { status: asset.status, headers });
    }
    const html = fill(await asset.text(), peers(url.host, env), url.origin);
    headers.delete("content-length");
    headers.delete("etag");
    headers.set("cache-control", "public, max-age=300");
    return new Response(html, { status: asset.status, headers });
  },
};
