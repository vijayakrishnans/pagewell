import type { GuestAskResponse, GuestSpace, PublicSpace, PublicSpaceLink, PublicSpaceView, PublicSpaceViewTime, SpaceInput } from "@saas/contracts/spaces";

import type { RequestOptions, Transport } from "./transport.js";

/**
 * Pagewell's Spaces-lite (PW10): a shared collection of documents with an assistant prompt and a
 * summary, shared by link. The owner's calls are signed in; a visitor's calls (`guest*`) take
 * the link token and a visitor id instead. Maps to `apps/ai-worker` through api-edge.
 */
export class SpacesClient {
  constructor(private readonly transport: Transport) {}

  private base(orgId: string, spaceId?: string): string {
    return `/v1/organizations/${encodeURIComponent(orgId)}/spaces${spaceId ? `/${encodeURIComponent(spaceId)}` : ""}`;
  }
  /** The caller's spaces; with `all`, every space in the org (owners and admins only, else 404). */
  list(orgId: string, opts: RequestOptions & { all?: boolean } = {}): Promise<{ spaces: PublicSpace[] }> {
    const { all, ...rest } = opts;
    return this.transport.request<{ spaces: PublicSpace[] }>({ method: "GET", path: this.base(orgId), ...(all ? { query: { all: "1" } } : {}) }, rest);
  }
  create(orgId: string, body: SpaceInput, opts: RequestOptions = {}): Promise<{ space: PublicSpace }> {
    return this.transport.request<{ space: PublicSpace }>({ method: "POST", path: this.base(orgId), body }, opts);
  }
  get(orgId: string, spaceId: string, opts: RequestOptions = {}): Promise<{ space: PublicSpace }> {
    return this.transport.request<{ space: PublicSpace }>({ method: "GET", path: this.base(orgId, spaceId) }, opts);
  }
  update(orgId: string, spaceId: string, body: Partial<SpaceInput>, opts: RequestOptions = {}): Promise<{ space: PublicSpace }> {
    return this.transport.request<{ space: PublicSpace }>({ method: "PATCH", path: this.base(orgId, spaceId), body }, opts);
  }
  remove(orgId: string, spaceId: string, opts: RequestOptions = {}): Promise<void> {
    return this.transport.request<void>({ method: "DELETE", path: this.base(orgId, spaceId) }, opts);
  }
  /** Write the summary with the assistant. */
  summarize(orgId: string, spaceId: string, opts: RequestOptions = {}): Promise<{ space: PublicSpace }> {
    return this.transport.request<{ space: PublicSpace }>({ method: "POST", path: `${this.base(orgId, spaceId)}/summary` }, opts);
  }
  links(orgId: string, spaceId: string, opts: RequestOptions = {}): Promise<{ links: PublicSpaceLink[] }> {
    return this.transport.request<{ links: PublicSpaceLink[] }>({ method: "GET", path: `${this.base(orgId, spaceId)}/links` }, opts);
  }
  /** A new link; the token comes back once (the page is <editor>/space/<token>). */
  createLink(orgId: string, spaceId: string, expiresInDays: number | null = null, opts: RequestOptions = {}): Promise<{ link: PublicSpaceLink; token: string }> {
    return this.transport.request<{ link: PublicSpaceLink; token: string }>({ method: "POST", path: `${this.base(orgId, spaceId)}/links`, body: expiresInDays ? { expiresInDays } : {} }, opts);
  }
  revokeLink(orgId: string, spaceId: string, linkId: string, opts: RequestOptions = {}): Promise<void> {
    return this.transport.request<void>({ method: "DELETE", path: `${this.base(orgId, spaceId)}/links/${encodeURIComponent(linkId)}` }, opts);
  }
  /** What visitors opened, viewed and asked about (never their questions). */
  views(orgId: string, spaceId: string, opts: RequestOptions = {}): Promise<{ views: PublicSpaceView[]; time?: PublicSpaceViewTime[] }> {
    return this.transport.request<{ views: PublicSpaceView[] }>({ method: "GET", path: `${this.base(orgId, spaceId)}/views` }, opts);
  }

  // ---- a visitor's side (no account) ----

  private visitor(visitorId: string, name?: string | null): Record<string, string> {
    return { "x-pagewell-visitor": visitorId, ...(name ? { "x-pagewell-visitor-name": name } : {}) };
  }
  guestSpace(token: string, visitorId: string, name: string | null = null, opts: RequestOptions = {}): Promise<GuestSpace> {
    return this.transport.request<GuestSpace>({ method: "GET", path: `/v1/spaces/${encodeURIComponent(token)}` }, { ...opts, headers: { ...opts.headers, ...this.visitor(visitorId, name) } });
  }
  guestAsk(token: string, question: string, visitorId: string, name: string | null = null, opts: RequestOptions = {}): Promise<GuestAskResponse> {
    return this.transport.request<GuestAskResponse>({ method: "POST", path: `/v1/spaces/${encodeURIComponent(token)}/ask`, body: { question } }, { ...opts, headers: { ...opts.headers, ...this.visitor(visitorId, name) } });
  }
}
