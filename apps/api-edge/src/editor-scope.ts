/**
 * Editor tokens (PW11, risk PW-N). The console's Open hands the editor tab a `pwe_` token instead
 * of its session token. The token acts as its user, but only on the routes the editor uses for the
 * one document it names; every other route answers 404, as if it did not exist (tenancy is the
 * boundary: 404, never 403). Downstream workers still apply the user's own permissions.
 */
import type { EditorScope } from "./resolve-actor";

export const EDITOR_TOKEN_PREFIX = "pwe_";

const ID = "[A-Za-z0-9_-]{1,64}";

/** The editor's routes under /v1/organizations/{org}: [methods, path below the org]. Nothing that
 *  trashes, renames or reshares the document, and nothing about the org itself. */
function routes(documentId: string): Array<[ReadonlySet<string>, RegExp]> {
  const doc = `/documents/${documentId.replace(/[^A-Za-z0-9_]/g, "")}`;
  const v = "/versions/[1-9][0-9]{0,8}";
  const get = new Set(["GET", "HEAD"]);
  return [
    // Open: the document and its current bytes.
    [get, new RegExp(`^${doc}(?:/content)?$`)],
    // Save a new version; store a version's thumbnail and text (Ask's index), and read the text back.
    [new Set(["POST"]), new RegExp(`^${doc}/versions$`)],
    [new Set(["PUT"]), new RegExp(`^${doc}${v}/thumbnail$`)],
    [new Set(["GET", "HEAD", "PUT"]), new RegExp(`^${doc}${v}/text$`)],
    // Comments: the document's threads, a thread's replies and status; the live room's ticket.
    [new Set(["GET", "POST"]), new RegExp(`^${doc}/threads$`)],
    [new Set(["POST"]), new RegExp(`^/threads/${ID}/comments$`)],
    [new Set(["PATCH"]), new RegExp(`^/threads/${ID}$`)],
    [new Set(["POST"]), new RegExp(`^${doc}/room/ticket$`)],
    // Save a copy as a new document.
    [new Set(["POST"]), /^\/documents$/],
    // Ask and the assistant's steps.
    [new Set(["POST"]), /^\/(?:ask|agent)$/],
    // The assistant's signature request.
    [new Set(["POST"]), /^\/envelopes$/],
    [new Set(["POST"]), new RegExp(`^/envelopes/${ID}/send$`)],
    // Print: start a job, poll it, fetch its result.
    [new Set(["POST"]), /^\/jobs$/],
    [get, new RegExp(`^/jobs/${ID}$`)],
    [get, new RegExp(`^/jobs/${ID}/files/[A-Za-z0-9._-]{1,128}$`)],
  ];
}

/** Whether an editor token with this scope may make this request. */
export function editorScopeAllows(scope: EditorScope, method: string, pathname: string): boolean {
  const prefix = `/v1/organizations/${scope.orgId}`;
  if (!pathname.startsWith(`${prefix}/`)) return false;
  const rest = pathname.slice(prefix.length);
  // No dot segments or encoded slashes: the path is matched as written.
  if (/(^|\/)\.\.?(\/|$)|%2f|%5c/i.test(rest)) return false;
  return routes(scope.documentId).some(([methods, re]) => methods.has(method) && re.test(rest));
}
