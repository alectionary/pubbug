"use client";
import { studioLink } from "@/lib/assignment";
import { useState, useEffect, useMemo } from "react";
import { Copy } from "./Submit";
import { normalizeIdentifier } from "@/lib/proof";
import type { board } from "@/lib/checks";

const topics = [
  ["Spectroscopy", /\b(xps|raman|xrd|spectr\w*)\b/i],
  ["Clinical trials", /\b(clinical|trial|trials|randomi[sz]ed|patients|nejm)\b/i],
  ["Batteries & catalysis", /batter(?:y|ies)|cataly|anode|cathode/i],
  ["Microscopy", /microscop|micrograph|fluorescen|immunostain/i],
] as const;

export function Board({ rows }: { rows: ReturnType<typeof board> }) {
  const [group, select] = useState("All");
  const [query, search] = useState("");
  const [topic, setTopic] = useState("");
  const [first, toggle] = useState(false);
  const [ready, setReady] = useState(false);
  const categories = useMemo(
    () => ["All", ...new Set(rows.map((c) => c.group))],
    [rows],
  );
  const available = rows.some(c => c.replies !== null);
  const params = new URLSearchParams();
  if (query.trim()) params.set("q", query.trim());
  if (group !== "All") params.set("group", group);
  if (topic) params.set("topic", topic);
  if (first) params.set("first", "1");
  const hash = params.size ? "#" + params.toString() : "";
  useEffect(() => {
    function restore() {
      const values = new URLSearchParams(location.hash.slice(1));
      search(values.get("q") || "");
      select(categories.find(g => g === values.get("group")) || "All");
      setTopic(topics.find(([name]) => name === values.get("topic"))?.[0] || "");
      toggle(available && values.get("first") === "1");
      setReady(true);
    }
    restore();
    window.addEventListener("hashchange", restore);
    return () => window.removeEventListener("hashchange", restore);
  }, [categories, available]);
  useEffect(() => {
    if (ready && location.hash !== hash) history.replaceState(history.state, "", location.pathname + location.search + hash);
  }, [ready, hash]);
  function clear() {
    select("All");
    search("");
    setTopic("");
    toggle(false);
  }
  const matcher = topics.find(([name]) => name === topic)?.[1];
  const terms = normalizeIdentifier(query).toLowerCase().split(/\s+/);
  const matches = rows.filter(c => {
    if (group !== "All" && group !== c.group || first && c.replies !== 0) return false;
    const text = [c.question, c.title, c.doi, c.journal, c.location, "slug" in c ? c.slug : c.id].join(" ").toLowerCase();
    return (!matcher || matcher.test(text)) && terms.every(term => text.includes(term));
  });
  return (
    <section className="check-list">
      <input
        type="search"
        aria-label="Search checks"
        placeholder="Search by topic, journal or DOI"
        value={query}
        onChange={(e) => search(e.target.value)}
      />
      <div className="filter-pills" role="group" aria-label="Check category">
        {categories.map((g) => (
          <button
            key={g}
            type="button"
            aria-pressed={g === group}
            className={"pill-btn" + (g === group ? " active" : "")}
            onClick={() => select(g)}
          >
            {g}
          </button>
        ))}
      </div>
      <div className="check-toolbar">
        <select aria-label="Research topic" value={topic} onChange={e => setTopic(e.target.value)}>
          <option value="">All topics</option>
          {topics.map(([name]) => <option key={name}>{name}</option>)}
        </select>
        {rows.some((c) => c.replies !== null) && (
          <label className="attest">
            <input
              type="checkbox"
              checked={first}
              onChange={(e) => toggle(e.target.checked)}
            />
            <span>No replies yet</span>
          </label>
        )}
        {!!matches.length && (
          <button
            type="button"
            className="run"
            onClick={() => {
              const pick = matches[Math.floor(Math.random() * matches.length)];
              if (pick) {
                window.location.assign(
                  "/cases/" + ("slug" in pick ? pick.slug : pick.id),
                );
              }
            }}
          >
            Pick one for me →
          </button>
        )}
      </div>
      <div className="check-summary">
        <strong role="status">{matches.length} of {rows.length} checks</strong>
        {hash && <>
          <button type="button" className="run" onClick={clear}>Clear filters</button>
          <Copy key={hash} label="Copy filtered link" value={"https://pubbug.org/checks" + hash} />
        </>}
      </div>
      {!matches.length && <p className="empty-note">No matching checks. Try a broader topic or clear the filters.</p>}
      {matches.map((c) => (
        <div className="check-row" key={c.url}>
          <div className="meta">
            <span className="pill">{c.group}</span>
            <span>{c.journal}</span>
            {c.replies !== null && (
              <span>
                · {c.replies} {c.unit}
                {c.replies === 1 ? "" : "s"}
              </span>
            )}
          </div>
          <h3>
            <a href={"/cases/" + ("slug" in c ? c.slug : c.id)}>{c.question} →</a>
          </h3>
          <small>
            {c.location} · {c.doi} ·{" "}
            <a href={studioLink("slug" in c ? c.slug : c.id)}>Audit in Studio →</a>
          </small>
        </div>
      ))}
    </section>
  );
}
