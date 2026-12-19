"use client";
import { useState, useEffect, useMemo } from "react";
import { ReaderVote } from "./ReaderVote";
import {
  compareImpact,
  DOMAIN_RISK_LABELS,
  formatCitationsShort,
  IMPACT_TIER_LABELS,
  impactPillClass,
  matchesImpactFilter,
  type CaseImpactSummary,
  type ImpactFilter,
} from "@/lib/impact";
import {
  EVIDENCE_LABELS,
  EPISTEMIC_LABELS,
  STATUS_LABELS,
  type CaseStatus,
  type EpistemicClass,
  type EvidenceBlockKind,
} from "@/lib/ledger-labels";
import { paperMatcher, type PaperIdentifierCarrier } from "@/lib/domain/paper-id";
import type { PriorityTier, StructuralSeverity } from "@/lib/ledger";
import {
  TRIAGE_PRESETS,
  matchesTriagePreset,
  type TriagePresetId,
} from "@/lib/domain/finding-brief";
import { Search, X } from "lucide-react";
import {
  commentKinds,
  paperLink,
  type CommentKind,
} from "@/lib/community";
import { normalizeIdentifier } from "@/lib/proof";

export type ExplorerCase = {
  caseId: string;
  slug: string;
  pbId?: string | undefined;
  origin: "curated" | "bunsen" | "community";
  title: string;
  readingTitle: string;
  change?: string;
  canonicalPath: string;
  doi: string;
  pmid?: string | undefined;
  pmcid?: string | undefined;
  works: Array<PaperIdentifierCarrier & { citations?: number | null | undefined }>;
  paperTitle: string;
  journal: string;
  year: number;
  location: string;
  excerpt: string;
  question: string;
  summary: string;
  category?: string | undefined;
  handle?: string | undefined;
  credit?: string | undefined;
  score?: number | undefined;
  status: CaseStatus;
  epistemicClass: EpistemicClass;
  reproductions: number;
  challenges: number;
  commentCount: number;
  impact: CaseImpactSummary;
  evidenceBlocks: Array<{ kind: EvidenceBlockKind }>;
  triage?: {
    structuralSeverity: StructuralSeverity;
    priorityTier: PriorityTier;
    downstreamImpact: { totalCitations: number | null };
  } | undefined;
  proofMethod: string | null;
};

export type ExplorerComment = {
  number: number;
  handle: string;
  created: number;
  score?: number | undefined;
  comment: {
    doi: string;
    kind: CommentKind;
    location: string;
    excerpt: string;
    body: string;
    authorDeclared?: boolean | undefined;
    meta?: { paperTitle?: string | undefined; journal?: string | undefined } | undefined;
  };
};

function isDirectIdentifier(raw: string) {
  return /^(?:10\.\d{4,9}\/\S+|PMID:\d{5,9})$/i.test(normalizeIdentifier(raw));
}

type GroupKey =
  | "all"
  | "executable_math"
  | "data_workbook"
  | "figure_image"
  | "methods_text"
  | "stats"
  | "diagnostic"
  | "counts"
  | "ci"
  | "comments";

type StatusFilter = "all" | CaseStatus;

type SortMode =
  | "impact"
  | "citations"
  | "velocity"
  | "newest"
  | "year"
  | "verified"
  | "open";

const VALID_PRESETS = new Set<string>(TRIAGE_PRESETS.map((p) => p.id));
function legacyMethodGroup(method: string): "stats" | "diagnostic" | "counts" | "ci" {
  if (["t", "F", "chi2", "r", "z", "eta", "fisher2x2", "oddsRatio2x2"].includes(method)) {
    return "stats";
  }
  if (["accuracyRange", "f1Bound", "ppv", "npv"].includes(method)) {
    return "diagnostic";
  }
  if (["frequency", "grim", "percent", "sum", "sum4"].includes(method)) {
    return "counts";
  }
  return "ci";
}

function matchesGroup(c: ExplorerCase, group: GroupKey): boolean {
  if (group === "all") return true;
  if (group === "comments") return false;
  if (
    group === "executable_math" ||
    group === "data_workbook" ||
    group === "figure_image" ||
    group === "methods_text"
  ) {
    return c.evidenceBlocks.some((b) => b.kind === group);
  }
  return Boolean(c.proofMethod && legacyMethodGroup(c.proofMethod) === group);
}

function orderScore(c: ExplorerCase): number {
  if (c.origin === "community") return 100000 + (parseInt(c.slug.replace(/\D/g, ""), 10) || 0);
  if (c.pbId) return 50000 + (parseInt(c.pbId.replace(/\D/g, ""), 10) || 0);
  return c.year * 10;
}

const SHORT_STATUS: Record<CaseStatus, string> = {
  open: "Awaiting review",
  reproduced: "Match reported",
  disputed: "Disputed",
  overturned: "Overturned",
  withdrawn: "Withdrawn",
  corrected: "Corrected",
  retracted: "Retracted",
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

export function Explorer({
  cases: allCases,
  comments,
}: {
  cases: ExplorerCase[];
  comments: ExplorerComment[];
}) {
  const [expanded, setExpanded] = useState(false);
  const [ready, setReady] = useState(false);
  const [kind, setKind] = useState<"all" | EpistemicClass>("all");
  const [query, set] = useState("");
  const [group, setGroup] = useState<GroupKey>("all");
  const [preset, setPreset] = useState<TriagePresetId>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [impactFilter, setImpactFilter] = useState<ImpactFilter>("all");
  const [journalFilter, setJournalFilter] = useState("");
  const [sortBy, setSortBy] = useState<SortMode>("impact");
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      const params = new URLSearchParams(window.location.search);
      const qParam = params.get("q");
      const jParam = params.get("journal");
      const sParam = params.get("status");
      const impactParam = params.get("impact");
      const category = params.get("group");
      const presetParam = params.get("preset");
      const sort = params.get("sort");
      if (
        category &&
        [
          "executable_math",
          "data_workbook",
          "figure_image",
          "methods_text",
          "stats",
          "diagnostic",
          "counts",
          "ci",
          "comments",
        ].includes(category)
      ) {
        setGroup(category as GroupKey);
      }
      if (presetParam && VALID_PRESETS.has(presetParam)) {
        setPreset(presetParam as TriagePresetId);
      }
      if (
        sort === "impact" ||
        sort === "citations" ||
        sort === "velocity" ||
        sort === "newest" ||
        sort === "year" ||
        sort === "verified" ||
        sort === "open"
      ) {
        setSortBy(sort);
      }
      if (
        impactParam === "high" ||
        impactParam === "major" ||
        impactParam === "bounded" ||
        impactParam === "core"
      ) {
        setImpactFilter(impactParam);
      }
      if (qParam) set(qParam);
      if (jParam) setJournalFilter(jParam);
      const kindParam = params.get("kind");
      if (category !== "comments") {
        if (kindParam && Object.hasOwn(EPISTEMIC_LABELS, kindParam)) setKind(kindParam as EpistemicClass);
        const status = sParam === "verified" ? "reproduced" : sParam === "challenged" ? "disputed" : sParam;
        if (status && Object.hasOwn(STATUS_LABELS, status)) setStatusFilter(status as CaseStatus);
      } else {
        setPreset("all");
        setImpactFilter("all");
      }
      setExpanded(["kind", "status", "impact", "journal", "sort", "preset"].some(key => params.has(key)));
      setReady(true);
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!ready) return;
    const url = new URL(location.href);
    const filters = {
      kind: kind === "all" ? "" : kind,
      group: group === "all" ? "" : group,
      preset: preset === "all" ? "" : preset,
      impact: impactFilter === "all" ? "" : impactFilter,
      journal: journalFilter,
      status: statusFilter === "all" ? "" : statusFilter,
      sort: sortBy === "impact" ? "" : sortBy,
    };
    for (const [key, value] of Object.entries(filters)) {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    if (query) url.searchParams.set("q", query);
    else url.searchParams.delete("q");
    if (location.href !== url.href) history.replaceState(history.state, "", url);
  }, [ready, kind, group, preset, impactFilter, journalFilter, sortBy, statusFilter, query]);

  const journals = useMemo(() => {
    const setJ = new Set<string>();
    for (const c of allCases) if (c.journal) setJ.add(c.journal);
    for (const c of comments) if (c.comment.meta?.journal) setJ.add(c.comment.meta.journal);
    return [...setJ].toSorted((a, b) => a.localeCompare(b));
  }, [allCases, comments]);

  const q = normalizeIdentifier(query).toLowerCase();
  const trimmed = query.trim();
  const directId = /^\d{5,9}$/.test(trimmed)
    ? "PMID:" + trimmed
    : /^\d{4}\.\d{4,5}(?:v\d+)?$/i.test(trimmed)
      ? normalizeIdentifier("arXiv:" + trimmed)
      : isDirectIdentifier(query)
        ? normalizeIdentifier(query)
        : "";

  const matchingCases = useMemo(() => {
    if (group === "comments") return [];
    const match = directId ? paperMatcher(directId) : null;
    const list = allCases.filter((c) => {
      if (!matchesGroup(c, group)) return false;
      if (!matchesTriagePreset(c as unknown as Parameters<typeof matchesTriagePreset>[0], preset)) return false;
      if (!matchesImpactFilter(c.impact, impactFilter)) return false;
      if (journalFilter && c.journal !== journalFilter) return false;
      if (statusFilter !== "all" && c.status !== statusFilter) return false;
      if (kind !== "all" && c.epistemicClass !== kind) return false;
      if (!q || match?.(c)) return true;
      return [
        c.caseId,
        c.slug,
        c.pbId || "",
        c.title,
        c.readingTitle,
        c.journal,
        c.doi,
        c.pmid ? "PMID:" + c.pmid : "",
        c.pmcid || "",
        c.category || "",
        c.paperTitle,
        c.location,
        c.excerpt,
        c.question,
        c.summary,
        c.handle || "",
        c.credit ? "Bunsen" : "",
        IMPACT_TIER_LABELS[c.impact.impactTier],
        DOMAIN_RISK_LABELS[c.impact.domainRisk],
        c.year,
      ]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
    return list.toSorted((a, b) => {
      if (sortBy === "impact") {
        return compareImpact(a.impact, b.impact) || orderScore(b) - orderScore(a);
      }
      if (sortBy === "citations") {
        return (
          (b.impact.totalCitations ?? -1) - (a.impact.totalCitations ?? -1) ||
          compareImpact(a.impact, b.impact)
        );
      }
      if (sortBy === "velocity") {
        return (
          (b.impact.citationsPerYear ?? -1) - (a.impact.citationsPerYear ?? -1) ||
          compareImpact(a.impact, b.impact)
        );
      }
      if (sortBy === "year") return b.year - a.year || compareImpact(a.impact, b.impact);
      if (sortBy === "verified") {
        return b.reproductions - a.reproductions || compareImpact(a.impact, b.impact);
      }
      if (sortBy === "open") {
        return (
          Number(a.status !== "open") - Number(b.status !== "open") ||
          a.reproductions + a.challenges - (b.reproductions + b.challenges) ||
          compareImpact(a.impact, b.impact)
        );
      }
      return orderScore(b) - orderScore(a);
    });
  }, [allCases, kind, group, preset, impactFilter, journalFilter, statusFilter, q, sortBy, directId]);

  const matchingComments = useMemo(() => {
    if (group !== "comments") return [];
    return comments.filter(({ comment, handle, number }) => {
      if (journalFilter && (comment.meta?.journal || "") !== journalFilter) {
        return false;
      }
      if (!q) return true;
      return [
        comment.doi,
        comment.meta?.paperTitle || "",
        comment.meta?.journal || "",
        comment.location,
        comment.excerpt,
        comment.body,
        commentKinds[comment.kind] || "",
        handle,
        "D-" + number,
      ]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [comments, group, journalFilter, q]);

  const hasFilters = Boolean(
    q ||
      kind !== "all" ||
      impactFilter !== "all" ||
      journalFilter ||
      statusFilter !== "all" ||
      group !== "all" ||
      preset !== "all",
  );
  const visibleCases =
    showAll ? matchingCases : matchingCases.slice(0, 24);
  const totalMatches = matchingCases.length + matchingComments.length;

  return (
    <>
      <section id="findings" className="tracker-section">
        <div className="tracker-box" aria-label="Public cases">
          <div className="tracker-toolbar">
            <div className="tracker-toolbar-top">
              <div
                className="tracker-tabs"
                role="group"
                aria-label="Category filter"
              >
                {(
                  [
                    ["all", `All cases (${allCases.length})`],
                    ["executable_math", "Math & stats"],
                    ["data_workbook", "Source data"],
                    ["figure_image", "Figures"],
                    ["methods_text", "Methods & text"],
                    ["comments", `Discussions (${comments.length})`],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={group === key}
                    className={
                      group === key ? "tracker-tab active" : "tracker-tab"
                    }
                    onClick={() => {
                      setGroup(key);
                      if (key === "comments") {
                        setStatusFilter("all");
                        setPreset("all");
                        setImpactFilter("all");
                        setKind("all");
                      }
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="tracker-search">
                <Search size={15} />
                <input
                  type="search"
                  aria-label="Search cases and discussions"
                  placeholder="Search paper, journal, DOI, or ID…"
                  value={query}
                  onChange={(e) => set(e.target.value)}
                />
                {query && (
                  <button
                    type="button"
                    className="tracker-search-clear"
                    aria-label="Clear search"
                    onClick={() => set("")}
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
            </div>

            <div className="tracker-toolbar-bottom">
              <div className="tracker-summary" role="status">
                <span>
                  {group === "comments"
                    ? `${totalMatches} discussion posts`
                    : `Showing ${visibleCases.length} of ${matchingCases.length} cases`}
                </span>
                {hasFilters && (
                  <button
                    type="button"
                    className="tracker-clear"
                    onClick={() => {
                      set("");
                      setSortBy("impact");
                      setImpactFilter("all");
                      setGroup("all");
                      setKind("all");
                      setPreset("all");
                      setStatusFilter("all");
                      setJournalFilter("");
                    }}
                  >
                    Clear filters
                  </button>
                )}
              </div>
              <button type="button" className="run" aria-controls="case-filters" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
                {expanded ? "Hide filters" : "Filter and sort"}
              </button>
            </div>
            <div id="case-filters" hidden={!expanded}>
            {group !== "comments" && (
              <div
                className="preset-strip"
                role="group"
                aria-label="Triage presets"
              >
                {TRIAGE_PRESETS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    title={item.description}
                    aria-pressed={preset === item.id}
                    className={
                      preset === item.id ? "preset-chip active" : "preset-chip"
                    }
                    onClick={() => setPreset(item.id)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            )}

              <div className="tracker-filters">
                {group !== "comments" && (
                  <select aria-label="Filter by case type" value={kind} onChange={e => setKind(e.target.value as typeof kind)}>
                    <option value="all">All case types</option>
                    {Object.entries(EPISTEMIC_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                  </select>
                )}
                <select
                  hidden={group === "comments"}
                  aria-label="Filter by impact"
                  value={impactFilter}
                  onChange={(e) => setImpactFilter(e.target.value as ImpactFilter)}
                >
                  <option value="all">All impact</option>
                  <option value="high">High impact</option>
                  <option value="major">Major impact</option>
                  <option value="bounded">Bounded impact</option>
                  <option value="core">Core claim overturned</option>
                </select>
                <select
                  aria-label="Filter by journal"
                  value={journalFilter}
                  onChange={(e) => setJournalFilter(e.target.value)}
                >
                  <option value="">All journals ({journals.length})</option>
                  {journals.map((j) => (
                    <option key={j} value={j}>
                      {j}
                    </option>
                  ))}
                </select>
                <select
                  hidden={group === "comments"}
                  aria-label="Filter by status"
                  value={statusFilter}
                  onChange={(e) =>
                    setStatusFilter(e.target.value as StatusFilter)
                  }
                >
                  <option value="all">All statuses</option>
                  {Object.entries(SHORT_STATUS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                </select>
                <select
                  hidden={group === "comments"}
                  aria-label="Sort findings"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortMode)}
                >
                  <option value="impact">Biggest impact</option>
                  <option value="citations">Most cited</option>
                  <option value="velocity">Citations / year</option>
                  <option value="open">Needs check first</option>
                  <option value="verified">Most reported matches</option>
                  <option value="newest">Featured first</option>
                  <option value="year">Publication year</option>
                </select>
              </div>
            <details className="impact-explainer" hidden={group === "comments"}>
              <summary>How impact tiers and sorting work</summary>
              <p>
                <strong>High</strong>, <strong>Major</strong>, and{" "}
                <strong>Bounded</strong> impact tiers combine whether the finding
                overturns the paper&apos;s core claim or primary data with measurable
                exposure: total citations, citation pace (citations/year), and
                clinical, diagnostic, or guideline stakes.
              </p>
            </details>
            </div>
          </div>

          {directId && (
            <div className="tracker-direct-bar">
              <span>
                Paper identifier <code>{directId}</code>
              </span>
              <a href={paperLink(directId)}>Open paper record</a>
            </div>
          )}

          <div className="tracker-list">
            {visibleCases.map((c) => {
              const isCommunityProof =
                c.origin === "community" && c.slug.startsWith("C-");
              const statusLabel =
                c.status === "reproduced" && c.reproductions > 1
                  ? `${SHORT_STATUS[c.status]} · ${c.reproductions}`
                  : c.status === "disputed" && c.challenges > 1
                    ? `${SHORT_STATUS[c.status]} · ${c.challenges}`
                    : SHORT_STATUS[c.status];
              return (
                <article
                  key={c.caseId + "-" + c.slug}
                  className="tracker-row"
                >
                  <span
                    className={statusDotClass(c.status)}
                    title={STATUS_LABELS[c.status]}
                    aria-hidden="true"
                  />
                  <div className="tracker-main">
                    <h3>
                      <a href={c.canonicalPath}>{c.readingTitle}</a>
                    </h3>
                    {c.change && <a href={c.canonicalPath+"#revision"}><strong>{c.change}</strong></a>}
                    {c.doi && <a className="case-source-link" href={paperLink(c.doi)}>{c.paperTitle || c.doi}</a>}
                    <div className="tracker-meta">
                      <span className={impactPillClass(c.impact.impactTier)}>
                        {IMPACT_TIER_LABELS[c.impact.impactTier]}
                      </span>
                      {c.impact.totalCitations !== null && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="tracker-citations">
                            {formatCitationsShort(
                              c.impact.totalCitations,
                              c.impact.citationsPerYear,
                            )}
                          </span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span>{DOMAIN_RISK_LABELS[c.impact.domainRisk]}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tracker-journal">
                        {c.journal}
                        {c.year > 0 ? ` · ${c.year}` : ""}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {c.category ||
                          EVIDENCE_LABELS[
                            c.evidenceBlocks[0]?.kind || "methods_text"
                          ]}
                      </span>
                      {c.pbId && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="tracker-id">{c.pbId}</span>
                        </>
                      )}
                      {c.origin === "community" && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{c.handle ? `@${c.handle}` : "Anonymous"}</span>
                        </>
                      )}
                      {c.commentCount > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>
                            {c.commentCount} case comment{c.commentCount === 1 ? "" : "s"}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                  {isCommunityProof && (
                    <div className="tracker-control">
                      <ReaderVote
                        number={Number(c.slug.slice(2))}
                        score={c.score}
                      />
                    </div>
                  )}
                  <span
                    className={statusPillClass(c.status) + " tracker-status"}
                  >
                    {statusLabel}
                  </span>
                </article>
              );
            })}

            {matchingComments.map(
              ({ number, comment, handle, created, score }) => {
                const isAuthor =
                  comment.kind === "author-response" || comment.authorDeclared;
                return (
                  <article
                    key={"d-" + number}
                    className={
                      isAuthor
                        ? "tracker-row tracker-row-author"
                        : "tracker-row"
                    }
                  >
                    <span
                      className={
                        isAuthor
                          ? "tracker-dot dot-author"
                          : "tracker-dot dot-note"
                      }
                      aria-hidden="true"
                    />
                    <div className="tracker-main">
                      <h3>
                        <a href={paperLink(comment.doi) + "#comment-" + number}>
                          {comment.meta?.paperTitle || comment.doi}
                        </a>
                      </h3>
                      <p className="tracker-snippet">
                        <b>{comment.location}</b> · {comment.body.slice(0, 160)}
                        {comment.body.length > 160 ? "…" : ""}
                      </p>
                      <div className="tracker-meta">
                        <span className="tracker-id">D-{number}</span>
                        <span aria-hidden="true">·</span>
                        <span>{commentKinds[comment.kind] || "Comment"}</span>
                        <span aria-hidden="true">·</span>
                        <span>{handle ? `@${handle}` : "Anonymous"}</span>
                        <span aria-hidden="true">·</span>
                        <span>{new Date(created).toISOString().slice(0, 10)}</span>
                      </div>
                    </div>
                    <span
                      className={
                        (isAuthor ? "pill pill-author" : "pill") +
                        " tracker-status"
                      }
                    >
                      {commentKinds[comment.kind] || "Note"}
                    </span>
                    <div className="tracker-control">
                      <ReaderVote number={number} score={score} />
                    </div>
                  </article>
                );
              },
            )}

            {!matchingCases.length && !matchingComments.length && (
              <div className="tracker-empty">
                <p>
                  No results match these filters.
                  {directId && (
                    <>
                      {" "}
                      You can{" "}
                      <a
                        href={
                          "/studio?q=" + encodeURIComponent(directId) + "#load"
                        }
                      >
                        load this paper in Studio
                      </a>{" "}
                      or <a href={paperLink(directId)}>start a discussion</a>.
                    </>
                  )}
                </p>
              </div>
            )}
          </div>

          {!showAll && matchingCases.length > visibleCases.length && (
            <div className="tracker-more">
              <button
                type="button"
                className="run"
                onClick={() => setShowAll(true)}
              >
                Show all {matchingCases.length} cases
              </button>
            </div>
          )}
        </div>

      </section>
    </>
  );
}
