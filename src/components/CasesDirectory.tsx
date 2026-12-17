"use client";
import { useMemo, useState } from "react";
import { ArrowRight, Search, X } from "lucide-react";
import {
  EPISTEMIC_LABELS,
  STATUS_LABELS,
  type CaseStatus,
  type EpistemicClass,
} from "@/lib/ledger";

export interface CaseRowSummary {
  slug: string;
  caseId: string;
  pbId?: string | undefined;
  canonicalPath: string;
  title: string;
  paperTitle: string;
  doi: string;
  journal: string;
  year: number;
  location: string;
  status: CaseStatus;
  epistemicClass: EpistemicClass;
  hasProof: boolean;
}

const SHORT_STATUS: Record<CaseStatus, string> = {
  open: "Needs check",
  reproduced: "Reproduced",
  disputed: "Disputed",
  overturned: "Overturned",
  withdrawn: "Withdrawn",
  corrected: "Corrected",
  retracted: "Retracted",
};

const SHORT_CLASS: Record<EpistemicClass, string> = {
  "mathematical-contradiction": "Math contradiction",
  "artifact-anomaly": "Artifact anomaly",
  "software-defect": "Software defect",
  "documented-record": "Documented record",
};

function statusPillClass(status: CaseStatus) {
  if (status === "disputed" || status === "overturned" || status === "withdrawn") {
    return "pill pill-challenge";
  }
  if (status === "reproduced") return "pill pill-verified";
  if (status === "corrected") return "pill pill-corrected";
  if (status === "retracted") return "pill pill-retracted";
  return "pill";
}

function statusDotClass(status: CaseStatus) {
  if (status === "reproduced") return "tracker-dot dot-verified";
  if (status === "disputed" || status === "overturned" || status === "withdrawn") {
    return "tracker-dot dot-challenge";
  }
  if (status === "corrected") return "tracker-dot dot-corrected";
  if (status === "retracted") return "tracker-dot dot-retracted";
  return "tracker-dot dot-open";
}

const PAGE_SIZE = 25;

export function CasesDirectory({ cases }: { cases: CaseRowSummary[] }) {
  const [query, setQuery] = useState("");
  const [cls, setCls] = useState<"all" | EpistemicClass>("all");
  const [status, setStatus] = useState<"all" | CaseStatus>("all");
  const [journal, setJournal] = useState("");
  const [limit, setLimit] = useState(PAGE_SIZE);

  const journals = useMemo(
    () => [...new Set(cases.map((c) => c.journal).filter(Boolean))].toSorted(),
    [cases],
  );

  const classCounts = useMemo(() => {
    const map = new Map<EpistemicClass, number>();
    for (const c of cases) {
      map.set(c.epistemicClass, 1 + (map.get(c.epistemicClass) ?? 0));
    }
    return map;
  }, [cases]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return cases.filter((c) => {
      if (cls !== "all" && c.epistemicClass !== cls) return false;
      if (status !== "all" && c.status !== status) return false;
      if (journal && c.journal !== journal) return false;
      if (!q) return true;
      return [
        c.title,
        c.paperTitle,
        c.doi,
        c.journal,
        c.caseId,
        c.pbId || "",
        c.location,
        EPISTEMIC_LABELS[c.epistemicClass],
      ]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [cases, cls, status, journal, query]);

  const hasFilters = Boolean(query.trim() || cls !== "all" || status !== "all" || journal);
  const visible = filtered.slice(0, limit);

  function reset() {
    setQuery("");
    setCls("all");
    setStatus("all");
    setJournal("");
    setLimit(PAGE_SIZE);
  }

  return (
    <div className="tracker-box" aria-label="Investigation cases">
      <div className="tracker-toolbar">
        <div className="tracker-toolbar-top">
          <div className="tracker-tabs" role="group" aria-label="Epistemic class">
            <button
              type="button"
              aria-pressed={cls === "all"}
              className={cls === "all" ? "tracker-tab active" : "tracker-tab"}
              onClick={() => {
                setCls("all");
                setLimit(PAGE_SIZE);
              }}
            >
              All ({cases.length})
            </button>
            {(Object.keys(EPISTEMIC_LABELS) as EpistemicClass[]).map((key) => {
              const count = classCounts.get(key) ?? 0;
              if (!count) return null;
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={cls === key}
                  className={cls === key ? "tracker-tab active" : "tracker-tab"}
                  onClick={() => {
                    setCls(key);
                    setLimit(PAGE_SIZE);
                  }}
                >
                  {SHORT_CLASS[key]} ({count})
                </button>
              );
            })}
          </div>
          <div className="tracker-search">
            <Search size={15} aria-hidden="true" />
            <input
              type="search"
              aria-label="Search investigation cases"
              placeholder="Search paper, DOI, journal, or ID…"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setLimit(PAGE_SIZE);
              }}
            />
            {query && (
              <button
                type="button"
                className="tracker-search-clear"
                aria-label="Clear search"
                onClick={() => setQuery("")}
              >
                <X size={13} />
              </button>
            )}
          </div>
        </div>
        <div className="tracker-toolbar-bottom">
          <div className="tracker-summary" role="status">
            <span>
              {hasFilters
                ? `${filtered.length} matching ${filtered.length === 1 ? "case" : "cases"}`
                : `Showing ${visible.length} of ${cases.length} cases`}
            </span>
            {hasFilters && (
              <button type="button" className="tracker-clear" onClick={reset}>
                Clear filters
              </button>
            )}
          </div>
          <div className="tracker-filters">
            <select
              aria-label="Filter by journal"
              value={journal}
              onChange={(e) => {
                setJournal(e.target.value);
                setLimit(PAGE_SIZE);
              }}
            >
              <option value="">All journals ({journals.length})</option>
              {journals.map((j) => (
                <option key={j} value={j}>
                  {j}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by status"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value as "all" | CaseStatus);
                setLimit(PAGE_SIZE);
              }}
            >
              <option value="all">All statuses</option>
              {(Object.keys(SHORT_STATUS) as CaseStatus[]).map((s) => (
                <option key={s} value={s}>
                  {SHORT_STATUS[s]}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {!visible.length ? (
        <div className="tracker-empty">
          <p>No investigation cases match your filters.</p>
          <button type="button" className="run" onClick={reset} style={{ marginTop: 12 }}>
            Reset filters
          </button>
        </div>
      ) : (
        <div className="tracker-list">
          {visible.map((c) => (
            <article key={c.slug} className="tracker-row">
              <span
                className={statusDotClass(c.status)}
                title={STATUS_LABELS[c.status]}
                aria-hidden="true"
              />
              <div className="tracker-main">
                <h3>
                  <a href={c.canonicalPath}>{c.title}</a>
                </h3>
                <div className="tracker-meta">
                  {c.pbId && (
                    <>
                      <span className="tracker-id">{c.pbId}</span>
                      <span aria-hidden="true">·</span>
                    </>
                  )}
                  <span>
                    {c.journal}
                    {c.year > 0 ? ` (${c.year})` : ""}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{SHORT_CLASS[c.epistemicClass]}</span>
                </div>
              </div>
              <span className={statusPillClass(c.status) + " tracker-status"}>
                {SHORT_STATUS[c.status]}
              </span>
              <ArrowRight size={15} className="tracker-chevron" aria-hidden="true" />
            </article>
          ))}
        </div>
      )}

      {visible.length < filtered.length && (
        <div className="tracker-more">
          <button
            type="button"
            className="run"
            onClick={() => setLimit((n) => n + PAGE_SIZE)}
          >
            Show {Math.min(PAGE_SIZE, filtered.length - visible.length)} more ({filtered.length - visible.length} remaining)
          </button>
        </div>
      )}
    </div>
  );
}
