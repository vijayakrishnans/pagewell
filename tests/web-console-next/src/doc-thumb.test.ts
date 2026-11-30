// PW-79: the drive list's thumbnails are fetched with the bearer token into a blob: URL; a
// document without one keeps its icon.
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DocThumb, thumbnailBlob, type ThumbnailSource } from "@web-console-next/components/drive/doc-thumb";

const source = (res: Response | Error): ThumbnailSource & { calls: unknown[][] } => {
  const calls: unknown[][] = [];
  return {
    calls,
    thumbnail: async (...args: unknown[]) => {
      calls.push(args);
      if (res instanceof Error) throw res;
      return res;
    },
  } as ThumbnailSource & { calls: unknown[][] };
};

describe("drive thumbnails", () => {
  it("asks for the version's thumbnail and returns the image", async () => {
    const s = source(new Response(new Blob([new Uint8Array([1, 2, 3])], { type: "image/webp" })));
    const blob = await thumbnailBlob(s, "org_1", "doc_1", 3);
    expect(blob?.type).toBe("image/webp");
    expect(s.calls).toEqual([["org_1", "doc_1", 3]]);
  });

  it("returns nothing for a missing thumbnail, a non-image answer or a network error", async () => {
    expect(await thumbnailBlob(source(new Response("not found", { status: 404 })), "o", "d", 1)).toBeNull();
    expect(await thumbnailBlob(source(new Response("<html>", { headers: { "content-type": "text/html" } })), "o", "d", 1)).toBeNull();
    expect(await thumbnailBlob(source(new Error("offline")), "o", "d", 1)).toBeNull();
  });

  it("renders the file icon until the image arrives", () => {
    const html = renderToStaticMarkup(React.createElement(DocThumb, { files: source(new Response(null, { status: 404 })), orgId: "o", docId: "d", version: 1 }));
    expect(html).toContain('data-testid="doc-thumb"');
    expect(html).toContain("<svg");
    expect(html).not.toContain("<img");
  });
});
