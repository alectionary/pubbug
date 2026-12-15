"use client";
import { studioLink } from "@/lib/assignment";
import { useState } from "react";
import type { board } from "@/lib/checks";

const quickTopics = [
  ["Nature", "nature"],
  ["Nature Comms", "nature communications"],
  ["XPS / Raman / XRD", "xps"],
  ["Clinical / Trials", "nejm"],
  ["Batteries & Catalysis", "battery"],
] as const;

export function Board({ rows }: { rows: ReturnType<typeof board> }) {
  const [group, select] = useState("All");
  const [query, search] = useState("");
  const [first, toggle] = useState(false);
  const matches = rows.filter(
    (c) =>
      (group === "All" || group === c.group) &&
      (!first || c.replies === 0) &&
      [c.question, c.title, c.doi, c.journal, c.location]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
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
        {["All", ...new Set(rows.map((c) => c.group))].map((g) => (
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
      <div className="filter-pills" role="group" aria-label="Quick field filter">
        {quickTopics.map(([label, term]) => {
          const active = query.trim().toLowerCase() === term;
          return (
            <button
              key={term}
              type="button"
              aria-pressed={active}
              className={"pill-btn" + (active ? " active" : "")}
              onClick={() => search(active ? "" : term)}
            >
              {label}
            </button>
          );
        })}
      </div>
      <div className="check-toolbar">
        <b>{matches.length} checks</b>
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
            onClick={() =>
              window.location.assign(
                matches[Math.floor(Math.random() * matches.length)].url.replace(
                  "https://pubbug.org",
                  "",
                ),
              )
            }
          >
            Pick one for me →
          </button>
        )}
      </div>
      {!matches.length && (
        <div className="empty-note">
          <p>
            No matching checks.{" "}
            <button
              type="button"
              className="run"
              onClick={() => {
                select("All");
                search("");
                toggle(false);
              }}
            >
              Clear filters
            </button>
          </p>
        </div>
      )}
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
            <a href={c.url.replace("https://pubbug.org", "")}>{c.question} →</a>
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
