"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  Search,
  ArrowRight,
  ArrowLeft,
  Link2,
  SlidersHorizontal,
  Check,
} from "lucide-react";
import type { ReportResults } from "@/lib/report-search";
import styles from "./directory.module.css";

const path = "/investigations/rechecks";
const number = (n: number) => n.toLocaleString("en");
type Filters = ReportResults["filters"];

function searchString(filters: Filters, page = 1) {
  const values = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value && !(key === "sort" && value === "best"))
      values.set(key, value === true ? "1" : String(value));
  }
  if (page > 1) values.set("page", String(page));
  return values.size ? "?" + values : "";
}

function Paper({ item }: { item: ReportResults["items"][number] }) {
  const { title, id, href, authors, journal, year, links, recheck, total } =
    item;
  const groups = new Map<string, typeof links>();
  for (const link of links) {
    const group = groups.get(link.source);
    if (group) group.push(link);
    else groups.set(link.source, [link]);
  }
  const names = authors.split(", ");
  const citation = [
    journal,
    year || "",
    names.length > 3 ? names.slice(0, 2).join(", ") + " et al." : authors,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <li className={styles.paper}>
      <div>
        {citation && <div className={styles.citation}>{citation}</div>}
        <h3>
          <a href={href}>{title || id}</a>
        </h3>
        {title && (
          <div className={styles.identifier}>
            {item.doi || id}
            {item.pmid && item.doi && " · PMID " + item.pmid}
          </div>
        )}
        {recheck && (
          <a
            className={styles.recheck}
            href={recheck.url.replace(
              "https://pubbug.org/investigations/rechecks#",
              "#",
            )}
          >
            <strong>PubBug recheck</strong> {recheck.title}{" "}
            <ArrowRight size={15} aria-hidden />
          </a>
        )}
      </div>
      <div className={styles.links}>
        {Array.from(groups, ([source, group]) => {
          const reports = group.map(({ url, detail }, i) => (
            <a key={url + detail} href={url}>
              <span>
                {group.length === 1 ? source : detail || "Report " + (i + 1)}{" "}
                <ArrowUpRight size={14} aria-hidden />
              </span>
              {group.length === 1 && detail && <small>{detail}</small>}
            </a>
          ));
          return group.length === 1 ? (
            reports
          ) : (
            <details key={source}>
              <summary>
                {source} · {group.length} reports
              </summary>
              {reports}
            </details>
          );
        })}
        {links.length < total && <a href={href}>All {total} reports →</a>}
      </div>
    </li>
  );
}

export function Directory({ initial }: { initial: ReportResults }) {
  const [results, setResults] = useState(initial);
  const [filters, setFilters] = useState(initial.filters);
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [copied, setCopied] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const request = useRef<AbortController | null>(null);
  const { counts, items, total, start, page, pages } = results;
  const reset = path + "#directory";
  const href = (n: number) =>
    path + searchString(results.filters, n) + "#directory";
  const filterCount = [
    filters.topic,
    filters.source,
    filters.period,
    filters.multiple,
    filters.rechecked,
  ].filter(Boolean).length;
  const active = !!searchString({ ...filters, sort: "best" });

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (
        event.key !== "/" ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        (event.target instanceof HTMLElement &&
          event.target.closest("input,textarea,select,[contenteditable]"))
      )
        return;
      event.preventDefault();
      input.current?.focus();
      input.current?.select();
    }
    window.addEventListener("keydown", shortcut);
    return () => {
      window.removeEventListener("keydown", shortcut);
      if (timer.current) clearTimeout(timer.current);
      request.current?.abort();
    };
  }, []);

  function update(next: Filters, delay = 0) {
    setFilters(next);
    setBusy(true);
    setError(false);
    setCopied("");
    request.current?.abort();
    if (timer.current) clearTimeout(timer.current);
    const controller = new AbortController();
    request.current = controller;
    async function refresh() {
      try {
        const qs = searchString(next);
        const response = await fetch("/api/report-search" + qs, {
          signal: controller.signal,
        });
        if (!response.ok) throw new Error();
        const data = (await response.json()) as ReportResults;
        if (controller.signal.aborted) return;
        window.history.replaceState(null, "", path + qs + "#directory");
        setResults(data);
      } catch {
        if (!controller.signal.aborted) setError(true);
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    }
    timer.current = setTimeout(() => {
      void refresh();
    }, delay);
  }
  function options(
    key: "source" | "topic" | "period" | "sort",
    label: string,
    choices: Record<string, string>,
  ) {
    return (
      <select
        name={key}
        aria-label={label}
        value={filters[key]}
        onChange={(event) => update({ ...filters, [key]: event.target.value })}
      >
        {key !== "sort" && <option value="">{label}</option>}
        {Object.entries(choices).map(([value, name]) => (
          <option key={value} value={value}>
            {name}
            {key !== "sort" && " (" + number(counts[value] || 0) + ")"}
          </option>
        ))}
      </select>
    );
  }
  return (
    <div className={styles.directory}>
      <form
        action={reset}
        role="search"
        aria-label="Research paper audits"
        onSubmit={(event) => {
          if (error) return;
          event.preventDefault();
          update(filters);
        }}
      >
        <div className={styles.search}>
          <Search aria-hidden size={23} />
          <input
            ref={input}
            name="q"
            aria-label="Title, author, journal, DOI, PMID or report number"
            placeholder="Title, author or DOI"
            value={filters.q}
            type="search"
            maxLength={300}
            autoComplete="off"
            onChange={(event) =>
              update({ ...filters, q: event.target.value }, 220)
            }
          />
          <kbd aria-hidden>/</kbd>
          <button type="submit">Search</button>
        </div>
        <div className={styles.controls}>
          <button
            type="button"
            className={styles.toggle}
            aria-expanded={expanded}
            aria-controls="report-filters"
            onClick={() => setExpanded(!expanded)}
          >
            <SlidersHorizontal size={16} aria-hidden /> Filters
            {filterCount ? " (" + filterCount + ")" : ""}
          </button>
          <div
            className={styles.filters}
            id="report-filters"
            data-open={expanded}
          >
            {options(
              "source",
              "All sources",
              Object.fromEntries(results.sources.map((s) => [s, s])),
            )}
            {options("topic", "All topics", results.topics)}
            {options("period", "All years", results.periods)}
            {(["rechecked", "multiple"] as const).map((key) => (
              <label key={key}>
                <input
                  type="checkbox"
                  name={key}
                  value="1"
                  checked={filters[key]}
                  onChange={(event) =>
                    update({ ...filters, [key]: event.target.checked })
                  }
                />
                {key === "rechecked" ? "PubBug rechecked" : "Multiple sources"}{" "}
                <span>{number(counts[key] || 0)}</span>
              </label>
            ))}
          </div>
          <div className={styles.sort}>
            {options("sort", "Sort papers", results.sorts)}
          </div>
        </div>
        <div className={styles.bar}>
          <div role="status" aria-atomic="true">
            {busy ? (
              "Searching…"
            ) : error ? (
              "Search interrupted"
            ) : (
              <>
                <strong>
                  {number(total)} {total === 1 ? "paper" : "papers"}
                </strong>
                {pages > 1 && (
                  <span>
                    {" "}
                    · {number(start + 1)}–{number(start + items.length)}
                  </span>
                )}
              </>
            )}
          </div>
          {active && <a href={reset}>Clear all</a>}

          <button
            type="button"
            className={styles.copy}
            disabled={busy || error}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(
                  new URL(href(page), window.location.origin).href,
                );
                setCopied("Copied");
              } catch {
                setCopied("Copy from address bar");
              }
            }}
          >
            {copied === "Copied" ? (
              <Check size={16} aria-hidden />
            ) : (
              <Link2 size={16} aria-hidden />
            )}
            <span aria-live="polite">{copied || "Copy link"}</span>
          </button>
        </div>
      </form>
      {error ? (
        <p role="alert">
          Live results are unavailable.{" "}
          <a href={path + searchString(filters) + "#directory"}>
            Load this search as a page
          </a>
        </p>
      ) : (
        <div aria-busy={busy}>
          {items.length ? (
            <>
              {" "}
              <h2 className="sr-only">Matching papers</h2>
              <ol start={start + 1} className={styles.list}>
                {items.map((item) => (
                  <Paper item={item} key={item.id} />
                ))}
              </ol>
            </>
          ) : (
            <div className={styles.empty}>
              <h2>No papers match this search</h2>
              <p>
                Try a shorter title or paste the DOI. Some papers only have
                identifiers.
              </p>
              {filters.q &&
                (filters.source ||
                  filters.topic ||
                  filters.period ||
                  filters.multiple ||
                  filters.rechecked) && (
                  <a
                    href={
                      path +
                      "?q=" +
                      encodeURIComponent(filters.q) +
                      "#directory"
                    }
                  >
                    Search without filters
                  </a>
                )}
              <a href={reset}>Browse all papers</a>
            </div>
          )}
          {pages > 1 && (
            <nav aria-label="Report pages" className={styles.pages}>
              {page > 1 && (
                <a rel="prev" href={href(page - 1)}>
                  <ArrowLeft size={16} aria-hidden /> Previous
                </a>
              )}
              <span>
                Page {number(page)} of {number(pages)}
              </span>
              {page < pages && (
                <a rel="next" href={href(page + 1)}>
                  Next <ArrowRight size={16} aria-hidden />
                </a>
              )}
            </nav>
          )}
        </div>
      )}
    </div>
  );
}
