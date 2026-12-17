"use client";
import { useState } from "react";
import { Search, X, ChevronRight } from "lucide-react";
import { paperIdentifier, type PaperRow } from "@/lib/domain/paper-directory";
import { paperLink } from "@/lib/community";
import styles from "./PaperRecord.module.css";

export function PaperDirectory({ rows, initial, live }: { rows: PaperRow[]; initial: string; live: boolean }) {
  const [query, setQuery] = useState(initial);
  const [filter, setFilter] = useState("All papers");
  const [limit, setLimit] = useState(12);
  const id = paperIdentifier(query);
  const terms = query.toLowerCase().trim().split(/\s+/);
  const results = rows.filter(row => {
    if (id) return row.identifiers.includes(id.toLowerCase());
    if (filter === "Several cases" && row.questions.length < 2) return false;
    if (filter === "Awaiting review" && !row.open) return false;
    if (filter === "Disputed" && !row.disputed) return false;
    const text = [row.title,row.journal,row.year,...row.identifiers,...row.caseIds,...row.questions].join(" ").toLowerCase();
    return terms.every(t => text.includes(t));
  });
  const direct = results[0]?.id || id;
  const open = Boolean(id || (query.trim() && results.length === 1));
  function reset() {
    setQuery("");
    setFilter("All papers");
    setLimit(12);
  }
  return (
    <div className={styles.directory}>
      <section className={styles.finder}>
        <h1>Find a paper</h1>
        <p>Read the evidence behind a reported result, check the numbers yourself or follow the discussion.</p>
        <form role="search" onSubmit={event => {
          event.preventDefault();
          if (open && direct) window.location.assign(paperLink(direct));
          else document.getElementById("papers")?.focus();
        }}>
          <Search size={21} aria-hidden="true"/>
          <input type="search" aria-label="Find a paper" placeholder="Title, DOI, PMID or arXiv ID" value={query} onChange={event => { setQuery(event.target.value); setLimit(12); }} />
          {query && <button type="button" className={styles.clear} aria-label="Clear search" onClick={reset}><X size={17}/></button>}
          <button className="cta" type="submit">{open ? "Open paper" : "Search"}</button>
        </form>
        <div className={styles.shortcuts}>
          <a href="/validate?mode=pdf">Check a PDF</a>
          <a href="/validate?mode=text">Paste a result</a>
          <span className="author-link"><a href="/notebook">Check a private draft</a></span>
        </div>
      </section>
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
              <span className={styles.question}>{row.questions[0] || "Paper discussion"}</span>
            </span>
            <span className={styles.count}>{row.questions.length} {row.questions.length === 1 ? "case" : "cases"}
              {row.comments > 0 && <small>{row.comments} {row.comments === 1 ? "comment" : "comments"}</small>}
            </span>
            <ChevronRight size={18} aria-hidden="true"/>
          </a>
        ))}
        {!results.length && (id ? <p className={styles.empty}>This identifier isn’t in the directory. <a href={paperLink(id)}>Open the record for {id}</a> to look up the paper and start a check.</p> :
          <p className={styles.empty}>No matching papers in this directory. Enter a DOI or PubMed ID to look up another paper, or <button type="button" onClick={reset}>clear the filters</button>.</p>)}
        {results.length > limit && <button className="run" onClick={() => setLimit(limit + 12)}>Show more papers</button>}
      </section>
      <div className={styles.shortcuts}><a href="/cases">Browse cases</a><a href="/start">Try a guided check</a><a href="/checks">Find a case to review</a></div>
    </div>
  );
}
