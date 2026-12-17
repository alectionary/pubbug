"use client";
import { studioLink } from "@/lib/assignment";
import { useState, useEffect, useMemo } from "react";
import { ArrowRight, Search, Shuffle, X } from "lucide-react";
import { Copy } from "./Submit";
import { normalizeIdentifier } from "@/lib/proof";
import type { board } from "@/lib/checks";

const topics = [
  ["Spectroscopy", /\b(xps|raman|xrd|spectr\w*)\b/i],
  ["Clinical trials", /\b(clinical|trial|trials|randomi[sz]ed|patients|nejm)\b/i],
  ["Batteries & catalysis", /batter(?:y|ies)|cataly|anode|cathode/i],
  ["Microscopy", /microscop|micrograph|fluorescen|immunostain/i],
] as const;

const PAGE_SIZE = 25;

export function Board({ rows }: { rows: ReturnType<typeof board> }) {
  const [group, select] = useState("All");
  const [query, search] = useState("");
  const [topic, setTopic] = useState("");
  const [first, toggle] = useState(false);
  const [ready, setReady] = useState(false);
  const [limit, setLimit] = useState(PAGE_SIZE);

  const categories = useMemo(
    () => ["All", ...new Set(rows.map((c) => c.group))],
    [rows],
  );
  const available = rows.some((c) => c.replies !== null);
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
      select(categories.find((g) => g === values.get("group")) || "All");
      setTopic(topics.find(([name]) => name === values.get("topic"))?.[0] || "");
      toggle(available && values.get("first") === "1");
      setReady(true);
    }
    restore();
    window.addEventListener("hashchange", restore);
    return () => window.removeEventListener("hashchange", restore);
  }, [categories, available]);

  useEffect(() => {
    if (ready && location.hash !== hash) {
      history.replaceState(history.state, "", location.pathname + location.search + hash);
    }
  }, [ready, hash]);

  function clear() {
    select("All");
    search("");
    setTopic("");
    toggle(false);
    setLimit(PAGE_SIZE);
  }

  const matcher = topics.find(([name]) => name === topic)?.[1];
  const terms = normalizeIdentifier(query).toLowerCase().split(/\s+/).filter(Boolean);
  const matches = rows.filter((c) => {
    if ((group !== "All" && group !== c.group) || (first && c.replies !== 0)) return false;
    const text = [
      c.question,
      c.title,
      c.doi,
      c.journal,
      c.location,
      "slug" in c ? c.slug : c.id,
    ]
      .join(" ")
      .toLowerCase();
    return (!matcher || matcher.test(text)) && terms.every((term) => text.includes(term));
  });

  const visible = matches.slice(0, limit);

  return (
    <section className="check-list">
      <div className="tracker-box" aria-label="Open verification checks">
        <div className="tracker-toolbar">
          <div className="tracker-toolbar-top">
            <div className="tracker-tabs" role="group" aria-label="Check category">
              {categories.map((g) => (
                <button
                  key={g}
                  type="button"
                  aria-pressed={g === group}
                  className={g === group ? "tracker-tab active" : "tracker-tab"}
                  onClick={() => {
                    select(g);
                    setLimit(PAGE_SIZE);
                  }}
                >
                  {g}
                </button>
              ))}
            </div>
            <div className="tracker-search">
              <Search size={15} aria-hidden="true" />
              <input
                type="search"
                aria-label="Search checks"
                placeholder="Search by topic, journal or DOI…"
                value={query}
                onChange={(e) => {
                  search(e.target.value);
                  setLimit(PAGE_SIZE);
                }}
              />
              {query && (
                <button
                  type="button"
                  className="tracker-search-clear"
                  aria-label="Clear search"
                  onClick={() => search("")}
                >
                  <X size={13} />
                </button>
              )}
            </div>
          </div>

          <div className="tracker-toolbar-bottom">
            <div className="tracker-summary" role="status">
              <strong>
                {matches.length} of {rows.length} checks
              </strong>
              {hash && (
                <>
                  <button type="button" className="tracker-clear" onClick={clear}>
                    Clear filters
                  </button>
                  <Copy
                    key={hash}
                    label="Copy link"
                    value={"https://pubbug.org/checks" + hash}
                  />
                </>
              )}
            </div>
            <div className="tracker-filters">
              <select
                aria-label="Research topic"
                value={topic}
                onChange={(e) => {
                  setTopic(e.target.value);
                  setLimit(PAGE_SIZE);
                }}
              >
                <option value="">All topics</option>
                {topics.map(([name]) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
              {available && (
                <label className="attest inline-attest">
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
                  className="run compact-btn"
                  onClick={() => {
                    const pick = matches[Math.floor(Math.random() * matches.length)];
                    if (pick) {
                      window.location.assign(
                        "/cases/" + ("slug" in pick ? pick.slug : pick.id),
                      );
                    }
                  }}
                >
                  <Shuffle size={13} aria-hidden="true" /> Pick one for me
                </button>
              )}
            </div>
          </div>
        </div>

        {!visible.length ? (
          <div className="tracker-empty">
            <p className="empty-note">
              No matching checks. Try a broader topic or clear the filters.
            </p>
          </div>
        ) : (
          <div className="tracker-list">
            {visible.map((c) => {
              const slug = "slug" in c ? c.slug : c.id;
              return (
                <article className="tracker-row check-row" key={c.url}>
                  <span className="tracker-dot dot-open" aria-hidden="true" />
                  <div className="tracker-main">
                    <h3>
                      <a href={"/cases/" + slug}>{c.question}</a>
                    </h3>
                    <div className="tracker-meta">
                      <span className="pill">{c.group}</span>
                      <span>{c.journal}</span>
                      <span aria-hidden="true">·</span>
                      <span>{c.location}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tracker-id">{c.doi}</span>
                      {c.replies !== null && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>
                            {c.replies} {c.unit}
                            {c.replies === 1 ? "" : "s"}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                  <a
                    className="run compact-btn tracker-control"
                    href={studioLink(slug)}
                  >
                    Studio
                  </a>
                  <ArrowRight size={15} className="tracker-chevron" aria-hidden="true" />
                </article>
              );
            })}
          </div>
        )}

        {visible.length < matches.length && (
          <div className="tracker-more">
            <button
              type="button"
              className="run"
              onClick={() => setLimit((n) => n + PAGE_SIZE)}
            >
              Show {Math.min(PAGE_SIZE, matches.length - visible.length)} more ({matches.length - visible.length} remaining)
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
