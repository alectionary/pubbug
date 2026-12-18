"use client";
import { AuditDesk } from "./AuditDesk";
import { publicSource } from "@/lib/domain/audit-desk";
import { Following, Investigation } from "./Investigation";
import { Findings, type Finding } from "./Findings";
import { count } from "@/lib/participation";
import { useState } from "react";
import { Search, X, ChevronRight, FileText, Quote } from "lucide-react";
import { paperIdentifier, type PaperRow } from "@/lib/domain/paper-directory";
import { paperLink } from "@/lib/community";
import styles from "./PaperRecord.module.css";

export function PaperDirectory({ following, findings, rows, initial, live }: { following:boolean; findings: Finding[]; rows: PaperRow[]; initial: string; live: boolean }) {
  const [audit,show] = useState(false);
  const [query, setQuery] = useState(initial);
  const [filter, setFilter] = useState("All papers");
  const [limit, setLimit] = useState(12);
  const [browse, setBrowse] = useState(false);
  const id = paperIdentifier(query);
  const terms = query.toLowerCase().trim().split(/\s+/);
  const results = rows.filter(row => {
    if (id) return row.identifiers.includes(id.toLowerCase());
    if (filter === "Several cases" && row.questions.length < 2) return false;
    if (filter === "Awaiting review" && !row.open) return false;
    if (filter === "Disputed" && !row.disputed) return false;
    const text = [row.title,row.journal,row.year,...row.identifiers,...row.caseIds,...row.questions,...row.titles].join(" ").toLowerCase();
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
        <h1>Does the science hold up?</h1>
        <p>Find a paper or paste a claim to check the numbers.</p>
        <form role="search" onSubmit={event => {
          event.preventDefault();
          if (isReport) {review(query);return;}
          if (query.trim()) count(results.length ? "paper_search" : "no_match");
          if (open && direct) window.location.assign(paperLink(direct));
          else { setBrowse(true); requestAnimationFrame(() => document.getElementById("papers")?.focus()); }
        }}>
          <Search size={21} aria-hidden="true"/>
          <input onPaste={e=>{const value=e.clipboardData.getData("text");if (value.length<=100000 && value.trim().includes("\n") && !paperIdentifier(value)) {e.preventDefault();review(value);}}} type="search" required aria-label="Find a paper" placeholder="Title, DOI or PubMed ID" value={query} onChange={event => { if (event.target.value.trim()) count("searching"); setQuery(event.target.value); setLimit(12); }} />
          {query && <button type="button" className={styles.clear} aria-label="Clear search" onClick={reset}><X size={17}/></button>}
          <button className="cta" type="submit">{isReport ? "Review" : open ? "Open paper" : "Search"}</button>
        </form>
        <div className={styles.paths}>
          <a href="/validate?mode=pdf"><FileText size={16}/>Check a PDF</a>
          <button type="button" onClick={()=>review(query || draft || "")}><Quote size={16}/>{draft !== null && !query ? "Resume review" : "Check a claim"}</button>
          {!browse && !query && <button type="button" onClick={()=>{reset();setBrowse(true);}}>All papers <ChevronRight size={14}/></button>}
        </div>
      </section>
      {isReport && <p className={styles.empty}>Choose Review to check the claim. You decide whether to open any public link.</p>}
      {!following && !browse && !query.trim() && <section className={styles.feature}>
        <div>
          <a className={styles.kicker} href="/investigations">Investigations <ChevronRight size={14}/></a>
          <h2><a href="/investigations/blacklight">Can a random number generator reproduce published data?</a></h2>
          <p>We tried Blacklight’s formulas on three studies. Two matched every value we checked. In the third, 11 readings differed.</p>
          <a className={styles.read} href="/investigations/blacklight#results">See where the numbers differ →</a>
        </div>
        <aside>
          <h2>Check it yourself</h2>
          <Investigation items={findings} live={live}/>
          <a href="/notebook">Review a private draft</a>
          <a href="/screen">Check references</a>
          <a href="/agents">Use Codex or Claude</a>
        </aside>
      </section>}
      {!isReport && (!query.trim() && !browse ? following ? <Following items={findings} live={live}/> : <Findings items={findings} live={live}/> : <>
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
          <a key={row.id} href={paperLink(row.id)} className={styles.row}>
            <span className={styles.journal}>{row.journal || "Paper record"}{row.year > 0 && <small>{row.year}</small>}</span>
            <span>
              <strong>{row.title}</strong>
              <span className={styles.question}>{row.titles[0] || "Paper discussion"}</span>
            </span>
            <span className={styles.count}>{row.questions.length} {row.questions.length === 1 ? "case" : "cases"}
              {row.comments > 0 && <small>{row.comments} {row.comments === 1 ? "comment" : "comments"}</small>}
            </span>
            <ChevronRight size={18} aria-hidden="true"/>
          </a>
        ))}
        {!results.length && (id ? <p className={styles.empty}><a href={paperLink(id)}>Look up {id}</a> to start a check.</p> :
          <p className={styles.empty}>No papers match. Try a DOI or PubMed ID, or <button type="button" onClick={reset}>clear the filters</button>.</p>)}
        {results.length > limit && <button className="run" onClick={() => setLimit(limit + 12)}>Show more papers</button>}
      </section>
      </> )}
      </div>
    </div>
  );
}
