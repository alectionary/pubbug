"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Search, Tag, X } from "lucide-react";
import {
  ASSESSMENT_FULL_PAGE_SIZE,
  ASSESSMENT_HOME_PAGE_SIZE,
  ASSESSMENT_SORTS,
  ASSESSMENT_STATE_BADGES,
  ASSESSMENT_STATE_LABELS,
  ASSESSMENT_TYPE_LABELS,
  buildAssessmentUrl,
  computeAssessmentFacets,
  DEFAULT_ASSESSMENT_QUERY,
  filterAssessments,
  hasActiveAssessmentFilters,
  type AssessmentFacets,
  type AssessmentItem,
  type AssessmentQuery,
  type AssessmentSort,
  type AssessmentSubmissionType,
  type AssessmentTopic,
} from "@/lib/domain/assessments-client";
import s from "./AssessmentsExplorer.module.css";

type Props = {
  items: AssessmentItem[];
  mode: "home" | "full";
  initialQuery?: Partial<AssessmentQuery> | undefined;
  initialPage?: number | undefined;
  initialFacets?: AssessmentFacets | undefined;
  totalCount?: number | undefined;
  filteredTotalCount?: number | undefined;
  lazySource?: string | undefined;
  live?: boolean | undefined;
};

function sameAssessmentQuery(a: AssessmentQuery, b: AssessmentQuery): boolean {
  return (
    a.q === b.q &&
    a.state === b.state &&
    a.topic === b.topic &&
    a.type === b.type &&
    a.tag === b.tag &&
    a.journal === b.journal &&
    a.year === b.year &&
    a.sort === b.sort
  );
}

export function AssessmentsExplorer({
  items,
  mode,
  initialQuery,
  initialPage = 1,
  initialFacets,
  totalCount,
  filteredTotalCount,
  lazySource,
  live = true,
}: Props) {
  const initialQueryFull = useMemo<AssessmentQuery>(
    () => ({ ...DEFAULT_ASSESSMENT_QUERY, ...initialQuery }),
    [initialQuery],
  );
  const initialPageSafe = Math.max(1, initialPage);
  const needsLazy = Boolean(
    lazySource &&
      ((typeof totalCount === "number" && totalCount > items.length) ||
        (typeof filteredTotalCount === "number" && filteredTotalCount > items.length)),
  );
  const [loadedItems, setLoadedItems] = useState<AssessmentItem[] | null>(
    needsLazy ? null : items,
  );
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const fetchRef = useRef<Promise<void> | null>(null);
  const [query, setQuery] = useState<AssessmentQuery>(initialQueryFull);
  const [page, setPage] = useState(initialPageSafe);
  const [homeLimit, setHomeLimit] = useState(ASSESSMENT_HOME_PAGE_SIZE);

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
        const data = (await res.json()) as { items?: AssessmentItem[] };
        if (Array.isArray(data.items)) {
          setLoadedItems(data.items);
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

  const effectiveItems = loadedItems ?? items;
  const hasFilters = hasActiveAssessmentFilters(query);
  const matchesInitialQuery = sameAssessmentQuery(query, initialQueryFull);
  const usingInitialSlice =
    loadedItems === null &&
    matchesInitialQuery &&
    (mode === "home" ? homeLimit <= items.length : page === initialPageSafe);
  const awaitingLazyData = loadedItems === null && !usingInitialSlice;

  useEffect(() => {
    if (awaitingLazyData && !loadError) {
      ensureLoaded();
    }
  }, [awaitingLazyData, loadError, ensureLoaded]);

  const filtered = useMemo(
    () => (usingInitialSlice ? items : filterAssessments(effectiveItems, query)),
    [usingInitialSlice, items, effectiveItems, query],
  );
  const facets = useMemo(
    () =>
      usingInitialSlice && initialFacets
        ? initialFacets
        : computeAssessmentFacets(effectiveItems, query),
    [usingInitialSlice, initialFacets, effectiveItems, query],
  );
  const filteredTotal = usingInitialSlice
    ? (filteredTotalCount ?? totalCount ?? items.length)
    : filtered.length;
  const headerTotal = loadedItems ? loadedItems.length : (totalCount ?? items.length);

  const totalPages = Math.max(1, Math.ceil(filteredTotal / ASSESSMENT_FULL_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);

  useEffect(() => {
    if (mode !== "full") return;
    const nextUrl = buildAssessmentUrl(query, safePage);
    const current = window.location.pathname + window.location.search;
    if (nextUrl !== current) {
      window.history.replaceState(window.history.state, "", nextUrl);
    }
  }, [mode, query, safePage]);

  function updateQuery(patch: Partial<AssessmentQuery>) {
    ensureLoaded();
    setQuery((prev) => ({ ...prev, ...patch }));
    setPage(1);
    setHomeLimit(ASSESSMENT_HOME_PAGE_SIZE);
  }

  function clearAll() {
    ensureLoaded();
    setQuery(DEFAULT_ASSESSMENT_QUERY);
    setPage(1);
    setHomeLimit(ASSESSMENT_HOME_PAGE_SIZE);
  }

  function toggleTag(tag: string) {
    updateQuery({ tag: query.tag.toLowerCase() === tag.toLowerCase() ? "" : tag });
  }

  function toggleTopic(topic: AssessmentTopic) {
    updateQuery({ topic: query.topic === topic ? "" : topic });
  }

  const visibleItems = usingInitialSlice
    ? mode === "home"
      ? items.slice(0, homeLimit)
      : items
    : mode === "home"
      ? filtered.slice(0, homeLimit)
      : filtered.slice(
          (safePage - 1) * ASSESSMENT_FULL_PAGE_SIZE,
          safePage * ASSESSMENT_FULL_PAGE_SIZE,
        );

  const fullHref = buildAssessmentUrl(query, 1);
  const rangeStart = filteredTotal
    ? mode === "home"
      ? 1
      : (safePage - 1) * ASSESSMENT_FULL_PAGE_SIZE + 1
    : 0;
  const rangeEnd =
    mode === "home"
      ? Math.min(homeLimit, visibleItems.length)
      : Math.min(safePage * ASSESSMENT_FULL_PAGE_SIZE, filteredTotal);

  return (
    <section
      id="evidence-assessments"
      className={mode === "full" ? `${s.section} ${s.full}` : s.section}
      aria-labelledby="evidence-assessments-heading"
    >
      {mode === "full" && <h2 className="sr-only">Assessment results</h2>}
      {mode === "home" && (
        <div className={s.header}>
          <div className={s.headingGroup}>
            <div className={s.headingRow}>
              <h2 id="evidence-assessments-heading">Evidence assessments</h2>
              <span className={s.totalBadge}>{headerTotal}</span>
            </div>
            <p className={s.lead}>
              What PubBug checked across public submissions, what the evidence supports, and what still needs checking.
            </p>
          </div>
          <a className={s.fullLink} href={fullHref}>
            Open full view <ArrowRight size={15} aria-hidden="true" />
          </a>
        </div>
      )}

      {!live && (
        <p role="status" className={s.lead}>
          Live evidence assessments are temporarily unavailable.
        </p>
      )}

      {headerTotal > 0 && (
        <>
          <div className={s.controlsPanel} onMouseEnter={ensureLoaded} onFocus={ensureLoaded}>
            <div className={s.searchRow}>
              <div className={s.searchWrap}>
                <Search size={17} className={s.searchIcon} aria-hidden="true" />
                <input
                  type="search"
                  className={s.searchInput}
                  maxLength={160}
                  value={query.q}
                  onChange={(event) => updateQuery({ q: event.target.value })}
                  placeholder="Search paper, DOI, journal, tag, or #record"
                  aria-label="Search evidence assessments"
                />
                {query.q && (
                  <button
                    type="button"
                    className={s.clearBtn}
                    aria-label="Clear assessment search"
                    onClick={() => updateQuery({ q: "" })}
                  >
                    <X size={15} aria-hidden="true" />
                  </button>
                )}
              </div>
              <select
                className={s.sortSelect}
                aria-label="Sort evidence assessments"
                value={query.sort}
                onChange={(event) => updateQuery({ sort: event.target.value as AssessmentSort })}
              >
                {ASSESSMENT_SORTS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>

            <div className={s.states} role="group" aria-label="Filter by assessment outcome">
              <button
                type="button"
                className={s.stateBtn}
                aria-pressed={query.state === ""}
                onClick={() => updateQuery({ state: "" })}
              >
                All <b>{facets.totalForState}</b>
              </button>
              {facets.states.map(({ value, label, count }) => (
                <button
                  key={value}
                  type="button"
                  className={s.stateBtn}
                  data-kind={value}
                  aria-pressed={query.state === value}
                  onClick={() =>
                    updateQuery({
                      state: query.state === value ? "" : value,
                    })
                  }
                >
                  <i className={s.dot} aria-hidden="true" />
                  {label} <b>{count}</b>
                </button>
              ))}
            </div>

            <div className={s.facetRows}>
              <div className={s.selectGrid}>
                <label className={s.selectLabel}>
                  Topic
                  <select
                    aria-label="Filter by topic"
                    value={query.topic}
                    onChange={(event) =>
                      updateQuery({ topic: event.target.value as AssessmentTopic | "" })
                    }
                  >
                    <option value="">All topics</option>
                    {facets.topics
                      .filter((topic) => topic.count > 0 || query.topic === topic.value)
                      .map((topic) => (
                        <option key={topic.value} value={topic.value}>
                          {topic.label} ({topic.count})
                        </option>
                      ))}
                  </select>
                </label>
                {facets.tags.length > 0 && (
                  <label className={s.selectLabel}>
                    Tag
                    <select
                      aria-label="Filter by tag"
                      value={query.tag}
                      onChange={(event) => updateQuery({ tag: event.target.value })}
                    >
                      <option value="">All tags</option>
                      {facets.tags.map((tag) => (
                        <option key={tag.value} value={tag.value}>
                          {tag.label} ({tag.count})
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label className={s.selectLabel}>
                  Submission type
                  <select
                    aria-label="Filter by submission type"
                    value={query.type}
                    onChange={(event) =>
                      updateQuery({ type: event.target.value as AssessmentSubmissionType | "" })
                    }
                  >
                    <option value="">All types</option>
                    {facets.types
                      .filter((type) => type.count > 0 || query.type === type.value)
                      .map((type) => (
                        <option key={type.value} value={type.value}>
                          {type.label} ({type.count})
                        </option>
                      ))}
                  </select>
                </label>

                <label className={s.selectLabel}>
                  Journal
                  <select
                    aria-label="Filter by journal"
                    value={query.journal}
                    onChange={(event) => updateQuery({ journal: event.target.value })}
                  >
                    <option value="">All journals ({facets.journals.length})</option>
                    {facets.journals.map((journal) => (
                      <option key={journal.value} value={journal.value}>
                        {journal.label} ({journal.count})
                      </option>
                    ))}
                  </select>
                </label>

                <label className={s.selectLabel}>
                  Year
                  <select
                    aria-label="Filter by publication year"
                    value={query.year}
                    onChange={(event) => updateQuery({ year: event.target.value })}
                  >
                    <option value="">All years</option>
                    {facets.years.map((year) => (
                      <option key={year.value} value={year.value}>
                        {year.label} ({year.count})
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>
          </div>

          <div className={s.statusBar}>
            <span aria-live="polite">
              {awaitingLazyData && loading
                ? "Loading assessments…"
                : filteredTotal
                  ? `${rangeStart}–${rangeEnd} of ${filteredTotal}`
                  : "No matching assessments"}
              {!hasFilters && !loading && " · Discrepancies first"}
            </span>
            <div className={s.activeFilters}>
              {query.state && (
                <button
                  type="button"
                  className={s.activePill}
                  onClick={() => updateQuery({ state: "" })}
                >
                  {ASSESSMENT_STATE_LABELS[query.state]} <X size={12} aria-hidden="true" />
                </button>
              )}
              {query.topic && (
                <button
                  type="button"
                  className={s.activePill}
                  onClick={() => updateQuery({ topic: "" })}
                >
                  {query.topic} <X size={12} aria-hidden="true" />
                </button>
              )}
              {query.tag && (
                <button
                  type="button"
                  className={s.activePill}
                  onClick={() => updateQuery({ tag: "" })}
                >
                  Tag: {query.tag} <X size={12} aria-hidden="true" />
                </button>
              )}
              {query.type && (
                <button
                  type="button"
                  className={s.activePill}
                  onClick={() => updateQuery({ type: "" })}
                >
                  {ASSESSMENT_TYPE_LABELS[query.type]} <X size={12} aria-hidden="true" />
                </button>
              )}
              {query.journal && (
                <button
                  type="button"
                  className={s.activePill}
                  onClick={() => updateQuery({ journal: "" })}
                >
                  {query.journal} <X size={12} aria-hidden="true" />
                </button>
              )}
              {query.year && (
                <button
                  type="button"
                  className={s.activePill}
                  onClick={() => updateQuery({ year: "" })}
                >
                  {query.year} <X size={12} aria-hidden="true" />
                </button>
              )}
              {hasFilters ? (
                <button type="button" className={s.clearAllBtn} onClick={clearAll}>
                  Clear filters
                </button>
              ) : (
                <a href="/moderation#editorial">How checks work</a>
              )}
            </div>
          </div>

          {loadError && (
            <div className={s.empty} role="alert">
              <p>Could not load the full assessment list.</p>
              <button type="button" className="run" onClick={ensureLoaded}>
                Retry
              </button>
            </div>
          )}

          {awaitingLazyData && loading ? (
            <div className={s.empty}>
              <p role="status">Loading evidence assessments…</p>
            </div>
          ) : !visibleItems.length ? (
            <div className={s.empty}>
              <p>
                {!query.q &&
                query.state === "waiting" &&
                !query.topic &&
                !query.tag &&
                !query.journal &&
                !query.year &&
                !query.type
                  ? "All public submissions have been checked."
                  : "No evidence assessments match these filters."}
              </p>
              {hasFilters && (
                <button type="button" className="run" onClick={clearAll}>
                  Reset filters
                </button>
              )}
            </div>
          ) : (
            <div className={s.list}>
              {visibleItems.map((item) => (
                <article key={item.number} className={s.card} data-kind={item.state}>
                  <div className={s.meta}>
                    <span className={s.verdict}>
                      <i className={s.dot} aria-hidden="true" />
                      {ASSESSMENT_STATE_BADGES[item.state]}
                    </span>
                    <span className={s.recordNum}>#{item.number}</span>
                    <span>{item.label}</span>
                    {(item.journal || item.year > 0) && (
                      <span className={s.journalMeta}>
                        {[item.journal, item.year > 0 ? String(item.year) : ""]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    )}
                    {item.assessedDate && <span>Checked {item.assessedDate}</span>}
                  </div>

                  <h3 className={s.title}>
                    <a href={item.recordUrl}>{item.title}</a>
                  </h3>

                  {item.paperTitle && <p className={s.paperSub}>{item.paperTitle}</p>}

                  {item.reason && <p className={s.reason}>{item.reason}</p>}

                  {(item.location || item.excerpt) && (
                    <p className={s.sourceQuote}>
                      {item.location && <strong>{item.location}</strong>}
                      {item.location && item.excerpt ? " · " : ""}
                      {item.excerpt}
                    </p>
                  )}
                  {item.next && (
                    <p className={s.nextBox}>
                      <strong>Next check</strong> {item.next}
                    </p>
                  )}

                  <div className={s.cardTags}>
                    <button
                      type="button"
                      className={
                        query.topic === item.topic ? `${s.cardTag} ${s.cardTagActive}` : s.cardTag
                      }
                      onClick={() => toggleTopic(item.topic)}
                    >
                      {item.topic}
                    </button>
                    {item.tags.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        className={
                          query.tag.toLowerCase() === tag.toLowerCase()
                            ? `${s.cardTag} ${s.cardTagActive}`
                            : s.cardTag
                        }
                        onClick={() => toggleTag(tag)}
                      >
                        <Tag size={11} aria-hidden="true" />
                        {tag}
                      </button>
                    ))}
                  </div>

                  <div className={s.cardActions}>
                    <a href={item.recordUrl}>
                      View submission <ArrowRight size={14} aria-hidden="true" />
                    </a>
                    {item.caseUrl && item.caseId && <a href={item.caseUrl}>Case {item.caseId}</a>}
                    {item.paperUrl && <a href={item.paperUrl}>Paper record</a>}
                    {item.doi && <span className={s.doiText}>{item.doi}</span>}
                  </div>
                </article>
              ))}
            </div>
          )}

          {mode === "home" && filteredTotal > 0 && (
            <div className={s.footerActions}>
              {filteredTotal > homeLimit ? (
                <button
                  type="button"
                  className="run"
                  onMouseEnter={ensureLoaded}
                  onFocus={ensureLoaded}
                  onClick={() => {
                    ensureLoaded();
                    setHomeLimit((prev) => prev + 10);
                  }}
                >
                  Show 10 more assessments ({filteredTotal - homeLimit} remaining)
                </button>
              ) : (
                <span />
              )}
              <a className={s.fullLink} href={fullHref}>
                Browse all {filteredTotal} matching assessments{" "}
                <ArrowRight size={15} aria-hidden="true" />
              </a>
            </div>
          )}

          {mode === "full" && totalPages > 1 && (
            <nav className={s.pages} aria-label="Result pages">
              {safePage > 1 && (
                <button
                  type="button"
                  className="run"
                  onMouseEnter={ensureLoaded}
                  onFocus={ensureLoaded}
                  onClick={() => {
                    ensureLoaded();
                    setPage(safePage - 1);
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                >
                  Previous
                </button>
              )}
              <span>
                Page {safePage} of {totalPages}
              </span>
              {safePage < totalPages && (
                <button
                  type="button"
                  className="run"
                  onMouseEnter={ensureLoaded}
                  onFocus={ensureLoaded}
                  onClick={() => {
                    ensureLoaded();
                    setPage(safePage + 1);
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                >
                  Next
                </button>
              )}
            </nav>
          )}
        </>
      )}
    </section>
  );
}
