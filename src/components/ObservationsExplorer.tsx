"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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

function observationHaystack(item: FindingObservation): string {
  return [
    item.id,
    item.title,
    item.lead,
    item.doi,
    item.pmcid ?? "",
    item.pmid ? "pmid:" + item.pmid : "",
    item.journal,
    item.year > 0 ? String(item.year) : "",
    item.kindLabel,
    item.searchText,
    ...(item.priorWork ?? []),
    ...item.findingTypes.map((id) => {
      const meta = findingTypeMeta(id);
      return `${meta.label} ${meta.searchHints}`;
    }),
  ].join(" ");
}

function matchesQuery(text: string, query: string): boolean {
  const haystack = text.toLowerCase();
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => haystack.includes(word));
}

const PAGE_SIZE = 40;

export function ObservationsExplorer({
  items,
  initialType,
  initialQuery = "",
  totalCount,
  initialAllCount,
  filteredTotalCount,
  initialTypeCounts,
  availableTypeIds,
  lazySource,
}: {
  items: FindingObservation[];
  initialType?: string | undefined;
  initialQuery?: string | undefined;
  totalCount?: number | undefined;
  initialAllCount?: number | undefined;
  filteredTotalCount?: number | undefined;
  initialTypeCounts?: Partial<Record<FindingTypeId, number>> | undefined;
  availableTypeIds?: readonly FindingTypeId[] | undefined;
  lazySource?: string | undefined;
}) {
  const initialFindingType: "all" | FindingTypeId = isFindingTypeId(initialType)
    ? initialType
    : "all";
  const needsLazy = Boolean(
    lazySource &&
      ((typeof totalCount === "number" && totalCount > items.length) ||
        initialFindingType !== "all" ||
        Boolean(initialQuery.trim())),
  );
  const [loadedItems, setLoadedItems] = useState<FindingObservation[] | null>(
    needsLazy ? null : items,
  );
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const fetchRef = useRef<Promise<void> | null>(null);

  const [findingType, setFindingType] = useState<"all" | FindingTypeId>(initialFindingType);
  const [query, setQuery] = useState(initialQuery);
  const [limit, setLimit] = useState(PAGE_SIZE);

  const ensureLoaded = useCallback(() => {
    if (!lazySource || loadedItems !== null || fetchRef.current) return;
    setLoadError(false);
    setLoading(true);
    fetchRef.current = (async () => {
      try {
        const res = await fetch(lazySource);
        if (!res.ok) {
          setLoadError(true);
          return;
        }
        const data = (await res.json()) as { observations?: FindingObservation[] };
        if (Array.isArray(data.observations)) {
          setLoadedItems(data.observations);
          setLoadError(false);
        } else {
          setLoadError(true);
        }
      } catch {
        setLoadError(true);
      } finally {
        setLoading(false);
        fetchRef.current = null;
      }
    })();
  }, [lazySource, loadedItems]);

  const didMountRef = useRef(false);
  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }
    const url = new URL(window.location.href);
    if (findingType === "all") url.searchParams.delete("type");
    else url.searchParams.set("type", findingType);
    if (query.trim()) url.searchParams.set("q", query.trim());
    else url.searchParams.delete("q");
    url.searchParams.delete("page");
    if (window.location.href !== url.href) {
      window.history.replaceState(window.history.state, "", url);
    }
  }, [findingType, query]);

  const effectiveItems = loadedItems ?? items;
  const matchesInitialView =
    loadedItems === null &&
    findingType === initialFindingType &&
    query.trim() === initialQuery.trim();
  const canFilterLocallyFromInitialSlice =
    loadedItems === null &&
    findingType === initialFindingType &&
    !initialQuery.trim() &&
    typeof filteredTotalCount === "number" &&
    filteredTotalCount <= items.length;
  const needsRemoteNow =
    loadedItems === null &&
    ((!matchesInitialView && !canFilterLocallyFromInitialSlice) || limit > items.length);

  useEffect(() => {
    if (needsRemoteNow && !loadError) {
      ensureLoaded();
    }
  }, [needsRemoteNow, loadError, ensureLoaded]);

  const queryMatched = useMemo(() => {
    if (!query.trim()) return effectiveItems;
    return effectiveItems.filter((item) => matchesQuery(observationHaystack(item), query));
  }, [effectiveItems, query]);

  const availableTypes = useMemo(() => {
    if (loadedItems === null && availableTypeIds) {
      return FINDING_TYPES.filter((meta) => availableTypeIds.includes(meta.id));
    }
    return FINDING_TYPES.filter((meta) =>
      effectiveItems.some((item) => item.findingTypes.includes(meta.id)),
    );
  }, [loadedItems, availableTypeIds, effectiveItems]);

  const visible = useMemo(
    () =>
      findingType === "all"
        ? queryMatched
        : queryMatched.filter((item) => item.findingTypes.includes(findingType)),
    [queryMatched, findingType],
  );

  const displayAllCount =
    matchesInitialView && typeof initialAllCount === "number"
      ? initialAllCount
      : queryMatched.length;
  const displayVisibleTotal =
    matchesInitialView && typeof filteredTotalCount === "number"
      ? filteredTotalCount
      : visible.length;

  const activeMeta = findingType === "all" ? null : findingTypeMeta(findingType);
  const hasFilters = findingType !== "all" || Boolean(query.trim());

  return (
    <>
      <div className={styles.toolbar} onMouseEnter={ensureLoaded} onFocus={ensureLoaded}>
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
              ensureLoaded();
              setFindingType("all");
              setLimit(PAGE_SIZE);
            }}
          >
            <span>All observations</span>
            <span className={styles.count}>{displayAllCount}</span>
          </button>
          {availableTypes.map((meta) => {
            const count =
              matchesInitialView && initialTypeCounts
                ? (initialTypeCounts[meta.id] ?? 0)
                : queryMatched.filter((item) => item.findingTypes.includes(meta.id)).length;
            return (
              <button
                key={meta.id}
                type="button"
                title={meta.description}
                aria-pressed={findingType === meta.id}
                className={styles.chip}
                onClick={() => {
                  ensureLoaded();
                  setFindingType(findingType === meta.id ? "all" : meta.id);
                  setLimit(PAGE_SIZE);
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
                if (e.target.value.trim()) ensureLoaded();
                setQuery(e.target.value);
                setLimit(PAGE_SIZE);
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
              {needsRemoteNow && loading
                ? "Loading observations…"
                : `${Math.min(limit, displayVisibleTotal)} of ${displayVisibleTotal} ${
                    displayVisibleTotal === 1 ? "record" : "records"
                  }`}
            </span>
            {hasFilters && (
              <button
                type="button"
                className={styles.clearBtn}
                onClick={() => {
                  ensureLoaded();
                  setFindingType("all");
                  setQuery("");
                  setLimit(PAGE_SIZE);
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

      {loadError && (
        <div className={styles.empty} role="alert">
          Could not load all observations.{" "}
          <button type="button" className={styles.clearBtn} onClick={ensureLoaded}>
            Retry
          </button>
        </div>
      )}

      {needsRemoteNow && loading ? (
        <p className={styles.empty} role="status">
          Loading observations…
        </p>
      ) : visible.length === 0 ? (
        <p className={styles.empty}>
          No observations match these filters.{" "}
          <button
            type="button"
            className={styles.clearBtn}
            onClick={() => {
              ensureLoaded();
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
                {item.kind === "image-observation" ? "Inspect images" : item.kind === "blacklight-replay"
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

      {displayVisibleTotal > limit && (
        <div className={styles.moreWrap}>
          <button
            type="button"
            className="run"
            onMouseEnter={ensureLoaded}
            onFocus={ensureLoaded}
            onClick={() => {
              ensureLoaded();
              setLimit(limit + PAGE_SIZE);
            }}
          >
            Show {Math.min(PAGE_SIZE, displayVisibleTotal - limit)} more observations
          </button>
        </div>
      )}
    </>
  );
}
