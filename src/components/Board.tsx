"use client";
import { paperLink } from "@/lib/community-meta";
import { studioLink } from "@/lib/assignment";
import { useState, useEffect, useMemo } from "react";
import { Search, Shuffle, X } from "lucide-react";
import { Copy } from "@/components/CopyButton";
import {
  compareImpact,
  DOMAIN_RISK_LABELS,
  formatCitationsShort,
  IMPACT_TIER_LABELS,
  impactPillClass,
  matchesImpactFilter,
  type CaseImpactSummary,
  type ImpactFilter,
} from "@/lib/impact";
import { normalizeIdentifier } from "@/lib/proof-meta";

export type BoardRow = {
  url: string;
  slug: string;
  question: string;
  title: string;
  doi: string;
  journal: string;
  location: string;
  group: string;
  replies: number | null;
  unit: string;
  impact: CaseImpactSummary;
};

const topics = [
  ["Spectroscopy", /\b(xps|raman|xrd|spectr\w*)\b/i],
  ["Clinical trials", /\b(clinical|trial|trials|randomi[sz]ed|patients|nejm)\b/i],
  ["Batteries & catalysis", /batter(?:y|ies)|cataly|anode|cathode/i],
  ["Microscopy", /microscop|micrograph|fluorescen|immunostain/i],
] as const;

const PAGE_SIZE = 25;

const SR_ONLY_STYLE: React.CSSProperties = {
  position: "absolute",
  width: 1,
  height: 1,
  padding: 0,
  margin: -1,
  overflow: "hidden",
  clipPath: "inset(50%)",
  whiteSpace: "nowrap",
  border: 0,
};

export function Board({ rows }: { rows: BoardRow[] }) {
  const [group, select] = useState("All");
  const [impact, setImpact] = useState<ImpactFilter>("all");
  const [sortBy, setSortBy] = useState<"impact-open" | "impact" | "citations" | "replies">("impact-open");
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
  if (impact !== "all") params.set("impact", impact);
  if (sortBy !== "impact-open") params.set("sort", sortBy);
  if (topic) params.set("topic", topic);
  if (first) params.set("first", "1");
  const hash = params.size ? "#" + params.toString() : "";

  useEffect(() => {
    function restore() {
      const values = new URLSearchParams(window.location.hash.slice(1));
      search(values.get("q") || "");
      select(categories.find((g) => g === values.get("group")) || "All");
      const rawImpact = values.get("impact");
      setImpact(
        rawImpact === "high" ||
          rawImpact === "major" ||
          rawImpact === "bounded" ||
          rawImpact === "core"
          ? rawImpact
          : "all",
      );
      const rawSort = values.get("sort");
      setSortBy(
        rawSort === "impact" || rawSort === "citations" || rawSort === "replies"
          ? rawSort
          : "impact-open",
      );
      setTopic(topics.find(([name]) => name === values.get("topic"))?.[0] || "");
      toggle(available && values.get("first") === "1");
      setReady(true);
    }
    restore();
    window.addEventListener("hashchange", restore);
    return () => window.removeEventListener("hashchange", restore);
  }, [categories, available]);

  useEffect(() => {
    if (ready && window.location.hash !== hash) {
      window.history.replaceState(
        window.history.state,
        "",
        window.location.pathname + window.location.search + hash,
      );
    }
  }, [ready, hash]);

  function clear() {
    select("All");
    setImpact("all");
    setSortBy("impact-open");
    search("");
    setTopic("");
    toggle(false);
    setLimit(PAGE_SIZE);
  }

  const matcher = topics.find(([name]) => name === topic)?.[1];
  const terms = normalizeIdentifier(query).toLowerCase().split(/\s+/).filter(Boolean);
  const matches = rows
    .filter((c) => {
      if ((group !== "All" && group !== c.group) || (first && c.replies !== 0)) return false;
      if (!matchesImpactFilter(c.impact, impact)) return false;
      const text = [
        c.question,
        c.title,
        c.doi,
        c.journal,
        c.location,
        IMPACT_TIER_LABELS[c.impact.impactTier],
        DOMAIN_RISK_LABELS[c.impact.domainRisk],
        c.slug,
      ]
        .join(" ")
        .toLowerCase();
      return (!matcher || matcher.test(text)) && terms.every((term) => text.includes(term));
    })
    .toSorted((a, b) => {
      if (sortBy === "impact") return compareImpact(a.impact, b.impact);
      if (sortBy === "citations") {
        return (
          (b.impact.totalCitations ?? -1) - (a.impact.totalCitations ?? -1) ||
          compareImpact(a.impact, b.impact)
        );
      }
      if (sortBy === "replies") {
        return (a.replies ?? 0) - (b.replies ?? 0) || compareImpact(a.impact, b.impact);
      }
      return (
        Number((a.replies ?? 0) > 0) - Number((b.replies ?? 0) > 0) ||
        compareImpact(a.impact, b.impact) ||
        (a.replies ?? 0) - (b.replies ?? 0)
      );
    });

  const visible = matches.slice(0, limit);

  return (
    <section className="check-list" aria-labelledby="open-checks-heading">
      <h2 id="open-checks-heading" style={SR_ONLY_STYLE}>
        Open verification checks
      </h2>
      <div className="tracker-box">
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
                placeholder="Topic, journal or DOI"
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
                  <X size={13} aria-hidden="true" />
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
            <details className="reading-filters">
              <summary>
                Filters and sort
                {[
                  impact !== "all" &&
                    (impact === "core" ? "Core claim overturned" : impact + " impact"),
                  topic,
                  sortBy !== "impact-open" &&
                    {
                      impact: "Biggest impact",
                      citations: "Most cited",
                      replies: "Fewest replies",
                    }[sortBy],
                  first && "No replies yet",
                ]
                  .filter(Boolean)
                  .map((value) => (
                    <span key={String(value)}>{value}</span>
                  ))}
              </summary>
              <div className="tracker-filters">
                <select
                  aria-label="Filter by impact"
                  value={impact}
                  onChange={(e) => {
                    setImpact(e.target.value as ImpactFilter);
                    setLimit(PAGE_SIZE);
                  }}
                >
                  <option value="all">All impact</option>
                  <option value="high">High impact</option>
                  <option value="major">Major impact</option>
                  <option value="bounded">Bounded impact</option>
                  <option value="core">Core claim overturned</option>
                </select>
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
                <select
                  aria-label="Sort checks"
                  value={sortBy}
                  onChange={(e) => {
                    setSortBy(
                      e.target.value as "impact-open" | "impact" | "citations" | "replies",
                    );
                    setLimit(PAGE_SIZE);
                  }}
                >
                  <option value="impact-open">Highest impact needing review</option>
                  <option value="impact">Biggest impact</option>
                  <option value="citations">Most cited</option>
                  <option value="replies">Fewest replies</option>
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
                        window.location.assign("/cases/" + pick.slug);
                      }
                    }}
                  >
                    <Shuffle size={13} aria-hidden="true" /> Pick one for me
                  </button>
                )}
              </div>
            </details>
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
            {visible.map((c) => (
              <article className="tracker-row check-row" key={c.url}>
                <span className="tracker-dot dot-open" aria-hidden="true" />
                <div className="tracker-main">
                  <h3>
                    <a href={"/cases/" + c.slug}>{c.question}</a>
                  </h3>
                  {c.doi && (
                    <a className="case-source-link" href={paperLink(c.doi)}>
                      {c.title || c.doi}
                    </a>
                  )}
                  <div className="tracker-meta">
                    <span className={impactPillClass(c.impact.impactTier)}>
                      {IMPACT_TIER_LABELS[c.impact.impactTier]}
                    </span>
                    <span className="pill">{c.group}</span>
                    {c.impact.totalCitations !== null && (
                      <span>
                        {formatCitationsShort(
                          c.impact.totalCitations,
                          c.impact.citationsPerYear,
                        )}
                      </span>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>{DOMAIN_RISK_LABELS[c.impact.domainRisk]}</span>
                    <span aria-hidden="true">·</span>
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
                <a className="run compact-btn tracker-control" href={studioLink(c.slug)}>
                  Open in Studio
                </a>
              </article>
            ))}
          </div>
        )}

        {visible.length < matches.length && (
          <div className="tracker-more">
            <button
              type="button"
              className="run"
              onClick={() => setLimit((n) => n + PAGE_SIZE)}
            >
              Show {Math.min(PAGE_SIZE, matches.length - visible.length)} more (
              {matches.length - visible.length} remaining)
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
