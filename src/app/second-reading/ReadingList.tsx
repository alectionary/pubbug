"use client";
import { useState } from "react";
import type { Reading } from "@/lib/domain/second-reading";
import s from "./reading.module.css";

export function ReadingList({ items }: { items: Reading[] }) {
  const [field, choose] = useState("");
  const [query, search] = useState("");
  const results = items.filter(item => (!field || item.field === field) &&
    [item.paper, item.question, item.doi, item.journal, item.place, item.field].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  return <>
    <div className={s.filters}>
      <label>Find a question
        <input type="search" value={query} onChange={event => search(event.target.value)} placeholder="Topic, paper or DOI" />
      </label>
      <label>Area of expertise
        <select value={field} onChange={event => choose(event.target.value)}>
          <option value="">All areas</option>
          {[...new Set(items.map(item => item.field))].toSorted().map(f => <option key={f}>{f}</option>)}
        </select>
      </label>
    </div>
    <div className={s.line}>
      <span role="status">{results.length} {results.length === 1 ? "question" : "questions"} · Findings hidden</span>
      {(field || query) && <button className="run" onClick={() => {choose("");search("");}}>Clear filters</button>}
    </div>
    {!results.length && <p>Try a different search or choose another area.</p>}
    <ul className={s.list}>
      {results.map(item => <li key={item.id}>
        <a href={item.path}>
          <div className={s.kicker}>{item.field} · {item.year}{item.reviewed && " · Outcome recorded"}</div>
          <h2>{item.question}</h2>
          <span>{item.journal} · {item.place}</span>
          <strong>Start private reading →</strong>
        </a>
      </li>)}
    </ul>
  </>;
}
