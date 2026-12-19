"use client";
import { TitleLookup } from "./TitleLookup";
import { AuditDesk } from "./AuditDesk";
import { publicSource } from "@/lib/domain/audit-desk";
import { Following, Investigation } from "./Investigation";
import { Findings, type Finding } from "./Findings";
import { count } from "@/lib/participation";
import { useEffect, useRef, useState } from "react";
import { Search, X, ChevronRight } from "lucide-react";
import { paperIdentifier, type PaperRow } from "@/lib/domain/paper-directory";
import { paperLink } from "@/lib/community";
import styles from "./PaperRecord.module.css";

export function PaperDirectory({ coverage, weekly, following, findings, rows, initial, live }: { coverage:React.ReactNode; weekly:{slug:string;question:string}|null; following:boolean; findings: Finding[]; rows: PaperRow[]; initial: string; live: boolean }) {
  const [audit,show] = useState(false);
  const [query, setQuery] = useState(initial);
  const [filter, setFilter] = useState("All papers");
  const [limit, setLimit] = useState(12);
  const [browse, setBrowse] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    function focusSearch(event:KeyboardEvent) {
      if (audit || event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey) return;
      if (event.target instanceof Element && event.target.closest("input,textarea,select,[contenteditable]")) return;
      if (event.key === "/" && !event.ctrlKey && !event.metaKey) {
        event.preventDefault();
        input.current?.focus();
        input.current?.select();
      }
    }
    document.addEventListener("keydown",focusSearch);
    return () => document.removeEventListener("keydown",focusSearch);
  },[audit]);
  const id = paperIdentifier(query);
  const terms = query.toLowerCase().trim().split(/\s+/);
  const byCase = new Map(findings.map(item=>[item.caseId,item]));
  const matches = (row:PaperRow) => row.caseIds.flatMap(key=>{
    const item = byCase.get(key);
    return item ? [item] : [];
  });
  const results = rows.filter(row => {
    if (id) return row.identifiers.includes(id.toLowerCase());
    if (filter === "Several cases" && row.questions.length < 2) return false;
    if (filter === "Awaiting review" && !row.open) return false;
    if (filter === "Disputed" && !row.disputed) return false;
    const text = [row.title,row.journal,row.year,...row.identifiers,...row.caseIds,...row.questions,...row.titles,...matches(row).map(item=>item.lead)].join(" ").toLowerCase();
    return terms.every(t => text.includes(t));
  });
  const direct = results[0]?.id || id;
  const open = Boolean(id || (query.trim() && results.length === 1));
  function reset() {
    setBrowse(false);
    setQuery("");
    setFilter("All papers");
    setLimit(12);
  }
  const [draft,setDraft] = useState<string | null>(null);
  const [unsaved,protect] = useState(false);
  function review(value:string) {
    if (unsaved && draft!==value && !window.confirm("Replace your review? You’ll lose your notes. Cancel to resume and download them.")) return;
    setDraft(value);
    show(true);
    requestAnimationFrame(()=>document.getElementById("audit-input")?.focus());
  }
  function back(dirty:boolean){
    protect(dirty);
    reset();
    show(false);
    requestAnimationFrame(()=>document.querySelector<HTMLInputElement>('input[type="search"]')?.focus());
  }
  const isReport = publicSource(query) || (!id && (/^https?:\/\//i.test(query) || /[.!?]\s+[A-Z]/.test(query) || /\d+\s+(?:of|out of)\s+\d+\s*\(/i.test(query) || query.length>180) && !results.length);
  return (
    <div className={styles.directory}>
      {draft !== null && <div hidden={!audit}><AuditDesk key={draft} initial={draft} items={findings} close={back}/></div>}
      <div hidden={audit}>
      <section className={styles.finder}>
        <h1 className={styles.pageTitle}>{following && !browse && !query.trim() ? "Following" : browse ? "Find a paper" : "Does the result hold up?"}</h1>
        {!following && !browse && <p className={styles.intro}>Trace a claim to the paper and see what still holds up. <a href="/context">Saw an AI audit shared online?</a></p>}
        <form role="search" onSubmit={event => {
          event.preventDefault();
          if (isReport) {review(query);return;}
          if (query.trim()) count(results.length ? "paper_search" : "no_match");
          if (open && direct) window.location.assign(paperLink(direct));
          else { setBrowse(true); requestAnimationFrame(() => document.getElementById("papers")?.focus()); }
        }}>
          <Search size={21} aria-hidden="true"/>
          <input ref={input} aria-keyshortcuts="/" onPaste={e=>{const value=e.clipboardData.getData("text");if (value.length<=100000 && value.trim().includes("\n") && !paperIdentifier(value)) {e.preventDefault();review(value);}}} type="search" required aria-label="Find a paper" placeholder="Title, DOI, PMID or claim" value={query} onChange={event => { if (event.target.value.trim()) count("searching"); setQuery(event.target.value); setLimit(12); }} />
          {query && <button type="button" className={styles.clear} aria-label="Clear search" onClick={reset}><X size={17}/></button>}
          <button className={styles.searchAction} type="submit">{isReport ? "Review" : open ? "Open paper" : "Find a paper"}</button>
        </form>
        {!browse && !query.trim() && <div className={styles.tools}>
          <button type="button" onClick={()=>{reset();setBrowse(true);}}>All papers</button>
          <button type="button" onClick={()=>review(draft || "")}>{draft !== null ? "Resume review" : "Check a claim"}</button>
          <a href="/second-reading">Check PubBug’s work</a>
          <details>
            <summary>More tools</summary>
            <div>
              <a href="/validate?mode=pdf">Check a PDF</a>
              <a href="/notebook">Check a private draft</a>
              <a href="/screen">Check references</a>
              <a href="/agents">Connect my AI</a>
            </div>
          </details>
        </div>}
      </section>
      {isReport && <p className={styles.empty}>Choose Review to check the claim. You decide whether to open any public link.</p>}
      {!isReport && (!query.trim() && !browse ? following ? <Following items={findings} live={live}/> : <>{coverage}<Findings weekly={weekly} items={findings} live={live}/><Investigation items={findings} live={live}/></> : <>
      <button className="run" onClick={reset}>← Back to findings</button>
      <section id="papers" tabIndex={-1} aria-label="Paper records">
        <div className={styles.bar}>
          <h2 aria-live="polite">{id && !results.length ? "Look up this paper" : results.length + (results.length === 1 ? " paper" : " papers")}</h2>
          {!id && <div className={styles.filters}>
            {["All papers","Several cases","Awaiting review","Disputed"].map(name =>
              <button key={name} type="button" aria-pressed={name === filter} onClick={() => {setFilter(name); setLimit(12);}}>{name}</button>
            )}
          </div>}
        </div>
        {!live && <p role="status">Community reviews are unavailable. Showing saved records only.</p>}
        {results.slice(0,limit).map(row => (
          <div key={row.id} className={styles.paperResult}>
          <a href={paperLink(row.id)} className={styles.row}>
            <span className={styles.journal}>{row.journal || "Paper record"}{row.year > 0 && <small>{row.year}</small>}</span>
            <span>
              <strong>{row.title}</strong>
              {!row.titles.length && <span className={styles.question}>Paper discussion</span>}
            </span>
            <span className={styles.count}>{row.questions.length} {row.questions.length === 1 ? "case" : "cases"}
              {row.comments > 0 && <small>{row.comments} {row.comments === 1 ? "comment" : "comments"}</small>}
            </span>
            <ChevronRight size={18} aria-hidden="true"/>
          </a>
          {[...new Set(matches(row))].map(item=><a className={styles.resultLink} key={item.path} href={item.path}>
            <span>{item.status}</span>{item.title}
          </a>)}
          </div>
        ))}
        {!results.length && (id ? <p className={styles.empty}><a href={paperLink(id)}>Look up {id}</a> to start a check.</p> :
          <p className={styles.empty}>No papers match. Try a DOI or PubMed ID, or <button type="button" onClick={reset}>clear the filters</button>.</p>)}
        {!results.length && !id && filter === "All papers" && query.trim().length >= 4 && <TitleLookup key={query} query={query.trim()}/>}
        {results.length > limit && <button className="run" onClick={() => setLimit(limit + 12)}>Show more papers</button>}
      </section>
      </> )}
      </div>
    </div>
  );
}
