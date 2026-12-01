// The console's security headers (PW-26, OWASP A05): every route, a CSP with no plugins or
// framing, and an opener policy that still lets the editor tab ask the console for its session.
import { consoleCsp, SECURITY_HEADERS } from "../../../apps/web-console-next/security-headers.mjs";

const header = (k: string) => SECURITY_HEADERS.find((h: { key: string }) => h.key === k)?.value;

describe("console security headers", () => {
  const CONSOLE_CSP = consoleCsp("cmFuZG9tbm9uY2UxMjM0NQ==");

  it("runs only scripts with this request's nonce: no unsafe-inline, no eval (PW-100)", () => {
    const script = CONSOLE_CSP.split("; ").find((d: string) => d.startsWith("script-src "))!;
    expect(script).toBe("script-src 'self' 'nonce-cmFuZG9tbm9uY2UxMjM0NQ==' 'strict-dynamic'");
    expect(consoleCsp("b3RoZXJub25jZTk4NzY1NA==")).toContain("'nonce-b3RoZXJub25jZTk4NzY1NA=='");
    for (const bad of ["", "short", "x' 'unsafe-inline", "abc;script-src *"]) expect(() => consoleCsp(bad)).toThrow();
    // Style elements need the nonce too; only style attributes stay inline (PW-111).
    const style = CONSOLE_CSP.split("; ").filter((d: string) => d.startsWith("style-src"));
    expect(style).toEqual(["style-src 'self' 'nonce-cmFuZG9tbm9uY2UxMjM0NQ=='", "style-src-attr 'unsafe-inline'"]);
    // The static headers carry no CSP of their own: one policy, from the middleware.
    expect(SECURITY_HEADERS.some((h: { key: string }) => h.key === "Content-Security-Policy")).toBe(false);
  });

  it("frames nothing, loads no plugins, and keeps scripts to this origin", () => {
    for (const d of ["default-src 'self'", "script-src 'self'", "object-src 'none'", "frame-ancestors 'none'", "frame-src 'none'", "base-uri 'self'", "form-action 'self'"]) expect(CONSOLE_CSP).toContain(d);
    expect(CONSOLE_CSP).not.toContain("unsafe-eval");
    expect(header("X-Frame-Options")).toBe("DENY");
    expect(header("X-Content-Type-Options")).toBe("nosniff");
    expect(header("Strict-Transport-Security")).toMatch(/max-age=31536000/);
    expect(header("Permissions-Policy")).toContain("camera=()");
  });

  it("allows the editor popup to talk back (same-origin-allow-popups, not same-origin)", () => {
    expect(header("Cross-Origin-Opener-Policy")).toBe("same-origin-allow-popups");
  });
});
