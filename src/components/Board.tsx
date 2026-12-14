"use client";
import { useState } from "react";
import type { board } from "@/lib/checks";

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
      <div className="filter-pills">
        {["All", ...new Set(rows.map((c) => c.group))].map((g) => (
          <button
            key={g}
            aria-pressed={g === group}
            className={"pill-btn" + (g === group ? " active" : "")}
            onClick={() => select(g)}
          >
            {g}
          </button>
        ))}
      </div>
      <div className="actions">
        <b>{matches.length} checks</b>
        {rows.some((c) => c.replies !== null) && (
          <label className="attest">
            <input
              type="checkbox"
              checked={first}
              onChange={(e) => toggle(e.target.checked)}
            />
            No replies yet
          </label>
        )}
        {!!matches.length && (
          <button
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
        <p>
          No matching checks. <a href="/checks">Clear filters</a>
        </p>
      )}
      {matches.map((c) => (
        <div className="check-row" key={c.url}>
          <div className="meta">
            <b>{c.group}</b> · {c.journal}
            {c.replies !== null && (
              <span>
                {" "}
                · {c.replies} {c.unit}
                {c.replies === 1 ? "" : "s"}
              </span>
            )}
          </div>
          <h3>
            <a href={c.url.replace("https://pubbug.org", "")}>{c.question} →</a>
          </h3>
          <small>
            {c.location} · {c.doi}
          </small>
        </div>
      ))}
    </section>
  );
}
