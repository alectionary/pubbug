"use client";
import { useEffect, useMemo, useState } from "react";
import { Search, X } from "lucide-react";
import {
  FINDING_TYPES,
  findingTypeMeta,
  isFindingTypeId,
  type FindingObservation,
  type FindingTypeId,
} from "@/lib/domain/finding-types";
import recordStyles from "./PaperRecord.module.css";
import styles from "./ObservationsExplorer.module.css";

function matchesQuery(text: string, query: string): boolean {
  const haystack = text.toLowerCase();
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .every((word) => haystack.includes(word));
}

export function ObservationsExplorer({
  items,
  initialType,
  initialQuery = "",
}: {
  items: FindingObservation[];
  initialType?: string | undefined;
  initialQuery?: string | undefined;
}) {
  const [findingType, setFindingType] = useState<"all" | FindingTypeId>(() =>
    isFindingTypeId(initialType) ? initialType : "all",
  );
  const [query, setQuery] = useState(initialQuery);
  const [limit, setLimit] = useState(40);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      const params = new URLSearchParams(window.location.search);
      const t = params.get("type");
      const q = params.get("q");
      if (isFindingTypeId(t)) setFindingType(t);
      if (q) setQuery(q);
      setReady(true);
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!ready) return;
    const url = new URL(location.href);
    if (findingType === "all") url.searchParams.delete("type");
    else url.searchParams.set("type", findingType);
    if (query.trim()) url.searchParams.set("q", query.trim());
    else url.searchParams.delete("q");
    url.searchParams.delete("page");
    if (location.href !== url.href) history.replaceState(history.state, "", url);
  }, [ready, findingType, query]);

  const queryMatched = useMemo(() => {
    if (!query.trim()) return items;
    return items.filter((item) =>
      matchesQuery(
        [
          item.searchText,
          item.kindLabel,
          item.findingTypes.map((id) => findingTypeMeta(id).label).join(" "),
        ].join(" "),
        query,
      ),
    );
  }, [items, query]);

  const availableTypes = useMemo(
    () =>
      FINDING_TYPES.filter((meta) =>
        items.some((item) => item.findingTypes.includes(meta.id)),
      ),
    [items],
  );

  const visible = useMemo(
    () =>
      findingType === "all"
        ? queryMatched
        : queryMatched.filter((item) => item.findingTypes.includes(findingType)),
    [queryMatched, findingType],
  );

  const activeMeta = findingType === "all" ? null : findingTypeMeta(findingType);
  const hasFilters = findingType !== "all" || Boolean(query.trim());

  return (
    <>
      <div className={styles.toolbar}>
        <div
          className={styles.chips}
          role="group"
          aria-label="Filter observations by finding type"
        >
          <button
            type="button"
            aria-pressed={findingType === "all"}
            className={styles.chip}
            onClick={() => {
              setFindingType("all");
              setLimit(40);
            }}
          >
            <span>All observations</span>
            <span className={styles.count}>{queryMatched.length}</span>
          </button>
          {availableTypes.map((meta) => {
            const count = queryMatched.filter((item) =>
              item.findingTypes.includes(meta.id),
            ).length;
            return (
              <button
                key={meta.id}
                type="button"
                title={meta.description}
                aria-pressed={findingType === meta.id}
                className={styles.chip}
                onClick={() => {
                  setFindingType(findingType === meta.id ? "all" : meta.id);
                  setLimit(40);
                }}
              >
                <span>{meta.label}</span>
                <span className={styles.count}>{count}</span>
              </button>
            );
          })}
        </div>

        <div className={styles.searchRow}>
          <div className={styles.searchBox}>
            <Search size={15} aria-hidden="true" />
            <input
              type="search"
              aria-label="Search observations"
              placeholder="Title, journal, DOI, seed 42, RAND or odds ratio"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setLimit(40);
              }}
            />
            {query && (
              <button
                type="button"
                className={styles.clearInput}
                aria-label="Clear search"
                onClick={() => setQuery("")}
              >
                <X size={14} aria-hidden="true" />
              </button>
            )}
          </div>
          <div className={styles.metaRow} role="status">
            <span>
              {Math.min(limit, visible.length)} of {visible.length}{" "}
              {visible.length === 1 ? "record" : "records"}
            </span>
            {hasFilters && (
              <button
                type="button"
                className={styles.clearBtn}
                onClick={() => {
                  setFindingType("all");
                  setQuery("");
                  setLimit(40);
                }}
              >
                Clear filters
              </button>
            )}
            <a href={activeMeta ? "/cases?type=" + activeMeta.id : "/cases"}>
              Browse all cases
            </a>
          </div>
        </div>

        {activeMeta && (
          <p className={styles.note}>
            <strong>{activeMeta.label}:</strong> {activeMeta.description}
          </p>
        )}
      </div>

      {visible.length === 0 ? (
        <p className={styles.empty}>
          No observations match these filters.{" "}
          <button
            type="button"
            className={styles.clearBtn}
            onClick={() => {
              setFindingType("all");
              setQuery("");
            }}
          >
            Reset filters
          </button>
        </p>
      ) : (
        visible.slice(0, limit).map((item) => (
          <article key={item.id} className={recordStyles.case}>
            <div className={recordStyles.byline}>
              <span>
                {item.journal}
                {item.year > 0 ? ` · ${item.year}` : ""}
              </span>
              <span>{item.kindLabel}</span>
              {item.priorWork && item.priorWork.length > 0 && (
                <span>Earlier work by {item.priorWork.join(" and ")}</span>
              )}
            </div>
            <h2 className={recordStyles.sectionTitle}>
              <a href={item.path}>{item.title}</a>
            </h2>
            <p>{item.lead}</p>
            <div className={recordStyles.caseFoot}>
              <a href={item.path}>
                {item.kind === "blacklight-replay"
                  ? "Read replay"
                  : item.noteCount === 1
                    ? "See calculation"
                    : "See all " + item.noteCount + " observations"}
              </a>
              <span>{item.doi}</span>
            </div>
          </article>
        ))
      )}

      {visible.length > limit && (
        <div className={styles.moreWrap}>
          <button
            type="button"
            className="run"
            onClick={() => setLimit(limit + 40)}
          >
            Show {Math.min(40, visible.length - limit)} more observations
          </button>
        </div>
      )}
    </>
  );
}
