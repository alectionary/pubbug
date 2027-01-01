"use client";
import release from "../../data/row-prominence.json";
import { useEffect, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { searchIdentifier } from "@/lib/domain/paper-directory";
import { priorities, isPriority } from "@/lib/domain/review-priority";
import type { FlaggedPaper } from "@/lib/flagged-papers";
import { ScanHeading } from "./ScanHeading";
import s from "./ScanIndexExplorer.module.css";

export function FlaggedPapers({ papers, initialQuery, initialTopic, initialPriority }: {
  papers: FlaggedPaper[];
  initialQuery: string;
  initialTopic: string;
  initialPriority: string;
}) {
  const topics = [...new Set(papers.flatMap(p => p.findings.map(f => f.topic)))].toSorted();
  const [query, setQuery] = useState(initialQuery);
  const [topic, setTopic] = useState(topics.includes(initialTopic) ? initialTopic : "");
  const [level, setLevel] = useState(isPriority(initialPriority) ? initialPriority : "");
  const [limit, setLimit] = useState(20);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.defaultPrevented || e.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) {
        return;
      }
      if (e.target instanceof Element && e.target.closest("input,textarea,select,[contenteditable]")) {
        return;
      }
      if (e.key === "/") {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  function filter(q: string, t: string, priority = level) {
    setLevel(priority);
    setQuery(q);
    setTopic(t);
    setLimit(20);
    const params = new URLSearchParams({ result: "flagged" });
    if (q.trim()) params.set("q", q.trim());
    if (priority) params.set("priority", priority);
    if (t) params.set("topic", t);
    history.replaceState(history.state, "", "/scans?" + params.toString());
  }

  function clearAll() {
    filter("", "", "");
    inputRef.current?.focus();
  }

  const hasFilters = Boolean(query.trim() || topic || level);
  const terms = (searchIdentifier(query) || query).toLowerCase().replace(/^https?:\/\/doi.org\/|^pmid:\s*/i, "").trim().split(/\s+/);
  const matches = papers.flatMap(p => {
    const findings = p.findings.filter(f => !topic || f.topic === topic)
      .toSorted((a, b) => b.review.rank - a.review.rank);
    const top = findings[0];
    if (!top || (level && top.review.level !== level)) return [];
    const text = [p.title, p.journal, p.doi, p.identifiers, ...findings.map(f => f.text)].join(" ").toLowerCase();
    return terms.every(term => text.includes(term)) ? [{ ...p, findings, rank: top.review.rank }] : [];
  }).toSorted((a, b) => b.rank - a.rank);

  return (
    <div className={s.page}>
      <ScanHeading query={query} flagged />
      <div className={s.searchShell}>
        <form role="search" className={s.searchBar} onSubmit={e => e.preventDefault()}>
          <Search size={19} aria-hidden="true" />
          <input
            ref={inputRef}
            type="search"
            aria-label="Search flagged papers"
            placeholder="Search by title, journal, DOI, PMID, or PMCID"
            autoComplete="off"
            value={query}
            onChange={e => filter(e.target.value, topic)}
          />
          {query ? (
            <button
              type="button"
              className={s.clearBtn}
              aria-label="Clear search"
              onClick={() => {
                filter("", topic);
                inputRef.current?.focus();
              }}
            >
              <X size={16} aria-hidden="true" />
            </button>
          ) : (
            <kbd className={s.kbd} aria-hidden="true">
              /
            </kbd>
          )}
        </form>
        <div className={s.controls}>
          <label className={s.sortWrap}>
            <span>Priority</span>
            <select value={level} onChange={e => filter(query, topic, e.target.value)}>
              <option value="">All priorities</option>
              {Object.entries(priorities).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
            </select>
          </label>
          <label className={s.sortWrap}>
            <span>Finding</span>
            <select value={topic} onChange={e => filter(query, e.target.value)}>
              <option value="">All findings</option>
              {topics.map(t => <option key={t}>{t}</option>)}
            </select>
          </label>
        </div>
      </div>
      <div className={s.statusBar} role="status">
        <strong>{matches.length.toLocaleString("en-US")} {matches.length === 1 ? "paper" : "papers"} with {matches.length === 1 ? "a published finding" : "published findings"}</strong>
        <span className={s.statusLinks}>
          {hasFilters && matches.length > 0 && (
            <button type="button" className={s.resetLink} onClick={clearAll}>
              Clear filters
            </button>
          )}
          <a href="#priority-guide">How we set priorities</a>
        </span>
      </div>
      {matches.slice(0, limit).map(p => (
        <article className={s.paper} key={p.doi}>
          <div className={s.paperTop}>
            <span>{[p.journal, p.year ? String(p.year) : ""].filter(Boolean).join(" · ")}</span>
            <span className={s.paperId}>{p.doi}</span>
          </div>
          <h2><a href={p.findings[0]?.path}>{p.title}</a></h2>
          {p.findings.map(f => <div className={s.findingBlock} key={f.path}>
            <div className={s.priorityLine}>
              <strong>{priorities[f.review.level]}</strong>
              <span>{f.topic}{f.open && " · Open for review"}</span>
            </div>
            <p className={s.finding}>{f.text}</p>
            <p className={s.reason}>{f.review.reason}</p>
            <div className={s.paperFoot}><a href={f.path}>See the evidence</a></div>
          </div>)}
        </article>
      ))}
      {!matches.length && (
        <div className={s.empty}>
          <p>No matching findings. That does not mean the paper passed a check.</p>
          {hasFilters && (
            <div className={s.emptyActions}>
              <button type="button" className="run" onClick={clearAll}>
                Clear filters
              </button>
            </div>
          )}
        </div>
      )}
      {matches.length > limit && <button type="button" className={s.showMoreBtn} onClick={() => setLimit(limit + 20)}>Show more papers</button>}
      <section id="priority-guide" className={s.rulesets}>
        <h2>How we set priorities</h2>
        <p>Conflicting directions and abstract-level gaps rank first. Even a small gap matters if the authors rely on it.</p>
        <p>A ratio gap counts as small only when it is at most 5% of the smaller value, at most 10% of the CI width, and stays on the same side of 1. Repeated gaps rank higher.</p>
        {release.method === "row-prominence-v1" &&
          <p>A model trained on corrected and retracted papers estimates which table rows authors emphasized, using the row label, table heading, and in-text mentions to help rank results.</p>}
        <details className={s.runsDetails}>
          <summary>Why the same error can matter more in one paper</summary>
          <p>In <a href="https://doi.org/10.4174/astr.2026.111.4.244">one correction</a>, authors fixed labels across three tables while calculations stayed unchanged.</p>
          <p>In <a href="https://doi.org/10.7759/cureus.r245">a retraction</a>, counts did not support the odds ratios, two sections gave opposite directions, and editors could not verify the raw data.</p>
        </details>
        <p>Reviewed cases use their published assessment. Papers with multiple findings appear under their highest matching priority. Priority does not predict retraction and does not establish misconduct.</p>
        <div className={s.paperFoot}><a href="/cases">Browse all cases</a></div>
      </section>
    </div>
  );
}
