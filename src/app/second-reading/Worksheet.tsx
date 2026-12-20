"use client";
import { useEffect, useRef, useState } from "react";
import type { Reading, Comparison } from "@/lib/domain/second-reading";
import { ResponseOptions } from "./ResponseOptions";
import s from "./reading.module.css";

const empty = { note: "", evidence: "", alternative: "", locked: false, response: "" };
type Draft = typeof empty;

function download(item: Reading, draft: Draft) {
  const text = [
    item.question, item.paper, item.place, item.source,
    "PubBug · " + item.id + " · " + item.revision,
    "https://pubbug.org" + item.path,
    "My reading", draft.note,
    draft.evidence && "Evidence and method", draft.evidence,
    draft.alternative && "Alternative explanations", draft.alternative,
    draft.response && "After comparison", draft.response,
  ].filter(Boolean).join("\n\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], {type:"text/plain;charset=utf-8"}));
  link.download = item.id + "-reading.txt";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export function Worksheet({ item }: { item: Reading }) {
  const key = "pubbug:first-reading:" + item.id + ":" + item.revision;
  const [draft, setDraft] = useState(empty);
  const [storage, setStorage] = useState<"opening" | "browser" | "memory">("opening");
  const [comparison, reveal] = useState<Comparison>();
  const [waiting, busy] = useState(false);
  const [error, fail] = useState("");
  const [confirm, ask] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const raw = localStorage.getItem(key);
        if (raw) {
          const saved = JSON.parse(raw);
          if (Object.entries(empty).every(([k,v]) => typeof saved?.[k] === typeof v)) setDraft(saved);
        }
        setStorage("browser");
      } catch { setStorage("memory"); }
    }, 0);
    return () => clearTimeout(timer);
  }, [key]);
  useEffect(() => {
    if (comparison) heading.current?.focus();
  }, [comparison]);
  function update(patch: Partial<Draft>) {
    const next = { ...draft, ...patch };
    setDraft(next);
    ask(false);
    try {
      if (Object.values(next).some(Boolean)) localStorage.setItem(key, JSON.stringify(next));
      else localStorage.removeItem(key);
    } catch { setStorage("memory"); }
  }
  async function compare() {
    busy(true);
    fail("");
    try {
      const result = await fetch("/api/second-reading/" + item.id + "?revision=" + item.revision, {cache:"no-store", credentials:"omit"});
      if (result.status === 409) {
        fail("This version is no longer available for comparison. Download your notes before reloading to check for a newer version.");
        return;
      }
      if (!result.ok) throw Error();
      const data: Comparison = await result.json();
      update({ locked: true });
      reveal(data);
    } catch {
      fail("Couldn’t load PubBug’s reading. Your notes are still here. Try again or download a copy.");
    } finally { busy(false); }
  }
  return <>
    <section className={s.step}>
      <span className={s.kicker}>01 / Your reading</span>
      <h2>What does the source tell you?</h2>
      <p>{item.community ? "A community member submitted this finding." : "PubBug uses AI to help check papers."} We’ll keep the finding hidden while you read. If you can’t tell, say what’s missing.</p>
      {draft.locked ? <div className={s.first}>
        <p>{draft.note}</p>
        {draft.evidence && <p><strong>Evidence and method</strong><br/>{draft.evidence}</p>}
        {draft.alternative && <p><strong>Other possibilities</strong><br/>{draft.alternative}</p>}
        <small>Kept as written when you opened the comparison.</small>
      </div> : <fieldset className={s.fields} disabled={storage === "opening" || waiting}>
        <label>Your interpretation
          <textarea rows={4} maxLength={1400} spellCheck={false} autoComplete="off" placeholder="A sentence is enough to start." value={draft.note} onChange={e => update({note:e.target.value})}/>
        </label>
        <label>Evidence and method (optional)
          <textarea rows={2} maxLength={500} spellCheck={false} autoComplete="off" placeholder="Which values, passage or file did you check? How?" value={draft.evidence} onChange={e => update({evidence:e.target.value})}/>
        </label>
        <label>Other explanations (optional)
          <textarea rows={2} maxLength={800} spellCheck={false} autoComplete="off" placeholder="What else could account for it? What would settle it?" value={draft.alternative} onChange={e => update({alternative:e.target.value})}/>
        </label>
      </fieldset>}
      <p className={s.hint}>{storage === "memory" ? "Browser storage unavailable. Download your notes before leaving." : "Notes stay in this browser. Clear them on a shared device."} Leave out personal and restricted data.</p>
      <div className="actions">
        {!comparison && <button className="cta" disabled={waiting || !draft.note.trim()} onClick={compare}>{waiting ? "Opening…" : "Compare with PubBug"}</button>}
        <button className="run" disabled={waiting || !Object.values(draft).some(Boolean)} onClick={() => download(item, draft)}>Download my notes</button>
        {Object.values(draft).some(Boolean) && !waiting && <button className="run" onClick={() => ask(!confirm)}>{confirm ? "Cancel" : "Clear notes"}</button>}
      </div>
      {confirm && <div className={s.first}>
        <p>This clears your local reading and any unsent response. It won’t remove anything you’ve already sent.</p>
        <button className="run" onClick={() => { update(empty); reveal(undefined); fail(""); }}>Clear this draft</button>
      </div>}
      {error && <p role="alert">{error}</p>}
    </section>
    {comparison && <section className={s.step}>
      <span className={s.kicker}>02 / Compare interpretations</span>
      <h2 ref={heading} tabIndex={-1}>{comparison.title}</h2>
      {comparison.notice && <p><strong>{comparison.notice}</strong></p>}
      <p>{comparison.lead}</p>
      {comparison.answer && <p>{comparison.answer}</p>}
      {comparison.lead !== comparison.caution && <p className={s.hint}>{comparison.caution}</p>}
      {comparison.revisionNote && <div className={s.first}><strong>What PubBug revised</strong><p>{comparison.revisionNote}</p></div>}
      {comparison.peerSplit && comparison.peerSplit.total > 0 && (
        <div className={s.first}>
          <strong>Reports on this version ({comparison.peerSplit.total})</strong>
          <p>{comparison.peerSplit.matched} matched · {comparison.peerSplit.differed} differed · {comparison.peerSplit.unsure} unsure</p>
          <small>Reports can include AI and repeat contributors. The counts don’t establish independent agreement.</small>
        </div>
      )}
      <div className="actions">
        <a href={comparison.path} target="_blank" rel="noreferrer">Full finding and discussion ↗</a>
        {comparison.update && <a href={comparison.update.href} target="_blank" rel="noreferrer">{comparison.update.label} ↗</a>}
        {comparison.nextReading && <a className="run" href={comparison.nextReading.path}>Next blind reading →</a>}
      </div>
      <label className={s.after}>What should PubBug keep, change or remove?
        <textarea rows={4} maxLength={1400} spellCheck={false} autoComplete="off" value={draft.response} placeholder="Optional. Give your reasoning or suggest a better sentence." onChange={e => update({response:e.target.value})}/>
      </label>
      <ResponseOptions item={item} comparison={comparison} note={draft.note} evidence={draft.evidence} alternative={draft.alternative} response={draft.response} save={() => download(item,draft)}/>
    </section>}
  </>;
}
