import { AI_LIMITS, type AskResponse } from "@saas/contracts/ai";
import { createAiRepository } from "@saas/db/ai";
import { createSqlExecutor, type SqlExecutor } from "@saas/db/d1";
import { createEventsRepository } from "@saas/db/events";
import { createMeteringRepository } from "@saas/db/metering";
import { ask, AskError } from "./ask.js";
import { driveFor, DriveError, type Person } from "./drive.js";
import type { Env } from "./env.js";
import { fromPublic, generateRequestId } from "./ids.js";
import { ModelError, modelsFor } from "./model.js";
import { asksToday, dailyLimit } from "./quota.js";

// Chat with documents (PW8), behind api-edge (which authenticates and sets the actor headers),
// under /v1/organizations/{org}:
//   POST /ask        {question, documentIds?}  → an answer with page citations
//   GET  /ai/usage                             → asks today and the daily limit
// What a person may ask about is what the drive lets them read. Questions and answers are not
// stored or logged; metering and the audit log record that an ask happened, not what it said.

const ROUTE = /^\/v1\/organizations\/([^/]+)\/(ask|ai\/usage)$/;
const REQUEST_ID = /^[\w-]{1,128}$/;
const EMAIL = /^[^\s@]{1,200}@[^\s@]{1,200}$/;
const JSON_HEADERS = { "content-type": "application/json", "cache-control": "no-store" };

const ok = (data: unknown, requestId: string) => Response.json({ data, meta: { requestId } }, { headers: JSON_HEADERS });
const fail = (code: string, message: string, status: number, requestId: string, details: Record<string, unknown> = {}) =>
  Response.json({ error: { code, message, details, requestId } }, { status, headers: JSON_HEADERS });

function personOf(request: Request): Person | null {
  const subjectId = request.headers.get("x-actor-subject-id");
  const subjectType = request.headers.get("x-actor-subject-type");
  if (!subjectId || !subjectType) return null;
  const email = request.headers.get("x-actor-email")?.trim().toLowerCase() ?? "";
  return { subjectId, subjectType, email: subjectType === "user" && EMAIL.test(email) ? email : null };
}

function parseAsk(body: unknown): { question: string; documentIds: string[] | null } | Record<string, string[]> {
  const b = body as { question?: unknown; documentIds?: unknown } | null;
  const errors: Record<string, string[]> = {};
  const question = typeof b?.question === "string" ? b.question.trim() : "";
  if (!question || question.length > AI_LIMITS.questionChars || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(question)) errors.question = [`1 to ${AI_LIMITS.questionChars} characters`];
  let documentIds: string[] | null = null;
  if (b?.documentIds !== undefined && b.documentIds !== null) {
    const ids = b.documentIds;
    if (!Array.isArray(ids) || ids.length < 1 || ids.length > AI_LIMITS.documents || !ids.every((d) => typeof d === "string") || new Set(ids).size !== ids.length) {
      errors.documentIds = [`1 to ${AI_LIMITS.documents} different document ids`];
    } else documentIds = ids as string[];
  }
  return Object.keys(errors).length ? errors : { question, documentIds };
}

async function record(executor: SqlExecutor, orgId: string, orgPublic: string, person: Person, requestId: string, now: Date, out: { documents: number; sources: number; citations: number; tokens: number; model: string }) {
  const metering = createMeteringRepository(executor);
  try {
    await metering.recordUsage({ id: crypto.randomUUID(), orgId: orgPublic, metric: "ai_asks", quantity: 1, idempotencyKey: `ai-ask:${requestId}`, recordedAt: now, metadata: { model: out.model } });
    if (out.tokens > 0) await metering.recordUsage({ id: crypto.randomUUID(), orgId: orgPublic, metric: "ai_tokens", quantity: out.tokens, idempotencyKey: `ai-tokens:${requestId}`, recordedAt: now, metadata: { model: out.model } });
  } catch {
    console.warn(JSON.stringify({ level: "warn", msg: "ai metering write failed", requestId }));
  }
  try {
    await createEventsRepository(executor).appendEventWithAudit({
      event: { id: crypto.randomUUID(), type: "ai.asked", version: 1, source: "ai-worker", occurredAt: now, actorType: person.subjectType, actorId: person.subjectId, orgId, subjectKind: "organization", subjectId: orgId, requestId, payload: { documents: out.documents, sources: out.sources, citations: out.citations, model: out.model } },
      audit: { id: crypto.randomUUID(), category: "ai", description: `Asked a question about ${out.documents} document${out.documents === 1 ? "" : "s"}` },
    });
  } catch {
    console.warn(JSON.stringify({ level: "warn", msg: "ai audit write failed", requestId }));
  }
}

export async function route(request: Request, env: Env, now: Date = new Date()): Promise<Response> {
  const url = new URL(request.url);
  const incoming = request.headers.get("x-request-id");
  const requestId = incoming && REQUEST_ID.test(incoming) ? incoming : generateRequestId();
  if (url.pathname === "/health" && request.method === "GET") return Response.json({ status: "ok", service: "ai-worker" });
  const m = url.pathname.match(ROUTE);
  if (!m) return fail("not_found", "Not found", 404, requestId);
  const person = personOf(request);
  const orgId = fromPublic("org", m[1]);
  if (!person || !orgId) return fail("not_found", "Not found", 404, requestId);
  if (!env.PLATFORM_DB) return fail("internal_error", "Service unavailable", 503, requestId);
  const orgPublic = m[1]!;
  const executor = createSqlExecutor(env.PLATFORM_DB as never);

  if (m[2] === "ai/usage") {
    if (request.method !== "GET") return fail("unsupported", "Method not allowed", 405, requestId);
    // Only someone who can use the drive here sees its usage.
    if (!(await driveFor(env, orgPublic, person, requestId).recent(1).catch(() => null))) return fail("not_found", "Not found", 404, requestId);
    const [limit, used] = await Promise.all([dailyLimit(env, orgPublic, requestId), asksToday(executor, orgPublic, now)]);
    return ok({ asksToday: used, asksDailyLimit: limit }, requestId);
  }

  if (request.method !== "POST") return fail("unsupported", "Method not allowed", 405, requestId);
  let body: unknown;
  try {
    const text = await request.text();
    if (text.length > 32_768) return fail("bad_request", "The request is too large", 413, requestId);
    body = JSON.parse(text);
  } catch {
    return fail("validation_failed", "Validation failed", 422, requestId, { fields: { body: ["a JSON object"] } });
  }
  const parsed = parseAsk(body);
  if (!("question" in parsed) || typeof parsed.question !== "string") return fail("validation_failed", "Validation failed", 422, requestId, { fields: parsed });
  const input = parsed as { question: string; documentIds: string[] | null };

  const [limit, used] = await Promise.all([dailyLimit(env, orgPublic, requestId), asksToday(executor, orgPublic, now)]);
  if (limit !== null && used >= limit) return fail("quota_exceeded", `This organization has used its ${limit} questions for today`, 402, requestId, { limit, used });

  const models = modelsFor(env);
  try {
    const out = await ask({ orgId, drive: driveFor(env, orgPublic, person, requestId), models, repo: createAiRepository(executor), now }, input);
    await record(executor, orgId, orgPublic, person, requestId, now, { documents: out.documents, sources: out.sources, citations: out.citations.length, tokens: out.tokens, model: models.chatModel });
    const res: AskResponse = { answer: out.answer, citations: out.citations, withoutText: out.withoutText, usage: { asksToday: used + 1, asksDailyLimit: limit } };
    return ok(res, requestId);
  } catch (e) {
    if (e instanceof AskError) return fail(e.code, e.message, e.code === "not_found" ? 404 : 422, requestId);
    if (e instanceof ModelError) return fail("ai_unavailable", "The assistant is not available right now; try again shortly", 503, requestId);
    if (e instanceof DriveError) return fail("internal_error", "Service unavailable", 503, requestId);
    console.error(JSON.stringify({ level: "error", msg: "ask failed", requestId }));
    return fail("internal_error", "Something went wrong", 500, requestId);
  }
}

/** The daily sweep: index rows for versions no longer current, or documents deleted, go. */
export async function housekeeping(env: Env): Promise<{ removed: number }> {
  if (!env.PLATFORM_DB) return { removed: 0 };
  return { removed: await createAiRepository(createSqlExecutor(env.PLATFORM_DB as never)).sweepStale(modelsFor(env).indexKey) };
}
