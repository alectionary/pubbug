"use client";

import {
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent,
} from "react";
import {
  ArrowUpRight,
  Search,
  ArrowRight,
  ArrowLeft,
  Link2,
  SlidersHorizontal,
  Check,
  Download,
} from "lucide-react";
import type { ReportResults } from "@/lib/report-search";
import { directorySearch } from "./directory-search";
import styles from "./directory.module.css";

const path = "/investigations/rechecks";
const formatter = new Intl.NumberFormat("en");
const number = (value: number) => formatter.format(value);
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

function exportHref(
  filters: Filters,
  page: number,
  format: "json" | "ndjson" | "csv",
) {
  const params = new URLSearchParams(searchString(filters, page).slice(1));
  params.set("format", format);
  return "/api/v1/index?" + params.toString();
}

const Paper = memo(function Paper({
  item,
}: {
  item: ReportResults["items"][number];
}) {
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
});

const cleared: Filters = {
  q: "",
  source: "",
  excludeSource: "",
  topic: "",
  period: "",
  journal: "",
  sort: "best",
  rechecked: false,
  unrechecked: false,
  multiple: false,
  minSources: 0,
};

export function Directory({
  initial,
  version,
}: {
  initial: ReportResults;
  version: string;
}) {
  const [local, setLocal] = useState(false);
  const [results, setResults] = useState(initial);
  const [filters, setFilters] = useState(initial.filters);
  const [expanded, setExpanded] = useState(false);
  const [searching, setSearching] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [copied, setCopied] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const engine = useRef<ReturnType<typeof directorySearch> | null>(null);
  const sequence = useRef(0);
  const { counts, items, total, start, page, pages } = results;
  const reset = path + "#directory";
  const href = (n: number) =>
    path + searchString(results.filters, n) + "#directory";
  const filterCount = [
    filters.topic,
    filters.source,
    filters.excludeSource,
    filters.period,
    filters.journal,
    filters.multiple,
    filters.minSources >= 2,
    filters.rechecked,
    filters.unrechecked,
  ].filter(Boolean).length;
  const active = !!searchString({ ...filters, sort: "best" });

  const update = useCallback(function update(
    next: Filters,
    action: "change" | "type" | "navigate" | "restore" = "change",
    target = 1,
  ) {
    const current = ++sequence.current;
    setFilters(next);
    setBusy(true);
    setError(false);
    setCopied("");
    const qs = searchString(next, target);
    const loading = setTimeout(() => {
      if (current === sequence.current) setSearching(true);
    }, 140);
    const session = engine.current;
    async function run() {
      const data = await session?.search(qs, action === "type");
      clearTimeout(loading);
      if (current !== sequence.current || session !== engine.current) return;
      setBusy(false);
      setSearching(false);
      if (!data) return setError(true);
      const url = path + qs + "#directory";
      if (action === "navigate") {
        window.history.pushState(null, "", url);
        document.getElementById("directory")?.scrollIntoView();
        input.current?.focus({ preventScroll: true });
      } else if (action !== "restore") {
        window.history.replaceState(null, "", url);
      }
      setResults(data);
    }
    void run();
  }, []);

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
    engine.current = directorySearch(version, () => setLocal(true));
    function restore() {
      if (window.location.pathname !== path) return;
      const params = new URLSearchParams(location.search);
      const minSourcesParam = Number(params.get("minSources"));
      update(
        {
          q: params.get("q") || "",
          source: params.get("source") || "",
          excludeSource: params.get("excludeSource") || "",
          topic: params.get("topic") || "",
          period: params.get("period") || "",
          journal: params.get("journal") || "",
          sort: params.get("sort") || "best",
          rechecked: params.get("rechecked") === "1",
          unrechecked: params.get("unrechecked") === "1",
          multiple: params.get("multiple") === "1",
          minSources:
            Number.isFinite(minSourcesParam) && minSourcesParam >= 2
              ? Math.trunc(minSourcesParam)
              : 0,
        },
        "restore",
        Number(params.get("page")) || 1,
      );
    }
    window.addEventListener("popstate", restore);
    window.addEventListener("keydown", shortcut);
    return () => {
      window.removeEventListener("keydown", shortcut);
      window.removeEventListener("popstate", restore);
      engine.current?.close();
      engine.current = null;
    };
  }, [version, update]);

  function go(event: MouseEvent<HTMLAnchorElement>, next: Filters, target = 1) {
    if (
      event.button !== 0 ||
      event.altKey ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey
    )
      return;
    event.preventDefault();
    update(next, "navigate", target);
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
    <div className={styles.directory} data-local-search={local}>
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
              update({ ...filters, q: event.target.value }, "type")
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
            <select
              name="excludeSource"
              aria-label="Exclude source"
              value={filters.excludeSource}
              onChange={(event) =>
                update({ ...filters, excludeSource: event.target.value })
              }
            >
              <option value="">Exclude source</option>
              {results.sources.map((sourceName) => (
                <option key={sourceName} value={sourceName}>
                  Exclude: {sourceName}
                </option>
              ))}
            </select>
            <select
              name="minSources"
              aria-label="Minimum sources"
              value={filters.minSources >= 2 ? String(filters.minSources) : ""}
              onChange={(event) => {
                const parsed = Number(event.target.value);
                update({
                  ...filters,
                  minSources:
                    Number.isFinite(parsed) && parsed >= 2
                      ? Math.trunc(parsed)
                      : 0,
                });
              }}
            >
              <option value="">Any source count</option>
              <option value="2">2+ sources</option>
              <option value="3">3+ sources</option>
              <option value="4">4+ sources</option>
            </select>
            <input
              type="text"
              name="journal"
              className={styles.journalInput}
              aria-label="Filter by journal"
              placeholder="Filter by journal"
              value={filters.journal}
              maxLength={120}
              autoComplete="off"
              onChange={(event) =>
                update({ ...filters, journal: event.target.value }, "type")
              }
            />
            <div className={styles.filterChecks}>
              <label>
                <input
                  type="checkbox"
                  name="rechecked"
                  value="1"
                  checked={filters.rechecked}
                  onChange={(event) =>
                    update({
                      ...filters,
                      rechecked: event.target.checked,
                      unrechecked: event.target.checked
                        ? false
                        : filters.unrechecked,
                    })
                  }
                />
                PubBug rechecked <span>{number(counts.rechecked || 0)}</span>
              </label>
              <label>
                <input
                  type="checkbox"
                  name="unrechecked"
                  value="1"
                  checked={filters.unrechecked}
                  onChange={(event) =>
                    update({
                      ...filters,
                      unrechecked: event.target.checked,
                      rechecked: event.target.checked
                        ? false
                        : filters.rechecked,
                    })
                  }
                />
                Not yet rechecked <span>{number(counts.unrechecked || 0)}</span>
              </label>
              <label>
                <input
                  type="checkbox"
                  name="multiple"
                  value="1"
                  checked={filters.multiple}
                  onChange={(event) =>
                    update({ ...filters, multiple: event.target.checked })
                  }
                />
                Multiple sources <span>{number(counts.multiple || 0)}</span>
              </label>
            </div>
          </div>
          <div className={styles.sort}>
            {options("sort", "Sort papers", results.sorts)}
          </div>
        </div>
        <div className={styles.bar}>
          <div role="status" aria-atomic="true">
            {searching ? (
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
          {active && (
            <a href={reset} onClick={(event) => go(event, cleared)}>
              Clear all
            </a>
          )}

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
        <div className={styles.exportBar}>
          <div className={styles.exportGroup}>
            <span className={styles.exportLabel}>
              <Download size={14} aria-hidden /> Export slice:
            </span>
            <a
              className={styles.exportLink}
              href={exportHref(results.filters, page, "json")}
              download
            >
              JSON
            </a>
            <a
              className={styles.exportLink}
              href={exportHref(results.filters, page, "ndjson")}
              download
            >
              NDJSON
            </a>
            <a
              className={styles.exportLink}
              href={exportHref(results.filters, page, "csv")}
              download
            >
              CSV
            </a>
          </div>
          <a className={styles.auditorLink} href="/investigations/auditors">
            For AI auditors &amp; API →
          </a>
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
              {filters.q && filterCount > 0 && (
                <a
                  onClick={(event) => go(event, { ...cleared, q: filters.q })}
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
              <a href={reset} onClick={(event) => go(event, cleared)}>
                Browse all papers
              </a>
            </div>
          )}
          {pages > 1 && (
            <nav aria-label="Report pages" className={styles.pages}>
              {page > 1 && (
                <a
                  rel="prev"
                  onClick={(event) => go(event, results.filters, page - 1)}
                  href={href(page - 1)}
                >
                  <ArrowLeft size={16} aria-hidden /> Previous
                </a>
              )}
              <span>
                Page {number(page)} of {number(pages)}
              </span>
              {page < pages && (
                <a
                  rel="next"
                  onClick={(event) => go(event, results.filters, page + 1)}
                  href={href(page + 1)}
                >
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
