import { AI_LIMITS, type AskResponse } from "@saas/contracts/ai";
import { createAiRepository } from "@saas/db/ai";
import { createSqlExecutor, type SqlExecutor } from "@saas/db/d1";
import { createEventsRepository } from "@saas/db/events";
import { createMeteringRepository } from "@saas/db/metering";
import { AGENT_ENTITLEMENTS, AGENT_FREE_TIER, type AgentStepResponse } from "@saas/contracts/agent";
import { agentStep, AgentError, parseMessages } from "./agent.js";
import { ask, AskError } from "./ask.js";
import { driveFor, DriveError, type Person } from "./drive.js";
import type { Env } from "./env.js";
import { fromPublic, generateRequestId } from "./ids.js";
import { ModelError, modelsFor } from "./model.js";
import { asksToday, dailyLimit } from "./quota.js";
import { isSpacesRoute, spacesRoute } from "./spaces.js";
import { textRequester } from "./jobs.js";
import { AI_OFF_MESSAGE, aiDisabled } from "./org-ai.js";

// Chat with documents (PW8), behind api-edge (which authenticates and sets the actor headers),
// under /v1/organizations/{org}:
//   POST /ask        {question, documentIds?}  → an answer with page citations
//   POST /agent      {documentId, messages, context?} → the assistant's next turn (PW9)
//   GET  /ai/usage                             → asks today and the daily limit
// What a person may ask about is what the drive lets them read. Questions and answers are not
// stored or logged; metering and the audit log record that an ask happened, not what it said.

const ROUTE = /^\/v1\/organizations\/([^/]+)\/(ask|agent|ai\/usage)$/;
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
  if (isSpacesRoute(url.pathname)) {
    if (!env.PLATFORM_DB) return fail("internal_error", "Service unavailable", 503, requestId);
    return spacesRoute(request, env, createSqlExecutor(env.PLATFORM_DB as never), url.pathname, requestId, now);
  }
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
    if (text.length > (m[2] === "agent" ? 128 * 1024 : 32_768)) return fail("bad_request", "The request is too large", 413, requestId);
    body = JSON.parse(text);
  } catch {
    return fail("validation_failed", "Validation failed", 422, requestId, { fields: { body: ["a JSON object"] } });
  }
  // The organization's AI switch (PW-93): refused before any document is read or model called.
  if (await aiDisabled(executor, orgId)) return fail("ai_disabled", AI_OFF_MESSAGE, 403, requestId);
  if (m[2] === "agent") return agentRoute(env, executor, orgId, orgPublic, person, requestId, now, body);
  const parsed = parseAsk(body);
  if (!("question" in parsed) || typeof parsed.question !== "string") return fail("validation_failed", "Validation failed", 422, requestId, { fields: parsed });
  const input = parsed as { question: string; documentIds: string[] | null };

  const [limit, used] = await Promise.all([dailyLimit(env, orgPublic, requestId), asksToday(executor, orgPublic, now)]);
  if (limit !== null && used >= limit) return fail("quota_exceeded", `This organization has used its ${limit} questions for today`, 402, requestId, { limit, used });

  const models = modelsFor(env);
  const requestText = textRequester(env, orgPublic, person, requestId);
  const deps = { orgId, drive: driveFor(env, orgPublic, person, requestId), models, repo: createAiRepository(executor), now, ...(requestText ? { requestText } : {}) };
  const finish = async (out: Awaited<ReturnType<typeof ask>>): Promise<AskResponse> => {
    await record(executor, orgId, orgPublic, person, requestId, now, { documents: out.documents, sources: out.sources, citations: out.citations.length, tokens: out.tokens, model: models.chatModel });
    return { answer: out.answer, citations: out.citations, withoutText: out.withoutText, usage: { asksToday: used + 1, asksDailyLimit: limit } };
  };

  // Streaming (PW-94): asked with Accept: text/event-stream, the answer comes as server-sent events.
  if ((request.headers.get("accept") ?? "").includes("text/event-stream")) return streamAsk(requestId, (onDelta) => ask(deps, input, onDelta), finish);

  try {
    return ok(await finish(await ask(deps, input)), requestId);
  } catch (e) {
    return askFailure(e, requestId);
  }
}

/** The JSON error for a failed ask (the same with or without streaming, before the first piece). */
function askFailure(e: unknown, requestId: string): Response {
  if (e instanceof AskError) return fail(e.code, e.message, e.code === "not_found" ? 404 : 422, requestId);
  if (e instanceof ModelError) return fail("ai_unavailable", "The assistant is not available right now; try again shortly", 503, requestId);
  if (e instanceof DriveError) return fail("internal_error", "Service unavailable", 503, requestId);
  console.error(JSON.stringify({ level: "error", msg: "ask failed", requestId }));
  return fail("internal_error", "Something went wrong", 500, requestId);
}

/**
 * An answer as server-sent events (PW-94): `delta` events carry the model's text as it is written
 * (with its raw [n] markers), then one `done` event carries the whole AskResponse, exactly as the
 * JSON route returns it; or one `error` event if the model stops midway (nothing is metered then).
 * Anything refused before the first piece (a missing document, the quota) is the usual JSON error,
 * and an answer with nothing to stream (no text to search) is the usual JSON answer.
 */
async function streamAsk<T>(
  requestId: string,
  run: (onDelta: (text: string) => Promise<void>) => Promise<T>,
  finish: (out: T) => Promise<AskResponse>,
): Promise<Response> {
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const writer = writable.getWriter();
  const encoder = new TextEncoder();
  const send = (event: string, data: unknown) => writer.write(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
  let started!: () => void;
  const firstPiece = new Promise<"streaming">((resolve) => (started = () => resolve("streaming")));
  const running = run(async (text) => {
    started();
    await send("delta", { text });
  });
  const first = await Promise.race([running.then((out) => ({ out }), (error: unknown) => ({ error })), firstPiece]);
  if (first !== "streaming") {
    void writer.close().catch(() => undefined);
    if ("error" in first) return askFailure(first.error, requestId);
    try {
      return ok(await finish(first.out), requestId);
    } catch (e) {
      return askFailure(e, requestId);
    }
  }
  void (async () => {
    try {
      await send("done", await finish(await running));
    } catch (e) {
      const unavailable = e instanceof ModelError;
      if (!unavailable) console.error(JSON.stringify({ level: "error", msg: "streamed ask failed", requestId }));
      await send("error", { code: unavailable ? "ai_unavailable" : "internal_error", message: unavailable ? "The assistant stopped answering; try again shortly" : "Something went wrong" }).catch(() => undefined);
    } finally {
      await writer.close().catch(() => undefined);
    }
  })();
  return new Response(readable, { status: 200, headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store", "x-request-id": requestId } });
}

async function agentRoute(env: Env, executor: SqlExecutor, orgId: string, orgPublic: string, person: Person, requestId: string, now: Date, body: unknown): Promise<Response> {
  const b = body as { documentId?: unknown; messages?: unknown; context?: { pageCount?: unknown; hasForm?: unknown } } | null;
  let messages;
  try {
    messages = parseMessages(b?.messages);
  } catch (e) {
    if (e instanceof AgentError) return fail(e.code, e.message, 422, requestId, { fields: e.fields });
    throw e;
  }
  if (typeof b?.documentId !== "string") return fail("validation_failed", "Validation failed", 422, requestId, { fields: { documentId: ["a document id"] } });
  const context = {
    pageCount: Number.isInteger(b.context?.pageCount) ? (b.context!.pageCount as number) : null,
    hasForm: b.context?.hasForm === true,
  };
  const [limit, used] = await Promise.all([
    dailyLimit(env, orgPublic, requestId, AGENT_ENTITLEMENTS.STEPS_DAILY, AGENT_FREE_TIER.stepsDaily),
    asksToday(executor, orgPublic, now, "ai_agent_steps"),
  ]);
  if (limit !== null && used >= limit) return fail("quota_exceeded", `This organization has used its ${limit} assistant steps for today`, 402, requestId, { limit, used });
  const models = modelsFor(env);
  try {
    const out = await agentStep({ drive: driveFor(env, orgPublic, person, requestId), models }, { documentId: b.documentId, messages, context });
    const metering = createMeteringRepository(executor);
    try {
      await metering.recordUsage({ id: crypto.randomUUID(), orgId: orgPublic, metric: "ai_agent_steps", quantity: 1, idempotencyKey: `ai-agent:${requestId}`, recordedAt: now, metadata: { model: models.chatModel } });
      if (out.tokens > 0) await metering.recordUsage({ id: crypto.randomUUID(), orgId: orgPublic, metric: "ai_tokens", quantity: out.tokens, idempotencyKey: `ai-agent-tokens:${requestId}`, recordedAt: now, metadata: { model: models.chatModel } });
      await createEventsRepository(executor).appendEventWithAudit({
        event: { id: crypto.randomUUID(), type: "ai.agent_step", version: 1, source: "ai-worker", occurredAt: now, actorType: person.subjectType, actorId: person.subjectId, orgId, subjectKind: "document", subjectId: fromPublic("doc", b.documentId)!, requestId, payload: { tools: out.message.tool_calls.map((c) => c.name), dropped: out.dropped, model: models.chatModel } },
        audit: { id: crypto.randomUUID(), category: "ai", description: out.message.tool_calls.length ? `The assistant proposed ${out.message.tool_calls.map((c) => c.name).join(", ")}` : "The assistant answered" },
      });
    } catch {
      console.warn(JSON.stringify({ level: "warn", msg: "agent metering or audit failed", requestId }));
    }
    const res: AgentStepResponse = { message: out.message, usage: { stepsToday: used + 1, stepsDailyLimit: limit } };
    return ok(res, requestId);
  } catch (e) {
    if (e instanceof AgentError) return fail(e.code, e.message, e.code === "not_found" ? 404 : 422, requestId, { fields: e.fields });
    if (e instanceof ModelError) return fail("ai_unavailable", "The assistant is not available right now; try again shortly", 503, requestId);
    if (e instanceof DriveError) return fail("internal_error", "Service unavailable", 503, requestId);
    console.error(JSON.stringify({ level: "error", msg: "agent step failed", requestId }));
    return fail("internal_error", "Something went wrong", 500, requestId);
  }
}

/** The daily sweep: index rows for versions no longer current, or documents deleted, go. */
export async function housekeeping(env: Env): Promise<{ removed: number }> {
  if (!env.PLATFORM_DB) return { removed: 0 };
  return { removed: await createAiRepository(createSqlExecutor(env.PLATFORM_DB as never)).sweepStale(modelsFor(env).indexKey) };
}
