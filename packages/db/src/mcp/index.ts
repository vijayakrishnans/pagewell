import type { SqlExecutor } from "../d1/executor.js";

// Remote MCP (PW7): single-use confirmations for destructive tools. The token itself is never
// stored, only its hash; taking one is a single UPDATE, so two racing calls cannot both use it.
// Since PW-58 a person approves each one in the console first (the agent cannot approve itself):
// the approval id in the link is public, the token is not, and the token works only once approved.

export interface ConfirmationInput {
  tokenHash: string;
  orgId: string;
  subjectType: string;
  subjectId: string;
  tool: string;
  argsHash: string;
  now: Date;
  expiresAt: Date;
}

export interface NewConfirmation extends ConfirmationInput {
  /** The public id in the approval link: `mca_<32 hex>`. */
  approvalId: string;
  /** The call's arguments without the token, as JSON, for the person to read. */
  argsJson: string;
  via: "oauth" | "api_key";
}

export type ConfirmationState = "approved" | "pending" | "declined" | "invalid";

export interface Approval {
  approvalId: string;
  orgId: string;
  subjectType: string;
  subjectId: string;
  via: "oauth" | "api_key";
  tool: string;
  args: Record<string, unknown>;
  createdAt: Date;
  expiresAt: Date;
  status: "pending" | "approved" | "declined" | "used" | "expired";
}

export interface McpRepository {
  createConfirmation(input: NewConfirmation): Promise<void>;
  /**
   * Spend a confirmation: "approved" (spent now) only if it exists for exactly this principal,
   * tool and arguments, was approved by a person, and is unspent and unexpired; otherwise why not.
   */
  takeConfirmation(input: Omit<ConfirmationInput, "expiresAt">): Promise<ConfirmationState>;
  /** An approval in this org by its public id (any state), or null. */
  getApproval(orgId: string, approvalId: string, now: Date): Promise<Approval | null>;
  /** Approve or decline a pending, unexpired approval; false if it was not pending. */
  decideApproval(orgId: string, approvalId: string, approve: boolean, by: string, now: Date): Promise<boolean>;
  /** Drop confirmations that expired before `before`. */
  sweepConfirmations(before: Date): Promise<number>;
  /** Whether an API key's destructive tools confirm first (true unless an admin turned it off). */
  keyConfirms(orgId: string, subjectId: string): Promise<boolean>;
  /** Keys whose confirmations an admin turned off, in this org. */
  listTrustedKeys(orgId: string): Promise<Array<{ subjectId: string; updatedBy: string; updatedAt: Date }>>;
  setKeyConfirms(orgId: string, subjectId: string, confirms: boolean, by: string, now: Date): Promise<void>;
}

export function createMcpRepository(executor: SqlExecutor): McpRepository {
  return {
    async createConfirmation(i) {
      await executor.execute(
        `INSERT INTO mcp_confirmations (id, org_id, subject_type, subject_id, tool, args_hash, created_at, expires_at, approval_id, args_json, via)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [i.tokenHash, i.orgId, i.subjectType, i.subjectId, i.tool, i.argsHash, i.now.toISOString(), i.expiresAt.toISOString(), i.approvalId, i.argsJson, i.via],
      );
    },
    async takeConfirmation(i) {
      const { rows } = await executor.execute(
        `UPDATE mcp_confirmations SET used_at = $1
          WHERE id = $2 AND org_id = $3 AND subject_type = $4 AND subject_id = $5 AND tool = $6 AND args_hash = $7
            AND used_at IS NULL AND expires_at > $1 AND approved_at IS NOT NULL AND declined_at IS NULL
          RETURNING id`,
        [i.now.toISOString(), i.tokenHash, i.orgId, i.subjectType, i.subjectId, i.tool, i.argsHash],
      );
      if (rows.length === 1) return "approved";
      // Why not: only told for this very call (same principal, tool and arguments).
      const { rows: why } = await executor.execute<Record<string, unknown>>(
        `SELECT approved_at, declined_at FROM mcp_confirmations
          WHERE id = $2 AND org_id = $3 AND subject_type = $4 AND subject_id = $5 AND tool = $6 AND args_hash = $7
            AND used_at IS NULL AND expires_at > $1`,
        [i.now.toISOString(), i.tokenHash, i.orgId, i.subjectType, i.subjectId, i.tool, i.argsHash],
      );
      const r = why[0];
      if (!r) return "invalid";
      return r.declined_at ? "declined" : "pending";
    },
    async getApproval(orgId, approvalId, now) {
      const { rows } = await executor.execute<Record<string, unknown>>(
        `SELECT org_id, subject_type, subject_id, via, tool, args_json, created_at, expires_at, approved_at, declined_at, used_at
           FROM mcp_confirmations WHERE org_id = $1 AND approval_id = $2`,
        [orgId, approvalId],
      );
      const r = rows[0];
      if (!r) return null;
      let args: Record<string, unknown> = {};
      try {
        args = JSON.parse(String(r.args_json ?? "{}")) as Record<string, unknown>;
      } catch {
        args = {};
      }
      const expiresAt = new Date(String(r.expires_at));
      const status = r.used_at ? "used" : r.declined_at ? "declined" : expiresAt <= now ? "expired" : r.approved_at ? "approved" : "pending";
      return {
        approvalId,
        orgId: String(r.org_id),
        subjectType: String(r.subject_type),
        subjectId: String(r.subject_id),
        via: r.via === "api_key" ? "api_key" : "oauth",
        tool: String(r.tool),
        args,
        createdAt: new Date(String(r.created_at)),
        expiresAt,
        status,
      };
    },
    async decideApproval(orgId, approvalId, approve, by, now) {
      const { rows } = await executor.execute(
        `UPDATE mcp_confirmations SET ${approve ? "approved_at" : "declined_at"} = $3, decided_by = $4
          WHERE org_id = $1 AND approval_id = $2 AND approved_at IS NULL AND declined_at IS NULL AND used_at IS NULL AND expires_at > $3
          RETURNING id`,
        [orgId, approvalId, now.toISOString(), by],
      );
      return rows.length === 1;
    },
    async sweepConfirmations(before) {
      const { rows } = await executor.execute(`DELETE FROM mcp_confirmations WHERE expires_at < $1 RETURNING id`, [before.toISOString()]);
      return rows.length;
    },
    async keyConfirms(orgId, subjectId) {
      const { rows } = await executor.execute(`SELECT confirmations FROM mcp_key_settings WHERE org_id = $1 AND subject_id = $2`, [orgId, subjectId]);
      return rows.length === 0 || Number(rows[0]!.confirmations) !== 0;
    },
    async listTrustedKeys(orgId) {
      const { rows } = await executor.execute(`SELECT subject_id, updated_by, updated_at FROM mcp_key_settings WHERE org_id = $1 AND confirmations = 0 ORDER BY updated_at DESC`, [orgId]);
      return rows.map((r) => ({ subjectId: String(r.subject_id), updatedBy: String(r.updated_by), updatedAt: new Date(String(r.updated_at)) }));
    },
    async setKeyConfirms(orgId, subjectId, confirms, by, now) {
      await executor.execute(
        `INSERT INTO mcp_key_settings (org_id, subject_id, confirmations, updated_by, updated_at) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (org_id, subject_id) DO UPDATE SET confirmations = excluded.confirmations, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
        [orgId, subjectId, confirms ? 1 : 0, by, now.toISOString()],
      );
    },
  };
}

// ── OAuth 2.1 for MCP clients ────────────────────────────────────────────────

export interface OAuthClient {
  id: string;
  name: string;
  redirectUris: string[];
  createdAt: Date;
}

export interface CodeInput {
  codeHash: string;
  clientId: string;
  orgId: string;
  userId: string;
  userEmail: string | null;
  redirectUri: string;
  codeChallenge: string;
  scope: string;
  now: Date;
  expiresAt: Date;
}

export interface Grant {
  clientId: string;
  clientName: string;
  orgId: string;
  userId: string;
  userEmail: string | null;
  scope: string;
  familyId: string;
}

export interface TokenPairInput extends Omit<Grant, "clientName"> {
  accessHash: string;
  refreshHash: string;
  now: Date;
  accessExpiresAt: Date;
  refreshExpiresAt: Date;
}

export type RefreshOutcome = { kind: "ok"; grant: Grant } | { kind: "reused" } | { kind: "invalid" };

export interface McpOAuthRepository {
  createClient(c: OAuthClient): Promise<void>;
  /** A client known by its metadata document (PW-109): its id is the document's URL; createdAt is when it was last fetched. */
  saveUrlClient(c: OAuthClient): Promise<void>;
  getClient(id: string): Promise<OAuthClient | null>;
  createCode(c: CodeInput): Promise<void>;
  /** Spend a code: only once, before it expires, by the client and redirect it was issued for. */
  takeCode(codeHash: string, clientId: string, redirectUri: string, now: Date): Promise<(Omit<CodeInput, "codeHash" | "now" | "expiresAt">) | null>;
  /** Remember the grant a code made, so reusing the code can end it (PW-60). */
  bindCode(codeHash: string, familyId: string): Promise<void>;
  /** A code that was already used: end the grant it made, if any. */
  revokeCodeGrant(codeHash: string, now: Date): Promise<void>;
  createTokenPair(t: TokenPairInput): Promise<void>;
  /** A live access token's grant, with its client's name. */
  findAccess(accessHash: string, now: Date): Promise<Grant | null>;
  /** Exchange a refresh token. A token that was already exchanged revokes its whole family. */
  takeRefresh(refreshHash: string, clientId: string, now: Date): Promise<RefreshOutcome>;
  /** Revoke the family a token belongs to (by the client it was issued to). */
  revokeByToken(tokenHash: string, clientId: string | null, now: Date): Promise<void>;
  revokeFamily(familyId: string, now: Date): Promise<void>;
  /** A person's live grants in an org: one per family that still has a live refresh token. */
  /** Live connections (grants) in an org: one person's, or everyone's when `userId` is null (PW-103). */
  listGrants(orgId: string, userId: string | null, now: Date): Promise<Array<Grant & { createdAt: Date; lastRefreshAt: Date }>>;
}

const mapGrant = (r: Record<string, unknown>): Grant => ({
  clientId: String(r.client_id),
  clientName: String(r.client_name ?? ""),
  orgId: String(r.org_id),
  userId: String(r.user_id),
  userEmail: r.user_email === null || r.user_email === undefined ? null : String(r.user_email),
  scope: String(r.scope),
  familyId: String(r.family_id),
});

export function createMcpOAuthRepository(executor: SqlExecutor): McpOAuthRepository {
  const rows = async (text: string, params: unknown[]) => (await executor.execute(text, params)).rows as Array<Record<string, unknown>>;
  const repo: McpOAuthRepository = {
    async createClient(c) {
      await rows(`INSERT INTO mcp_oauth_clients (id, name, redirect_uris, created_at) VALUES ($1, $2, $3, $4)`, [c.id, c.name, JSON.stringify(c.redirectUris), c.createdAt.toISOString()]);
    },
    async saveUrlClient(c) {
      await rows(
        `INSERT INTO mcp_oauth_clients (id, name, redirect_uris, created_at) VALUES ($1, $2, $3, $4)
         ON CONFLICT (id) DO UPDATE SET name = excluded.name, redirect_uris = excluded.redirect_uris, created_at = excluded.created_at`,
        [c.id, c.name, JSON.stringify(c.redirectUris), c.createdAt.toISOString()],
      );
    },
    async getClient(id) {
      const r = (await rows(`SELECT * FROM mcp_oauth_clients WHERE id = $1`, [id]))[0];
      return r ? { id: String(r.id), name: String(r.name), redirectUris: JSON.parse(String(r.redirect_uris)) as string[], createdAt: new Date(String(r.created_at)) } : null;
    },
    async createCode(c) {
      await rows(
        `INSERT INTO mcp_oauth_codes (id, client_id, org_id, user_id, user_email, redirect_uri, code_challenge, scope, created_at, expires_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [c.codeHash, c.clientId, c.orgId, c.userId, c.userEmail, c.redirectUri, c.codeChallenge, c.scope, c.now.toISOString(), c.expiresAt.toISOString()],
      );
    },
    async bindCode(codeHash, familyId) {
      await rows(`UPDATE mcp_oauth_codes SET family_id = $2 WHERE id = $1`, [codeHash, familyId]);
    },
    async revokeCodeGrant(codeHash, now) {
      const r = (await rows(`SELECT family_id FROM mcp_oauth_codes WHERE id = $1 AND used_at IS NOT NULL AND family_id IS NOT NULL`, [codeHash]))[0];
      if (r?.family_id) await repo.revokeFamily(String(r.family_id), now);
    },
    async takeCode(codeHash, clientId, redirectUri, now) {
      const r = (
        await rows(
          `UPDATE mcp_oauth_codes SET used_at = $1 WHERE id = $2 AND client_id = $3 AND redirect_uri = $4 AND used_at IS NULL AND expires_at > $1 RETURNING *`,
          [now.toISOString(), codeHash, clientId, redirectUri],
        )
      )[0];
      if (!r) return null;
      return {
        clientId: String(r.client_id),
        orgId: String(r.org_id),
        userId: String(r.user_id),
        userEmail: r.user_email === null ? null : String(r.user_email),
        redirectUri: String(r.redirect_uri),
        codeChallenge: String(r.code_challenge),
        scope: String(r.scope),
      };
    },
    async createTokenPair(t) {
      const insert = `INSERT INTO mcp_oauth_tokens (id, kind, family_id, client_id, org_id, user_id, user_email, scope, created_at, expires_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`;
      const common = [t.familyId, t.clientId, t.orgId, t.userId, t.userEmail, t.scope, t.now.toISOString()];
      await rows(insert, [t.accessHash, "access", ...common, t.accessExpiresAt.toISOString()]);
      await rows(insert, [t.refreshHash, "refresh", ...common, t.refreshExpiresAt.toISOString()]);
    },
    async findAccess(accessHash, now) {
      const r = (
        await rows(
          `SELECT t.*, c.name AS client_name FROM mcp_oauth_tokens t JOIN mcp_oauth_clients c ON c.id = t.client_id
            WHERE t.id = $1 AND t.kind = 'access' AND t.revoked_at IS NULL AND t.expires_at > $2`,
          [accessHash, now.toISOString()],
        )
      )[0];
      return r ? mapGrant(r) : null;
    },
    async takeRefresh(refreshHash, clientId, now) {
      const r = (
        await rows(
          `UPDATE mcp_oauth_tokens SET used_at = $1
            WHERE id = $2 AND kind = 'refresh' AND client_id = $3 AND used_at IS NULL AND revoked_at IS NULL AND expires_at > $1
            RETURNING *`,
          [now.toISOString(), refreshHash, clientId],
        )
      )[0];
      if (r) {
        const client = await repo.getClient(clientId);
        return { kind: "ok", grant: { ...mapGrant(r), clientName: client?.name ?? "" } };
      }
      // An already-exchanged refresh token coming back means it leaked: end the whole grant.
      const seen = (await rows(`SELECT family_id, used_at FROM mcp_oauth_tokens WHERE id = $1 AND kind = 'refresh' AND client_id = $2`, [refreshHash, clientId]))[0];
      if (seen && seen.used_at !== null) {
        await repo.revokeFamily(String(seen.family_id), now);
        return { kind: "reused" };
      }
      return { kind: "invalid" };
    },
    async revokeByToken(tokenHash, clientId, now) {
      const r = (await rows(`SELECT family_id, client_id FROM mcp_oauth_tokens WHERE id = $1`, [tokenHash]))[0];
      if (!r || (clientId !== null && String(r.client_id) !== clientId)) return;
      await repo.revokeFamily(String(r.family_id), now);
    },
    async revokeFamily(familyId, now) {
      await rows(`UPDATE mcp_oauth_tokens SET revoked_at = $1 WHERE family_id = $2 AND revoked_at IS NULL`, [now.toISOString(), familyId]);
    },
    async listGrants(orgId, userId, now) {
      const found = await rows(
        `SELECT t.family_id, t.client_id, t.org_id, t.user_id, t.user_email, t.scope, c.name AS client_name,
                MIN(f.created_at) AS first_at, MAX(t.created_at) AS last_at
           FROM mcp_oauth_tokens t
           JOIN mcp_oauth_clients c ON c.id = t.client_id
           JOIN mcp_oauth_tokens f ON f.family_id = t.family_id
          WHERE t.org_id = $1 AND ($2 IS NULL OR t.user_id = $2) AND t.kind = 'refresh' AND t.used_at IS NULL AND t.revoked_at IS NULL AND t.expires_at > $3
          GROUP BY t.family_id, t.client_id, t.org_id, t.user_id, t.user_email, t.scope, c.name
          ORDER BY last_at DESC`,
        [orgId, userId, now.toISOString()],
      );
      return found.map((r) => ({ ...mapGrant(r), createdAt: new Date(String(r.first_at)), lastRefreshAt: new Date(String(r.last_at)) }));
    },
  };
  return repo;
}
