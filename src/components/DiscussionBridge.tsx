"use client";

import { createPortal } from "react-dom";
import { useEffect, useEffectEvent, useState } from "react";

const sites = new Set(["https://bunsen.science", "https://www.bunsen.science", "https://bunsenscience.com", "https://www.bunsenscience.com"]);

export type IncomingDraft = {
  body: string;
  excerpt: string;
  source?: string;
  replyTo?: number;
};

export function DiscussionBridge({ caseId, claimRevisionHash, receive }: {
  caseId: string;
  claimRevisionHash: string;
  receive: (draft: IncomingDraft) => void;
}) {
  const transfer = useEffectEvent(receive);
  useEffect(() => {
    const opener = window.opener as Window | null;
    if (!opener || location.hash !== "#compose-comment") return;
    function message(event: MessageEvent) {
      if (!opener || event.source !== opener || !sites.has(event.origin)) return;
      const data = event.data;
      if (data?.type !== "bunsen-draft" || data.caseId !== caseId || data.claimRevisionHash !== claimRevisionHash) return;
      if (typeof data.body !== "string" || !data.body.trim() || data.body.length > 2000 ||
        typeof data.excerpt !== "string" || data.excerpt.length > 500 ||
        (data.replyTo !== undefined && (!Number.isSafeInteger(data.replyTo) || data.replyTo < 1))) return;
      window.removeEventListener("message", message);
      const source = data.excerpt && typeof data.path === "string" && /^\/audits\/[a-z0-9-]+\/?$/.test(data.path) && data.path.length < 260
        ? event.origin + data.path : "";
      transfer({ body: data.body, excerpt: data.excerpt, source, replyTo: data.replyTo });
      opener.postMessage({ type: "pubbug-received", caseId, claimRevisionHash }, event.origin);
      window.opener = null;
    }
    window.addEventListener("message", message);
    const origin = document.referrer && new URL(document.referrer).origin;
    if (sites.has(origin)) opener.postMessage({ type: "pubbug-ready", caseId, claimRevisionHash }, origin);
    return () => window.removeEventListener("message", message);
  }, [caseId, claimRevisionHash]);
  return null;
}

export function QuoteSelection({ quote }: {quote: (text: string) => void}) {
  const [selection, select] = useState("");
  useEffect(() => {
    function changed() {
      const current = window.getSelection();
      const node = current?.anchorNode?.parentElement?.closest(".case-story, .thread-post .thread-text, .case-report, [data-quotable], #case-evidence :is(p,table,figure,figcaption)");
      const text = node && node.contains(current?.focusNode ?? null) ? current?.toString().trim() : "";
      select(text && text.length <= 500 ? text : "");
    }
    document.addEventListener("selectionchange", changed);
    return () => document.removeEventListener("selectionchange", changed);
  }, []);
  return selection && createPortal(<button className="thread-quote cta" type="button" onMouseDown={e=>e.preventDefault()} onClick={()=>{
    quote(selection);
    window.getSelection()?.removeAllRanges();
    select("");
  }}>Quote selection in comment</button>, document.body);
}
