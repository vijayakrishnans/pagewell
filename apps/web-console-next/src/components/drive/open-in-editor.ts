"use client";

import * as React from "react";
import { useSession } from "@/lib/session";
import { appConfig } from "@/lib/app-config";
import { editorOrigin, editorUrl, handoffReply, isEditorHello, mintEditorToken } from "@/lib/drive";

const HANDOFF_WINDOW_MS = 60_000;

/**
 * Open a document in Pagewell's editor, in a new tab, and hand that tab an
 * editor token for that document when it asks (see lib/drive.ts). Returns
 * null when signed out.
 */
export function useOpenInEditor(orgId: string): ((docId: string) => void) | null {
  const { token, target } = useSession();
  return React.useMemo(() => {
    if (!token) return null;
    return (docId: string) => {
      const origin = editorOrigin(appConfig(), target.name);
      const tab = window.open(editorUrl(origin, orgId, docId), "_blank");
      if (!tab) return;
      // The tab gets an editor token for this document only, never the console's session (PW11,
      // risk PW-N). If none can be minted, the tab gets nothing and says it could not open.
      let minting = false;
      const onMessage = (event: MessageEvent) => {
        if (minting || !isEditorHello(event, { origin, window: tab })) return;
        minting = true;
        void mintEditorToken(target.url, token, orgId, docId).then((editorToken) => {
          const reply = editorToken ? handoffReply(event, { origin, window: tab, token: editorToken, apiBase: target.url, orgId }) : null;
          if (reply) tab.postMessage(reply, origin);
          stop();
        });
      };
      const timer = window.setTimeout(() => stop(), HANDOFF_WINDOW_MS);
      const stop = () => {
        window.removeEventListener("message", onMessage);
        window.clearTimeout(timer);
      };
      window.addEventListener("message", onMessage);
    };
  }, [orgId, token, target]);
}
