"use client";
import { useMemo, useState } from "react";
import { Search, X } from "lucide-react";
import {
  EPISTEMIC_LABELS,
  STATUS_LABELS,
  type CaseStatus,
  type EpistemicClass,
  type EvidenceBlockKind,
  type PriorityTier,
  type StructuralSeverity,
} from "@/lib/ledger";
import {
  PRIORITY_META,
  SEVERITY_META,
  TRIAGE_PRESETS,
  matchesTriagePreset,
  type TriagePresetId,
  type TriagePresetInput,
} from "@/lib/domain/finding-brief";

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
  priorityTier?: PriorityTier | undefined;
  structuralSeverity?: StructuralSeverity | undefined;
  totalCitations: number;
  evidenceKinds: EvidenceBlockKind[];
  reproductions: number;
  challenges: number;
}

type DirectorySort = "impact" | "citations" | "newest" | "year";

const UNRANKED = 99;

function priorityPillClass(tier: PriorityTier): string {
  if (tier === "P0") return "pill pill-p0";
  if (tier === "P1") return "pill pill-p1";
  if (tier === "P2") return "pill pill-p2";
  return "pill pill-muted";
}

function rowToPresetInput(c: CaseRowSummary): TriagePresetInput {
  const triage =
    c.priorityTier && c.structuralSeverity
      ? {
          priorityTier: c.priorityTier,
          structuralSeverity: c.structuralSeverity,
          downstreamImpact: {
            domainRisk: "other" as const,
            guidelineOrTrialRefs: 0,
            metaAnalysisCitations: 0,
            totalCitations: c.totalCitations,
            citationsPerYear: null,
          },
          xEligible: false,
          rationale: "",
        }
      : undefined;
  return {
    triage,
    evidenceBlocks: c.evidenceKinds.map((kind) => ({ kind })),
    status: c.status,
    reproductions: c.reproductions,
    challenges: c.challenges,
  };
}

function matchesRowPreset(c: CaseRowSummary, preset: TriagePresetId): boolean {
  if (preset === "cited") {
    return c.totalCitations >= 100;
  }
  return matchesTriagePreset(rowToPresetInput(c), preset);
}

function compareRowsByImpact(a: CaseRowSummary, b: CaseRowSummary): number {
  const priorityA = a.priorityTier ? PRIORITY_META[a.priorityTier].rank : UNRANKED;
  const priorityB = b.priorityTier ? PRIORITY_META[b.priorityTier].rank : UNRANKED;
  if (priorityA !== priorityB) return priorityA - priorityB;

  const severityA = a.structuralSeverity
    ? SEVERITY_META[a.structuralSeverity].rank
    : UNRANKED;
  const severityB = b.structuralSeverity
    ? SEVERITY_META[b.structuralSeverity].rank
    : UNRANKED;
  if (severityA !== severityB) return severityA - severityB;

  if (a.totalCitations !== b.totalCitations) {
    return b.totalCitations - a.totalCitations;
  }
  return b.year - a.year;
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
  const [preset, setPreset] = useState<TriagePresetId>("all");
  const [status, setStatus] = useState<"all" | CaseStatus>("all");
  const [journal, setJournal] = useState("");
  const [sortBy, setSortBy] = useState<DirectorySort>("impact");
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
    const list = cases.filter((c) => {
      if (cls !== "all" && c.epistemicClass !== cls) return false;
      if (!matchesRowPreset(c, preset)) return false;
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
    if (sortBy === "newest") return list;
    return list.toSorted((a, b) => {
      if (sortBy === "impact") return compareRowsByImpact(a, b);
      if (sortBy === "citations") {
        return b.totalCitations - a.totalCitations || compareRowsByImpact(a, b);
      }
      return b.year - a.year || compareRowsByImpact(a, b);
    });
  }, [cases, cls, preset, status, journal, query, sortBy]);

  const hasFilters = Boolean(
    query.trim() || cls !== "all" || preset !== "all" || status !== "all" || journal,
  );
  const visible = filtered.slice(0, limit);

  function reset() {
    setQuery("");
    setCls("all");
    setPreset("all");
    setStatus("all");
    setJournal("");
    setSortBy("impact");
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
        <div className="preset-strip" role="group" aria-label="Triage presets">
          {TRIAGE_PRESETS.map((item) => (
            <button
              key={item.id}
              type="button"
              title={item.description}
              aria-pressed={preset === item.id}
              className={
                preset === item.id ? "preset-chip active" : "preset-chip"
              }
              onClick={() => {
                setPreset(item.id);
                setLimit(PAGE_SIZE);
              }}
            >
              {item.label}
            </button>
          ))}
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
            <select
              aria-label="Sort cases"
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value as DirectorySort);
                setLimit(PAGE_SIZE);
              }}
            >
              <option value="impact">Severity &amp; impact</option>
              <option value="citations">Most cited</option>
              <option value="newest">Newest</option>
              <option value="year">Publication year</option>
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
          {visible.map((c) => {
            const severityMeta = c.structuralSeverity
              ? SEVERITY_META[c.structuralSeverity]
              : null;
            return (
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
                    {c.priorityTier && (
                      <span
                        className={priorityPillClass(c.priorityTier)}
                        title={PRIORITY_META[c.priorityTier].label}
                      >
                        {PRIORITY_META[c.priorityTier].shortLabel}
                      </span>
                    )}
                    {severityMeta && (
                      <span
                        className={
                          severityMeta.isHeadline
                            ? "pill pill-headline"
                            : "pill pill-muted"
                        }
                        title={severityMeta.label}
                      >
                        {severityMeta.shortLabel}
                      </span>
                    )}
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
                    {c.totalCitations > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="tracker-citations">
                          {c.totalCitations.toLocaleString()} cit.
                        </span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>{SHORT_CLASS[c.epistemicClass]}</span>
                  </div>
                </div>
                <span className={statusPillClass(c.status) + " tracker-status"}>
                  {SHORT_STATUS[c.status]}
                </span>
              </article>
            );
          })}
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
