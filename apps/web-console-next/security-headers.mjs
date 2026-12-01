// The console's security headers (OWASP A05, PW-26), applied to every route by next.config.mjs.
//
// - CSP (set per request by src/middleware.ts, PW-100): scripts only with this request's nonce
//   ('strict-dynamic' lets those load Next's chunks; no 'unsafe-inline', no eval). Style elements
//   need the nonce too (PW-111: Radix's scroll lock gets it through get-nonce); only style
//   attributes stay inline (style-src-attr), as React's style={…} cannot carry a nonce. No
//   plugins, no framing, no <base> or form posts elsewhere.
//   connect-src is any https origin: the console talks to the API of the environment it targets,
//   whose origin is chosen at runtime (lib/app-config.ts).
// - COOP same-origin-allow-popups: the console opens the editor in a new tab and answers its
//   hello over window.opener (lib/drive.ts); plain same-origin would cut that link.
// - No camera, microphone or location; HSTS; nosniff; a strict referrer.

/** The console's CSP for one response; `nonce` is fresh per request (src/middleware.ts). */
export function consoleCsp(nonce) {
  if (!/^[A-Za-z0-9+/=_-]{16,}$/.test(nonce)) throw new Error("a nonce of at least 16 base64 characters");
  return CSP_BASE.replace("script-src 'self'", `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`).replace("style-src 'self' 'unsafe-inline'", `style-src 'self' 'nonce-${nonce}'; style-src-attr 'unsafe-inline'`);
}

const CSP_BASE = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self' https:",
  "frame-src 'none'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

/** Every response's other security headers (next.config.mjs); the CSP comes from the middleware. */
export const SECURITY_HEADERS = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
];
