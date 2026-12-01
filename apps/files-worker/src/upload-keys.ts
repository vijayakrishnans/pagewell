// Upload keys (PW-104): `x-pagewell-upload-key` on POST /documents makes the document once per
// org, uploader and key. Sent again, the same document comes back (200, not 201) instead of a
// copy. e-sign completion uses one per envelope, so a retry after a crash between its upload and
// marking the envelope complete cannot leave two sealed PDFs. Scoped by uploader: someone else
// using the same key gets their own document, never yours.
import { createSqlExecutor } from "@saas/db/d1";
import type { Uuid } from "@saas/db/ids";
import type { Ctx } from "./context.js";

export const UPLOAD_KEY_HEADER = "x-pagewell-upload-key";
const KEY = /^[A-Za-z0-9:_-]{8,128}$/;

/** The request's upload key: null when none was sent, "invalid" when it is malformed. */
export function uploadKeyOf(request: Request): string | null | "invalid" {
  const v = request.headers.get(UPLOAD_KEY_HEADER);
  if (v === null) return null;
  return KEY.test(v) ? v : "invalid";
}

const sql = (ctx: Ctx) => createSqlExecutor(ctx.env.PLATFORM_DB as never);

/** The live document this uploader already made with this key, if any. */
export async function madeWith(ctx: Ctx, key: string): Promise<Uuid | null> {
  const { rows } = await sql(ctx).execute<{ doc_id: string }>(`SELECT doc_id FROM files_upload_keys WHERE org_id = $1 AND created_by = $2 AND upload_key = $3`, [ctx.orgId, ctx.actor.subjectId, key]);
  return (rows[0]?.doc_id as Uuid | undefined) ?? null;
}

/** Remember that the key made `docId`. False when another upload with the key got there first. */
export async function remember(ctx: Ctx, key: string, docId: Uuid): Promise<boolean> {
  const r = await sql(ctx).execute(`INSERT INTO files_upload_keys (org_id, created_by, upload_key, doc_id, created_at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING RETURNING doc_id`, [ctx.orgId, ctx.actor.subjectId, key, docId, ctx.now.toISOString()]);
  return r.rows.length > 0; // RETURNING: a row only when this insert won
}

/** Forget a key whose document was deleted, so the next upload with it makes a new one. */
export async function forget(ctx: Ctx, key: string): Promise<void> {
  await sql(ctx).execute(`DELETE FROM files_upload_keys WHERE org_id = $1 AND created_by = $2 AND upload_key = $3`, [ctx.orgId, ctx.actor.subjectId, key]);
}
