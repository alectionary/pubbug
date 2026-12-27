"use client";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { paperLink } from "@/lib/community-meta";
import { passageKey, readPassage } from "@/lib/domain/question-share";
import "./discussion.css";

export function AskAboutPassage({ doi }: {doi: string}) {
  const [selection, select] = useState<{anchor: string; text: string}>();
  const [failed, fail] = useState(false);
  useEffect(()=>{
    function changed() {
      const current = window.getSelection();
      const el = current?.anchorNode?.parentElement?.closest(".pb-library section :is(p,td,th)[id]");
      const text = el && el.contains(current?.focusNode ?? null) ? current?.toString().trim() : "";
      select(el && text && text.length <= 500 ? {anchor:el.id, text} : undefined);
      fail(false);
    }
    document.addEventListener("selectionchange",changed);
    return ()=>document.removeEventListener("selectionchange",changed);
  },[]);
  const path = paperLink(doi);
  return <>
    <p className="library-meta"><a href={path+"?ask=1#compose-comment"}>Ask about this paper</a> · Select up to 500 characters in a paragraph or table cell to quote it.</p>
    {selection && createPortal(<button type="button" className="thread-quote cta" onMouseDown={e=>e.preventDefault()} onClick={()=>{
      const raw = JSON.stringify({doi,source:"https://pubbug.org"+location.pathname+"#"+selection.anchor,excerpt:selection.text,created:Date.now()});
      if(!readPassage(raw,doi,Date.now())) { fail(true); return; }
      try {
        sessionStorage.setItem(passageKey, raw);
        location.assign(path+"?ask=source#compose-comment");
      } catch { fail(true); }
    }}>{failed ? "Couldn’t save the quote. Copy it manually." : "Ask about this passage"}</button>,document.body)}
  </>;
}
