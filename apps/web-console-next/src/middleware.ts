// The console's CSP with a fresh nonce per request (PW-100, OWASP A05): no 'unsafe-inline' for
// scripts. Next reads the nonce from the request's CSP header and puts it on its own scripts;
// the root layout passes it to the console's one inline script and to next-themes (x-nonce).
import { NextResponse, type NextRequest } from "next/server";
import { consoleCsp } from "../security-headers.mjs";

export function middleware(request: NextRequest) {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const nonce = btoa(String.fromCharCode(...bytes));
  const csp = consoleCsp(nonce);
  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set("content-security-policy", csp);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  // Pages, not Next's static files (their scripts are loaded by nonce-bearing pages).
  matcher: [
    {
      source: "/((?!_next/static|_next/image|favicon|icon|apple-icon|manifest.webmanifest|robots.txt|sitemap.xml).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
