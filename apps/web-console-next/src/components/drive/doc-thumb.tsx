"use client";

import * as React from "react";
import { FileText } from "lucide-react";

/** The one SDK call a thumbnail needs (client.files.thumbnail). */
export interface ThumbnailSource {
  thumbnail(orgId: string, docId: string, version: number): Promise<Response>;
}

/** The thumbnail as an image blob, or null when there is none (404, not an image, or an error). */
export async function thumbnailBlob(files: ThumbnailSource, orgId: string, docId: string, version: number): Promise<Blob | null> {
  try {
    const res = await files.thumbnail(orgId, docId, version);
    if (!res.ok) return null;
    const blob = await res.blob();
    return blob.type.startsWith("image/") ? blob : null;
  } catch {
    return null;
  }
}

/**
 * A document's page-1 thumbnail in the drive list (PW-79). The editor stores one per version; an
 * <img> cannot send the bearer token, so the image is fetched with it into a blob: URL, only when
 * the row scrolls into view, and released when the row goes. A document with no thumbnail yet
 * (never opened in the editor) keeps the file icon.
 */
export function DocThumb({ files, orgId, docId, version }: { files: ThumbnailSource; orgId: string; docId: string; version: number }) {
  const ref = React.useRef<HTMLSpanElement>(null);
  const [src, setSrc] = React.useState<string | null>(null);

  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let url: string | null = null;
    let cancelled = false;
    const load = async () => {
      const blob = await thumbnailBlob(files, orgId, docId, version);
      if (cancelled || !blob) return; // no thumbnail: keep the icon
      url = URL.createObjectURL(blob);
      setSrc(url);
    };
    if (typeof IntersectionObserver === "undefined") {
      void load();
      return () => {
        cancelled = true;
        if (url) URL.revokeObjectURL(url);
      };
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          io.disconnect();
          void load();
        }
      },
      { rootMargin: "200px" },
    );
    io.observe(el);
    return () => {
      cancelled = true;
      io.disconnect();
      if (url) URL.revokeObjectURL(url);
      setSrc(null);
    };
  }, [files, orgId, docId, version]);

  return (
    <span ref={ref} className="flex h-10 w-8 shrink-0 items-center justify-center" data-testid="doc-thumb">
      {src ? (
        // A blob: URL fetched with the bearer token: nothing for next/image to optimise.
        <img src={src} alt="" className="h-10 w-8 rounded-sm border object-cover object-top" />
      ) : (
        <FileText className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
      )}
    </span>
  );
}
