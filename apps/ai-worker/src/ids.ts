import { hexToUuid, uuidToHex, type Uuid } from "@saas/db/ids";

export function toPublic(kind: string, uuid: string): string {
  return `${kind}_${uuidToHex(uuid)}`;
}

export function fromPublic(kind: string, publicId: string | null | undefined): Uuid | null {
  if (typeof publicId !== "string" || !publicId.startsWith(`${kind}_`)) return null;
  const hex = publicId.slice(kind.length + 1);
  if (!/^[0-9a-f]{32}$/.test(hex)) return null;
  return hexToUuid(hex) as Uuid | null;
}

const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");

export function generateRequestId(): string {
  const buf = new Uint8Array(12);
  crypto.getRandomValues(buf);
  return `req_${hex(buf)}`;
}

export function randomUuid(): string {
  return crypto.randomUUID();
}

/** A confirmation token: 24 random bytes, base64url. Only its SHA-256 is stored. */
export function newToken(): string {
  const b = new Uint8Array(24);
  crypto.getRandomValues(b);
  return "cfm_" + btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
