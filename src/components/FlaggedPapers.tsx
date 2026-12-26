"use client";
import release from "../../data/row-prominence.json";
import { useState } from "react";
import { Search } from "lucide-react";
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
        <div className={s.searchBar}>
          <Search size={19} aria-hidden="true" />
          <input type="search" aria-label="Search flagged papers" placeholder="Search by title, journal, DOI, PMID, or PMCID"
            value={query} onChange={e => filter(e.target.value, topic)} />
        </div>
        <div className={s.controls}>
          <label className={s.sortWrap}>Priority
            <select value={level} onChange={e => filter(query, topic, e.target.value)}>
              <option value="">All priorities</option>
              {Object.entries(priorities).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
            </select>
          </label>
          <label className={s.sortWrap}>Finding
            <select value={topic} onChange={e => filter(query, e.target.value)}>
              <option value="">All findings</option>
              {topics.map(t => <option key={t}>{t}</option>)}
            </select>
          </label>
          {(query || topic || level) && <button className={s.resetLink} onClick={() => filter("", "", "")}>Clear filters</button>}
        </div>
      </div>
      <div className={s.statusBar} role="status">
        <strong>{matches.length.toLocaleString("en-US")} {matches.length === 1 ? "paper" : "papers"} with {matches.length === 1 ? "a published finding" : "published findings"}</strong>
        <a href="#priority-guide">How we set priorities</a>
      </div>
      {matches.slice(0, limit).map(p => (
        <article className={s.paper} key={p.doi}>
          <div className={s.paperTop}><span>{p.journal} · {p.year}</span><span className={s.paperId}>{p.doi}</span></div>
          <h2><a href={p.findings[0]?.path}>{p.title}</a></h2>
          {p.findings.map(f => <div key={f.path}>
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
      {!matches.length && <p>No published findings match these filters. This doesn’t mean the paper passed a check.</p>}
      {matches.length > limit && <button onClick={() => setLimit(limit + 20)}>Show more papers</button>}
      <section id="priority-guide" className={s.rulesets}>
        <h2>How we set priorities</h2>
        <p>We put conflicting directions and discrepancies repeated in the abstract first. A small gap can still matter if the authors rely on that result.</p>
        <p>For ratios, a small gap is at most 5% of the smaller number in the comparison and at most a tenth of the interval’s width. The estimate and interval must also fall on the same side of 1. We move repeated gaps up for review.</p>
        {release.method === "row-prominence-v1" &&
          <p>We trained a model on corrected and retracted papers to spot table rows the authors may have emphasized. It looks at the row label, the table heading and how the paper discusses the table. We use that estimate to help order the list.</p>}
        <details className={s.runsDetails}>
          <summary>Why the same kind of error can matter more in one paper</summary>
          <p>In <a href="https://doi.org/10.4174/astr.2026.111.4.244">one correction</a>, the authors fixed labels in three tables. Their calculations stayed the same.</p>
          <p>In <a href="https://doi.org/10.7759/cureus.r245">a retraction</a>, the counts didn’t support the odds ratios. Two sections described the main association in opposite directions, and the editors couldn’t verify the underlying data.</p>
        </details>
        <p>For reviewed cases, we use the published assessment. If a paper has several findings, we list it under the highest priority that matches your filters. Priority doesn’t predict retraction or establish misconduct.</p>
        <a href="/cases">Browse all cases</a>
      </section>
    </div>
  );
}
