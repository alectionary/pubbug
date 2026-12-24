"use client";

import { Children, useRef, useState, type ReactNode } from "react";

export function ReadingList({ label, terms, children }: {
  label: string;
  terms: string[];
  children: ReactNode;
}) {
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const items = Children.toArray(children);
  if (items.length <= 8 || items.length !== terms.length) return children;
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const results = items.filter((_, index) => {
    const text = (terms[index] ?? "").toLowerCase();
    return words.every(word => text.includes(word));
  });
  return (
    <div className="reading-list">
      <div className="reading-search">
        <input ref={input} type="search" aria-label={"Search " + label} placeholder={"Search " + label}
          value={query} onChange={event => setQuery(event.target.value)} />
        {query && <button className="run" type="button" onClick={() => {
          setQuery("");
          input.current?.focus();
        }}>Clear search</button>}
      </div>
      <div role="status">{results.length ? `${results.length} of ${items.length} ${label}` : "No matches. Try fewer words or clear the search."}</div>
      {results.slice(0, 8)}
      {results.length > 8 && <details key={query} className="reading-more">
        <summary><span>Show {results.length - 8} more {label}</span><span>Show fewer {label}</span></summary>
        {results.slice(8)}
      </details>}
    </div>
  );
}
