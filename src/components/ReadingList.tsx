"use client";

import { Children, useEffect, useRef, useState, type ReactNode } from "react";

export function ReadingList({ label, terms, anchors, children }: {
  label: string;
  terms: string[];
  anchors?: string[];
  children: ReactNode;
}) {
  const [query, setQuery] = useState("");
  const [offset, setOffset] = useState(0);
  const position = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!anchors) return;
    let frame = 0;
    function followAnchor() {
      const id = location.hash.slice(1);
      const index = anchors?.indexOf(id) ?? -1;
      if (index < 0) return;
      setQuery("");
      setOffset(index - index % 8);
      frame = requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView());
    }
    followAnchor();
    window.addEventListener("hashchange", followAnchor);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("hashchange", followAnchor);
    };
  }, [anchors]);
  const items = Children.toArray(children);
  if (items.length <= 8 || items.length !== terms.length) return children;
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const results = items.filter((_, index) => {
    const text = (terms[index] ?? "").toLowerCase();
    return words.every(word => text.includes(word));
  });
  const start = offset < results.length ? offset : 0;
  const end = Math.min(start + 8, results.length);
  function move(next: number) {
    setOffset(next);
    position.current?.focus({ preventScroll: true });
    position.current?.scrollIntoView({ block: "start" });
  }
  return (
    <div className="reading-list">
      <div className="reading-search">
        <input ref={input} type="search" aria-label={"Search " + label} placeholder={"Search " + label}
          value={query} onChange={event => { setOffset(0); setQuery(event.target.value); }} />
        {query && <button className="run" type="button" onClick={() => {
          setOffset(0);
          setQuery("");
          input.current?.focus();
        }}>Clear search</button>}
      </div>
      <div role="status" ref={position} tabIndex={-1}>{results.length ? `${start + 1}–${end} of ${results.length} ${label}` : "No matches. Try fewer words or clear the search."}</div>
      {results.slice(start, end)}
      <noscript>{items.slice(8)}</noscript>
      {results.length > 8 && (
        <div className="reading-pagination" role="group" aria-label={label + " pages"}>
          <button type="button" className="run" disabled={!start} onClick={() => move(start - 8)}>Previous</button>
          <span>{Math.floor(start / 8) + 1} of {Math.ceil(results.length / 8)}</span>
          <button type="button" className="run" disabled={end === results.length} onClick={() => move(end)}>Next</button>
        </div>
      )}
    </div>
  );
}
