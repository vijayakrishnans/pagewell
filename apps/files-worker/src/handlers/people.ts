// Who can be mentioned on a document (PW-95): the people with access to it, by name and email,
// for the editor's @ suggestions and for review-worker to decide whom a mention may email.
//
// A member of the org sees every member whose org role reads all documents, plus everyone a grant
// reaches the document with (members and guests). A guest sees only the people the document is
// shared with: a guest never learns the org's member list. Removed members, revoked roles,
// deleted users and removed guests are left out. At most PEOPLE_MAX.
import type { ResourceRef } from "@saas/db/files";
import { createSqlExecutor } from "@saas/db/d1";
import type { Ctx } from "../context.js";
import { ok, unavailable } from "../http.js";

export const PEOPLE_MAX = 200;

/** The org roles that read every document (policy-engine's ORG_ROLE_PERMISSIONS with files.read; a test keeps them equal). */
export const ROLES_READING_ALL = ["owner", "admin", "builder", "viewer"] as const;

export interface Person {
  name: string | null;
  email: string;
}

export async function people(ctx: Ctx, r: ResourceRef): Promise<Response> {
  if (!ctx.env.PLATFORM_DB) return unavailable(ctx.requestId);
  const sql = createSqlExecutor(ctx.env.PLATFORM_DB as never);
  const found = new Map<string, Person>();
  const add = (email: unknown, name: unknown) => {
    if (typeof email !== "string" || !email) return;
    const key = email.toLowerCase();
    if (!found.has(key)) found.set(key, { name: typeof name === "string" && name.trim() ? name.trim() : null, email: key });
  };
  try {
    if (ctx.access.principal === "member") {
      const roles = ROLES_READING_ALL.map((_, i) => `$${i + 2}`).join(", ");
      const members = await sql.execute<{ email: string; display_name: string | null }>(
        `SELECT DISTINCT u.email, u.display_name
           FROM membership_organization_members m
           JOIN membership_role_assignments ra
             ON ra.org_id = m.org_id AND ra.subject_id = m.subject_id AND ra.revoked_at IS NULL
            AND ra.scope_kind = 'organization' AND ra.role IN (${roles})
           JOIN identity_users u ON 'usr_' || replace(u.id, '-', '') = m.subject_id AND u.status = 'active'
          WHERE m.org_id = $1 AND m.status = 'active' AND m.subject_type = 'user'
          LIMIT ${PEOPLE_MAX}`,
        [ctx.orgId, ...ROLES_READING_ALL],
      );
      for (const m of members.rows) add(m.email, m.display_name);
    }
    const grants = await ctx.sharing.grantsReaching(ctx.orgId, r);
    if (!grants.ok) return unavailable(ctx.requestId);
    for (const g of grants.value) {
      if (found.size >= PEOPLE_MAX) break;
      if (g.principalKind === "guest") {
        const guest = await ctx.sharing.getGuest(ctx.orgId, g.principalId as never);
        if (guest.ok && !guest.value.removedAt) add(guest.value.email, guest.value.name);
      } else {
        const u = await sql.execute<{ email: string; display_name: string | null }>(
          `SELECT email, display_name FROM identity_users WHERE 'usr_' || replace(id, '-', '') = $1 AND status = 'active' LIMIT 1`,
          [g.principalId],
        );
        if (u.rows[0]) add(u.rows[0].email, u.rows[0].display_name);
      }
    }
  } catch {
    return unavailable(ctx.requestId);
  }
  const list = [...found.values()].sort((a, b) => (a.name ?? a.email).localeCompare(b.name ?? b.email));
  return ok({ people: list }, ctx.requestId);
}
