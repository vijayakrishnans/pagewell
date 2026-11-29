import type { SqlExecutor } from "../d1/executor.js";

// Remote MCP (PW7): single-use confirmations for destructive tools. The token itself is never
// stored, only its hash; taking one is a single UPDATE, so two racing calls cannot both use it.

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

export interface McpRepository {
  createConfirmation(input: ConfirmationInput): Promise<void>;
  /** Spend a confirmation: true only if it exists for exactly this principal, tool and arguments, unspent and unexpired. */
  takeConfirmation(input: Omit<ConfirmationInput, "expiresAt">): Promise<boolean>;
  /** Drop confirmations that expired before `before`. */
  sweepConfirmations(before: Date): Promise<number>;
}

export function createMcpRepository(executor: SqlExecutor): McpRepository {
  return {
    async createConfirmation(i) {
      await executor.execute(
        `INSERT INTO mcp_confirmations (id, org_id, subject_type, subject_id, tool, args_hash, created_at, expires_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [i.tokenHash, i.orgId, i.subjectType, i.subjectId, i.tool, i.argsHash, i.now.toISOString(), i.expiresAt.toISOString()],
      );
    },
    async takeConfirmation(i) {
      const { rows } = await executor.execute(
        `UPDATE mcp_confirmations SET used_at = $1
          WHERE id = $2 AND org_id = $3 AND subject_type = $4 AND subject_id = $5 AND tool = $6 AND args_hash = $7
            AND used_at IS NULL AND expires_at > $1
          RETURNING id`,
        [i.now.toISOString(), i.tokenHash, i.orgId, i.subjectType, i.subjectId, i.tool, i.argsHash],
      );
      return rows.length === 1;
    },
    async sweepConfirmations(before) {
      const { rows } = await executor.execute(`DELETE FROM mcp_confirmations WHERE expires_at < $1 RETURNING id`, [before.toISOString()]);
      return rows.length;
    },
  };
}
