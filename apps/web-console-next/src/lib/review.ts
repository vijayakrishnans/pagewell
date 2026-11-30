// Review requests from the console (PW-80): the form → the API's CreateReviewRequest, checked the
// way review-worker checks it, so the person sees what is wrong before anything is sent.
import type { CreateReviewRequest } from "@saas/contracts/review";

const EMAIL = /^[^\s@]{1,200}@[^\s@]{1,200}\.[^\s@]{1,63}$/;
export const MAX_REVIEWERS = 20;

/** Email addresses typed one per line, or separated by commas or spaces; lower-cased, no repeats. */
export function parseReviewers(text: string): string[] {
  return [...new Set(text.split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean))];
}

export function reviewRequestFromForm(
  form: { reviewers: string; message: string; dueDate: string },
  now: Date = new Date(),
): { ok: true; request: CreateReviewRequest } | { ok: false; error: string } {
  const reviewers = parseReviewers(form.reviewers);
  if (reviewers.length === 0) return { ok: false, error: "Add at least one reviewer's email address." };
  if (reviewers.length > MAX_REVIEWERS) return { ok: false, error: `At most ${MAX_REVIEWERS} reviewers at a time.` };
  const bad = reviewers.find((e) => !EMAIL.test(e) || e.length > 320);
  if (bad) return { ok: false, error: `"${bad}" is not an email address.` };
  const message = form.message.trim().slice(0, 1000) || null;
  let dueAt: string | null = null;
  if (form.dueDate) {
    // The end of the chosen day, in the person's own time zone.
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(form.dueDate);
    const due = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59, 0) : null;
    if (!due || Number.isNaN(due.getTime()) || due <= now || due.getTime() > now.getTime() + 365 * 86_400_000) {
      return { ok: false, error: "The due date must be within the next year." };
    }
    dueAt = due.toISOString();
  }
  return { ok: true, request: { reviewers, message, dueAt } };
}
