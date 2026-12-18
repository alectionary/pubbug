"use client";
import { AuditDesk } from "./AuditDesk";
import { publicSource } from "@/lib/domain/audit-desk";
import { Following, Investigation } from "./Investigation";
import { Findings, type Finding } from "./Findings";
import { count } from "@/lib/participation";
import { useState } from "react";
import { Search, X, ChevronRight } from "lucide-react";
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
  if (audit) return <AuditDesk initial={query} items={findings} close={()=>{reset();show(false);}}/>;
  const isReport = publicSource(query) || (!id && (/^https?:\/\//i.test(query) || /[.!?]\s+[A-Z]/.test(query) || query.length>180) && !results.length);
  return (
    <div className={styles.directory}>
      <section className={styles.finder}>
        <h1>Does the science hold up?</h1>
        <p>Check a paper, investigate a claim or verify an AI audit.</p>
        <Investigation items={findings} live={live}/>
        <form role="search" onSubmit={event => {
          event.preventDefault();
          if (isReport) {show(true);return;}
          if (query.trim()) count(results.length ? "paper_search" : "no_match");
          if (open && direct) window.location.assign(paperLink(direct));
          else { setBrowse(true); requestAnimationFrame(() => document.getElementById("papers")?.focus()); }
        }}>
          <Search size={21} aria-hidden="true"/>
          <input onPaste={e=>{const value=e.clipboardData.getData("text");if (value.length<=100000 && value.trim().includes("\n") && !paperIdentifier(value)) {e.preventDefault();setQuery(value);show(true);}}} type="search" aria-label="Find a paper" placeholder="Title, DOI, PMID, X post or audit" value={query} onChange={event => { if (event.target.value.trim()) count("searching"); setQuery(event.target.value); setLimit(12); }} />
          {query && <button type="button" className={styles.clear} aria-label="Clear search" onClick={reset}><X size={17}/></button>}
          <button className="cta" type="submit">{isReport ? "Review" : open ? "Open paper" : "Search"}</button>
        </form>
        <div className={styles.shortcuts}>
          <button type="button" className="run" onClick={()=>show(true)}>Audit the audit</button>
          <a href="/notebook">Check my draft privately</a>
          <a href="/screen">Before you cite</a>
          <a href="/agents">Connect my AI</a>
          <button type="button" onClick={() => {reset(); setBrowse(true);}}>All papers</button>
          <a href="/validate?mode=pdf">I have a PDF</a>
        </div>
      </section>
      {!following && !browse && !query.trim() && <section className={styles.stream}>
        <div className={styles.bar}><h2>Happening now</h2><a href="/investigations">All investigations →</a></div>
        <article className={styles.story}>
          <div className={styles.byline}>18 December 2026 · Independent replay</div>
          <h3><a href="/investigations/blacklight">Can we repeat Blacklight’s random number matches?</a></h3>
          <p>We tried three papers. Two matched throughout. In the third, one difference stood out among thousands of readings.</p>
          <a href="/investigations/blacklight#results">See the exceptions</a> · <a href="/outcomes#accountability">How often does PubBug change its findings?</a>
        </article>
      </section>}
      {!query.trim() && !browse ? following ? <Following items={findings} live={live}/> : <Findings items={findings} live={live}/> : <>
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
      </> }
    </div>
  );
}
