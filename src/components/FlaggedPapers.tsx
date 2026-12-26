"use client";
import { useState } from "react";
import { Search } from "lucide-react";
import { searchIdentifier } from "@/lib/domain/paper-directory";
import type { FlaggedPaper } from "@/lib/flagged-papers";
import { ScanHeading } from "./ScanHeading";
import s from "./ScanIndexExplorer.module.css";

export function FlaggedPapers({ papers, initialQuery, initialTopic }: {
  papers: FlaggedPaper[];
  initialQuery: string;
  initialTopic: string;
}) {
  const topics = [...new Set(papers.flatMap(p => p.findings.map(f => f.topic)))].toSorted();
  const [query, setQuery] = useState(initialQuery);
  const [topic, setTopic] = useState(topics.includes(initialTopic) ? initialTopic : "");
  const [limit, setLimit] = useState(20);
  function filter(q: string, t: string) {
    setQuery(q);
    setTopic(t);
    setLimit(20);
    const params = new URLSearchParams({ result: "flagged" });
    if (q.trim()) params.set("q", q.trim());
    if (t) params.set("topic", t);
    history.replaceState(history.state, "", "/scans?" + params.toString());
  }
  const terms = (searchIdentifier(query) || query).toLowerCase().replace(/^https?:\/\/doi.org\/|^pmid:\s*/i, "").trim().split(/\s+/);
  const matches = papers.flatMap(p => {
    const findings = p.findings.filter(f => !topic || f.topic === topic);
    const text = [p.title, p.journal, p.doi, p.identifiers, ...findings.map(f => f.text)].join(" ").toLowerCase();
    return findings.length && terms.every(term => text.includes(term)) ? [{ ...p, findings }] : [];
  });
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
          <label className={s.sortWrap}>Finding
            <select value={topic} onChange={e => filter(query, e.target.value)}>
              <option value="">All findings</option>
              {topics.map(t => <option key={t}>{t}</option>)}
            </select>
          </label>
          {(query || topic) && <button className={s.resetLink} onClick={() => filter("", "")}>Clear filters</button>}
        </div>
      </div>
      <div className={s.statusBar} role="status">
        <strong>{matches.length.toLocaleString("en-US")} {matches.length === 1 ? "paper" : "papers"} with {matches.length === 1 ? "a published finding" : "published findings"}</strong>
        <a href="/cases">Browse all cases</a>
      </div>
      {matches.slice(0, limit).map(p => (
        <article className={s.paper} key={p.doi}>
          <div className={s.paperTop}><span>{p.journal} · {p.year}</span><span className={s.paperId}>{p.doi}</span></div>
          <h2><a href={p.findings[0]?.path}>{p.title}</a></h2>
          {p.findings.map(f => <div key={f.path}>
            <p><strong>{f.topic}</strong>{f.open && " · Open for review"} · {f.text}</p>
            <div className={s.paperFoot}><a href={f.path}>See the evidence</a></div>
          </div>)}
        </article>
      ))}
      {!matches.length && <p>No published findings match these filters. This doesn’t mean the paper passed a check.</p>}
      {matches.length > limit && <button onClick={() => setLimit(limit + 20)}>Show more papers</button>}
    </div>
  );
}
