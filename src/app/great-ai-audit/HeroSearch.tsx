"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
} from "react";
import { Search, X } from "lucide-react";
import type { ReportResults } from "@/lib/report-engine";
import { directorySearch } from "../investigations/rechecks/directory-search";
import styles from "./audit.module.css";

export type HeroSearchProps = {
  totalPapers: number;
  totalSources: number;
  recheckedCount: number;
  multiSourceCount: number;
  version: string;
};

const numberFormatter = new Intl.NumberFormat("en");
const formatNumber = (value: number) => numberFormatter.format(value);

export function HeroSearch({
  totalPapers,
  totalSources,
  recheckedCount,
  multiSourceCount,
  version,
}: HeroSearchProps) {
  const [query, setQuery] = useState("");
  const [localReady, setLocalReady] = useState(false);
  const [searching, setSearching] = useState(false);
  const [failed, setFailed] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [results, setResults] = useState<ReportResults | null>(null);
  const [activeIndex, setActiveIndex] = useState(-1);

  const engineRef = useRef<ReturnType<typeof directorySearch> | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const sequenceRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const ensureEngine = useCallback(() => {
    if (engineRef.current) return engineRef.current;
    const instance = directorySearch(version, () => setLocalReady(true));
    engineRef.current = instance;
    return instance;
  }, [version]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current);
      engineRef.current?.close();
      engineRef.current = null;
    };
  }, []);

  const handleChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const next = event.currentTarget.value;
      setQuery(next);
      setDismissed(false);
      setActiveIndex(-1);

      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }

      const trimmed = next.trim();
      if (trimmed.length < 2) {
        sequenceRef.current += 1;
        setSearching(false);
        setFailed(false);
        setResults(null);
        return;
      }

      const engine = ensureEngine();
      const seq = ++sequenceRef.current;
      setSearching(true);
      setFailed(false);

      async function run() {
        const response = await engine.search(
          "?q=" + encodeURIComponent(trimmed),
          true,
        );
        if (seq !== sequenceRef.current) return;
        setSearching(false);
        if (response === null) {
          setFailed(true);
          return;
        }
        setResults(response);
        setActiveIndex(-1);
      }

      timerRef.current = setTimeout(
        () => {
          timerRef.current = null;
          void run();
        },
        localReady ? 35 : 110,
      );
    },
    [ensureEngine, localReady],
  );

  const previewItems = useMemo(
    () => (results !== null ? results.items.slice(0, 5) : []),
    [results],
  );

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key === "Escape") {
        if (timerRef.current !== null) {
          clearTimeout(timerRef.current);
          timerRef.current = null;
        }
        sequenceRef.current += 1;
        setSearching(false);
        setFailed(false);
        setResults(null);
        setActiveIndex(-1);
        setDismissed(true);
        return;
      }
      if (previewItems.length === 0 || dismissed) return;
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setActiveIndex((prev) =>
          prev < previewItems.length - 1 ? prev + 1 : 0,
        );
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        setActiveIndex((prev) =>
          prev > 0 ? prev - 1 : previewItems.length - 1,
        );
      } else if (event.key === "Enter" && activeIndex >= 0) {
        const chosen = previewItems[activeIndex];
        if (!chosen) return;
        event.preventDefault();
        window.location.assign(chosen.href);
      }
    },
    [activeIndex, dismissed, previewItems],
  );

  const handleClear = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    sequenceRef.current += 1;
    setQuery("");
    setSearching(false);
    setFailed(false);
    setResults(null);
    setActiveIndex(-1);
    setDismissed(false);
    inputRef.current?.focus();
  }, []);

  const trimmed = query.trim();
  const showLive =
    trimmed.length >= 2 &&
    !dismissed &&
    (searching || results !== null || failed);
  const fullSearchHref =
    "/investigations/rechecks?q=" + encodeURIComponent(trimmed) + "#directory";

  const statusText = (() => {
    if (searching && results === null) {
      return (
        "Searching " +
        formatNumber(totalPapers) +
        " papers across " +
        totalSources +
        " sources…"
      );
    }
    if (failed) {
      return "Live preview unavailable. Press Search for the full directory.";
    }
    if (results === null) return "";
    if (results.total === 0) {
      return (
        "No matching papers in the " +
        formatNumber(totalPapers) +
        "-paper directory"
      );
    }
    const base =
      results.total === 1
        ? "1 matching paper"
        : formatNumber(results.total) + " matching papers";
    return searching ? "Updating..." : base;
  })();

  return (
    <div
      className={styles.searchShell}
      data-index-ready={localReady ? "true" : undefined}
    >
      <form
        className={styles.searchForm}
        action="/investigations/rechecks"
        role="search"
      >
        <label htmlFor="audit-query" className={styles.searchLabel}>
          Check if a paper is in the audit directory
        </label>
        <div className={styles.searchRow}>
          <div className={styles.inputWrap}>
            <Search
              size={20}
              aria-hidden="true"
              className={styles.searchIcon}
            />
            <input
              ref={inputRef}
              id="audit-query"
              className={styles.searchInput}
              type="search"
              name="q"
              value={query}
              placeholder="DOI, PMID, title, author or journal"
              maxLength={300}
              autoComplete="off"
              spellCheck={false}
              onFocus={ensureEngine}
              onChange={handleChange}
              onKeyDown={handleKeyDown}
            />
            {query.length > 0 && (
              <button
                type="button"
                className={styles.clearInputBtn}
                aria-label="Clear search"
                onClick={handleClear}
              >
                <X size={16} aria-hidden="true" />
              </button>
            )}
          </div>
          <button type="submit" className={styles.searchSubmit}>
            Search
          </button>
        </div>
      </form>

      {showLive && (
        <div className={styles.livePanel}>
          <div
            className={styles.liveHeader}
            role="status"
            aria-live="polite"
          >
            <span className={styles.liveStatus}>{statusText}</span>
            <a className={styles.liveAllLink} href={fullSearchHref}>
              Open full search
            </a>
          </div>

          {previewItems.length > 0 && (
            <ul className={styles.liveList}>
              {previewItems.map((item, idx) => {
                const isActive = idx === activeIndex;
                const citation = [item.journal, item.year || ""]
                  .filter(Boolean)
                  .join(" · ");
                const primarySource =
                  item.sources > 1
                    ? String(item.sources) + " sources"
                    : (item.links[0]?.source ?? "1 source");
                const identifier = [
                  item.doi || item.id,
                  item.pmid && item.doi ? "PMID " + item.pmid : "",
                  item.pmcid && item.doi ? item.pmcid : "",
                ]
                  .filter(Boolean)
                  .join(" · ");

                return (
                  <li
                    key={item.id}
                    className={styles.liveItem}
                    data-active={isActive ? "true" : undefined}
                  >
                    <a
                      className={styles.liveItemLink}
                      href={item.href}
                      onMouseEnter={() => setActiveIndex(idx)}
                    >
                      <span className={styles.liveItemMain}>
                        <span className={styles.liveItemTitle}>
                          {item.title || item.id}
                        </span>
                        {citation && (
                          <span className={styles.liveItemCitation}>
                            {citation}
                          </span>
                        )}
                        <span className={styles.liveItemId}>{identifier}</span>
                      </span>
                      <span className={styles.liveItemBadges}>
                        <span className={styles.sourceTag}>
                          {primarySource}
                        </span>
                        {item.recheck && (
                          <span className={styles.recheckTag}>
                            PubBug rechecked
                          </span>
                        )}
                      </span>
                    </a>
                  </li>
                );
              })}
            </ul>
          )}

          {results !== null && results.items.length === 0 && (
            <p className={styles.liveEmpty}>
              No papers matched &quot;{trimmed}&quot; across {totalSources}{" "}
              audit sources. Try a DOI, PMID, author surname, or browse all{" "}
              {formatNumber(totalPapers)} papers.
            </p>
          )}
        </div>
      )}

      <div className={styles.quickBar}>
        <span className={styles.quickLabel}>Try:</span>
        <a
          className={styles.quickLink}
          href="/investigations/rechecks?q=PMC11718251"
        >
          PMC11718251 (wood)
        </a>
        <a
          className={styles.quickLink}
          href="/investigations/rechecks?rechecked=1"
        >
          {formatNumber(recheckedCount)} PubBug rechecks
        </a>
        <a
          className={styles.quickLink}
          href="/investigations/rechecks?multiple=1"
        >
          {formatNumber(multiSourceCount)} multi-source papers
        </a>
        <a
          className={styles.quickLink}
          href="/investigations/rechecks?topic=rng"
        >
          Random number matches
        </a>
        <a className={styles.quickLink} href="/investigations/rechecks">
          Browse all {formatNumber(totalPapers)} papers
        </a>
      </div>
    </div>
  );
}
