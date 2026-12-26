"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, ExternalLink, Search, ShieldCheck } from "lucide-react";
import type { FailureModeId, FailureModeMeta } from "@/lib/domain/failure-modes";
import type {
  ModeCount,
  PatternsReport,
  RemediationBucket,
  RemediationCounts,
  ResearcherContext,
  SoftwarePattern,
  VenuePattern,
} from "@/lib/domain/patterns";

type TabId = "modes" | "fields" | "venues" | "funders" | "software" | "researcher";

export type SlimPatternRecord = {
  id: string;
  title: string;
  path: string;
  paperPath: string | null;
  journal: string;
  year: number;
  citations: number | null;
  remediation: RemediationBucket;
  failureModes: FailureModeId[];
  fieldId: string | null;
  fieldName: string | null;
  publisher: string | null;
  venueId: string | null;
  venueName: string | null;
  funderIds: string[];
  funderNames: string[];
};

export type SlimFailureModePattern = {
  meta: FailureModeMeta;
  recordCount: number;
  workCount: number;
  sharePct: number;
  remediation: RemediationCounts;
  topFields: Array<{ fieldId: string; name: string; count: number }>;
};

export type SlimFieldPattern = {
  fieldId: string;
  name: string;
  domain: string;
  recordCount: number;
  modeCounts: Record<FailureModeId, number>;
};

export type SlimPublisherPattern = {
  name: string;
  venuesCount: number;
  worksChecked: number;
  recordCount: number;
  remediation: RemediationCounts;
  correspondenceCount: number;
  topModes: ModeCount[];
};

export type SlimFunderPattern = {
  id: string;
  name: string;
  countryCode: string | null;
  ror: string | null;
  totalFundedWorks: number | null;
  worksChecked: number;
  distinctAwards: number;
  sharedAwards: Array<{ awardId: string; workCount: number }>;
  topFields: Array<{ name: string; count: number }>;
  topModes: ModeCount[];
};

export type SlimPatternsReport = {
  generatedAt: string;
  samplingCaveat: string;
  summary: PatternsReport["summary"];
  failureModes: SlimFailureModePattern[];
  fields: SlimFieldPattern[];
  publishers?: SlimPublisherPattern[] | undefined;
  venues?: VenuePattern[] | undefined;
  funders?: SlimFunderPattern[] | undefined;
  software?: SoftwarePattern[] | undefined;
  records: SlimPatternRecord[];
  totalMatchingRecords: number;
  recordsComplete?: boolean | undefined;
};

type Props = {
  report: SlimPatternsReport;
  initialTab?: string | undefined;
  initialMode?: string | undefined;
  initialField?: string | undefined;
  initialPublisher?: string | undefined;
  initialVenue?: string | undefined;
  initialFunder?: string | undefined;
  initialResearcher?: string | undefined;
  initialResearcherResults?: ResearcherContext[] | undefined;
};

const TABS: ReadonlyArray<{ id: TabId; label: string }> = [
  { id: "modes", label: "Recurring patterns" },
  { id: "fields", label: "By research field" },
  { id: "venues", label: "Corrections & journals" },
  { id: "funders", label: "Funders & grants" },
  { id: "software", label: "Tools & software" },
  { id: "researcher", label: "Author / ORCID lookup" },
];

function validTab(raw?: string): TabId {
  return TABS.some((t) => t.id === raw) ? (raw as TabId) : "modes";
}

function remLabel(bucket: RemediationBucket): { text: string; className: string } {
  if (bucket === "corrected") return { text: "Corrected", className: "rem-pill rem-pill-ok" };
  if (bucket === "retracted") return { text: "Retracted", className: "rem-pill rem-pill-ret" };
  if (bucket === "responded") return { text: "Dialogue recorded", className: "rem-pill rem-pill-warn" };
  return { text: "Open", className: "rem-pill" };
}

function fmtCompact(n: number | null): string {
  if (n === null) return "—";
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + "M";
  if (n >= 1_000) return Math.round(n / 1_000) + "k";
  return n.toLocaleString("en");
}

function cellTint(count: number, max: number): string {
  if (!count || !max) return "transparent";
  const ratio = Math.min(1, count / Math.max(1, max));
  const alpha = 0.08 + Math.sqrt(ratio) * 0.28;
  return `color-mix(in srgb, var(--green) ${Math.round(alpha * 100)}%, var(--surface))`;
}

export function PatternsExplorer({
  report,
  initialTab,
  initialMode,
  initialField,
  initialPublisher,
  initialVenue,
  initialFunder,
  initialResearcher,
  initialResearcherResults,
}: Props) {
  const [tab, setTab] = useState<TabId>(validTab(initialTab));
  const [selectedMode, setSelectedMode] = useState<FailureModeId>(
    (report.failureModes.find((m) => m.meta.id === initialMode)?.meta.id ||
      report.failureModes[0]?.meta.id ||
      "scaled-or-shifted-trace") as FailureModeId,
  );
  const [filterMode, setFilterMode] = useState<string>(initialMode || "");
  const [filterField, setFilterField] = useState<string>(initialField || "");
  const [filterPublisher, setFilterPublisher] = useState<string>(initialPublisher || "");
  const [filterVenue, setFilterVenue] = useState<string>(initialVenue || "");
  const [filterFunder, setFilterFunder] = useState<string>(initialFunder || "");
  const [entityQuery, setEntityQuery] = useState<string>("");
  const [venueView, setVenueView] = useState<"publishers" | "journals">("publishers");
  const [recordLimit, setRecordLimit] = useState<number>(24);
  const [filterAnnouncement, setFilterAnnouncement] = useState<string>("");

  const [fullData, setFullData] = useState<{
    publishers: SlimPublisherPattern[];
    venues: VenuePattern[];
    funders: SlimFunderPattern[];
    software: SoftwarePattern[];
    records: SlimPatternRecord[];
  } | null>(
    report.recordsComplete &&
      report.publishers &&
      report.venues &&
      report.funders &&
      report.software
      ? {
          publishers: report.publishers,
          venues: report.venues,
          funders: report.funders,
          software: report.software,
          records: report.records,
        }
      : null,
  );
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState(false);
  const dataFetchRef = useRef<Promise<void> | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const [researcherInput, setResearcherInput] = useState<string>(initialResearcher || "");
  const [activeResearcherQuery, setActiveResearcherQuery] = useState<string>(initialResearcher || "");
  const [researcherResults, setResearcherResults] = useState<ResearcherContext[] | null>(
    initialResearcherResults ?? null,
  );
  const [researcherLoading, setResearcherLoading] = useState<boolean>(false);
  const [researcherError, setResearcherError] = useState<string>("");

  const ensureFullData = useCallback(() => {
    if (fullData !== null || dataFetchRef.current) return;
    setDataError(false);
    setDataLoading(true);
    dataFetchRef.current = (async () => {
      try {
        const res = await fetch("/api/patterns?include=records");
        if (!res.ok) {
          setDataError(true);
          return;
        }
        const json = (await res.json()) as {
          publishers?: SlimPublisherPattern[];
          venues?: VenuePattern[];
          funders?: SlimFunderPattern[];
          software?: SoftwarePattern[];
          records?: SlimPatternRecord[];
        };
        if (Array.isArray(json.records)) {
          setFullData({
            publishers: Array.isArray(json.publishers) ? json.publishers : (report.publishers ?? []),
            venues: Array.isArray(json.venues) ? json.venues : (report.venues ?? []),
            funders: Array.isArray(json.funders) ? json.funders : (report.funders ?? []),
            software: Array.isArray(json.software) ? json.software : (report.software ?? []),
            records: json.records,
          });
          setDataError(false);
        } else {
          setDataError(true);
        }
      } catch {
        setDataError(true);
      } finally {
        setDataLoading(false);
        dataFetchRef.current = null;
      }
    })();
  }, [fullData, report.publishers, report.venues, report.funders, report.software]);

  const matchesInitialFilters =
    filterMode === (initialMode || "") &&
    filterField === (initialField || "") &&
    filterPublisher === (initialPublisher || "") &&
    filterVenue === (initialVenue || "") &&
    filterFunder === (initialFunder || "");

  const needsFullForTab =
    fullData === null &&
    ((tab === "venues" && (!report.publishers || !report.venues)) ||
      (tab === "funders" && !report.funders) ||
      (tab === "software" && !report.software));

  const needsFullForRecords =
    fullData === null && (!matchesInitialFilters || recordLimit > report.records.length);

  useEffect(() => {
    if ((needsFullForTab || needsFullForRecords) && !dataError) {
      ensureFullData();
    }
  }, [needsFullForTab, needsFullForRecords, dataError, ensureFullData]);

  const didMountRef = useRef(false);
  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }
    const url = new URL(window.location.href);
    const params: Record<string, string> = {
      tab: tab === "modes" ? "" : tab,
      mode: filterMode,
      field: filterField,
      publisher: filterPublisher,
      venue: filterVenue,
      funder: filterFunder,
      researcher: tab === "researcher" ? activeResearcherQuery : "",
    };
    for (const [key, value] of Object.entries(params)) {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    if (url.href !== window.location.href) {
      window.history.replaceState(window.history.state, "", url);
    }
  }, [
    tab,
    filterMode,
    filterField,
    filterPublisher,
    filterVenue,
    filterFunder,
    activeResearcherQuery,
  ]);

  const activePublishers = useMemo(
    () => fullData?.publishers ?? report.publishers ?? [],
    [fullData, report.publishers],
  );
  const activeVenues = useMemo(
    () => fullData?.venues ?? report.venues ?? [],
    [fullData, report.venues],
  );
  const activeFunders = useMemo(
    () => fullData?.funders ?? report.funders ?? [],
    [fullData, report.funders],
  );
  const activeSoftware = useMemo(
    () => fullData?.software ?? report.software ?? [],
    [fullData, report.software],
  );
  const activeRecords = useMemo(
    () => fullData?.records ?? report.records,
    [fullData, report.records],
  );

  const maxModeCount = Math.max(1, ...report.failureModes.map((m) => m.recordCount));
  const activeModeObj =
    report.failureModes.find((m) => m.meta.id === selectedMode) || report.failureModes[0];

  const matrixModes = useMemo(
    () => report.failureModes.filter((m) => m.recordCount > 0),
    [report.failureModes],
  );
  const matrixFields = useMemo(
    () => report.fields.filter((f) => f.recordCount >= 2).slice(0, 16),
    [report.fields],
  );
  const matrixMax = useMemo(() => {
    let m = 1;
    for (const f of matrixFields) {
      for (const mode of matrixModes) {
        const c = f.modeCounts[mode.meta.id] || 0;
        if (c > m) m = c;
      }
    }
    return m;
  }, [matrixFields, matrixModes]);

  const filteredRecords = useMemo(() => {
    if (fullData === null && matchesInitialFilters) {
      return report.records;
    }
    return activeRecords.filter((r) => {
      if (filterMode && !r.failureModes.includes(filterMode as FailureModeId)) return false;
      if (
        filterField &&
        r.fieldId?.toLowerCase() !== filterField.toLowerCase() &&
        r.fieldName?.toLowerCase() !== filterField.toLowerCase()
      ) {
        return false;
      }
      if (filterPublisher && r.publisher?.toLowerCase() !== filterPublisher.toLowerCase()) {
        return false;
      }
      if (
        filterVenue &&
        r.venueId?.toLowerCase() !== filterVenue.toLowerCase() &&
        r.venueName?.toLowerCase() !== filterVenue.toLowerCase()
      ) {
        return false;
      }
      if (
        filterFunder &&
        !r.funderIds.some((id) => id.toLowerCase() === filterFunder.toLowerCase()) &&
        !r.funderNames.some((n) => n.toLowerCase() === filterFunder.toLowerCase())
      ) {
        return false;
      }
      return true;
    });
  }, [
    fullData,
    matchesInitialFilters,
    report.records,
    activeRecords,
    filterMode,
    filterField,
    filterPublisher,
    filterVenue,
    filterFunder,
  ]);

  const totalMatchingCount =
    fullData === null && matchesInitialFilters
      ? report.totalMatchingRecords
      : filteredRecords.length;

  const hasActiveFilter = Boolean(
    filterMode || filterField || filterPublisher || filterVenue || filterFunder,
  );

  function clearFilters() {
    ensureFullData();
    setFilterMode("");
    setFilterField("");
    setFilterPublisher("");
    setFilterVenue("");
    setFilterFunder("");
    setRecordLimit(24);
    setFilterAnnouncement("Cleared all record filters.");
  }

  function handleTabKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, idx: number) {
    let nextIdx = idx;
    if (event.key === "ArrowRight") nextIdx = (idx + 1) % TABS.length;
    else if (event.key === "ArrowLeft") nextIdx = (idx - 1 + TABS.length) % TABS.length;
    else if (event.key === "Home") nextIdx = 0;
    else if (event.key === "End") nextIdx = TABS.length - 1;
    else return;
    event.preventDefault();
    const target = TABS[nextIdx];
    if (!target) return;
    if (target.id !== "modes" && target.id !== "fields" && target.id !== "researcher") {
      ensureFullData();
    }
    setTab(target.id);
    setEntityQuery("");
    tabRefs.current[nextIdx]?.focus();
  }

  async function runResearcherLookup(e: React.FormEvent) {
    e.preventDefault();
    const q = researcherInput.trim();
    if (q.length < 2) {
      setResearcherError("Enter at least 2 characters, an ORCID, or an OpenAlex author ID.");
      return;
    }
    setResearcherLoading(true);
    setResearcherError("");
    setActiveResearcherQuery(q);
    try {
      const res = await fetch(`/api/patterns?researcher=${encodeURIComponent(q)}`);
      if (!res.ok) throw new Error("Lookup unavailable");
      const json = (await res.json()) as { researchers?: ResearcherContext[] };
      setResearcherResults(json.researchers ?? []);
    } catch {
      setResearcherError("Could not search the author index right now.");
    } finally {
      setResearcherLoading(false);
    }
  }

  const filteredFunders = useMemo(() => {
    const q = entityQuery.trim().toLowerCase();
    return activeFunders
      .filter(
        (f) =>
          !q ||
          f.name.toLowerCase().includes(q) ||
          (f.countryCode || "").toLowerCase().includes(q),
      )
      .slice(0, 48);
  }, [activeFunders, entityQuery]);

  const filteredPublishers = useMemo(() => {
    const q = entityQuery.trim().toLowerCase();
    return activePublishers
      .filter((p) => !q || p.name.toLowerCase().includes(q))
      .slice(0, 40);
  }, [activePublishers, entityQuery]);

  const filteredVenues = useMemo(() => {
    const q = entityQuery.trim().toLowerCase();
    return activeVenues
      .filter(
        (v) =>
          !q ||
          v.name.toLowerCase().includes(q) ||
          (v.publisher || "").toLowerCase().includes(q),
      )
      .slice(0, 48);
  }, [activeVenues, entityQuery]);

  const filteredSoftware = useMemo(() => {
    const q = entityQuery.trim().toLowerCase();
    return activeSoftware.filter(
      (s) =>
        !q ||
        s.name.toLowerCase().includes(q) ||
        s.title.toLowerCase().includes(q) ||
        s.journal.toLowerCase().includes(q),
    );
  }, [activeSoftware, entityQuery]);

  const { summary } = report;

  return (
    <div className="patterns-page">
      <div className="patterns-head">
        <span className="patterns-kicker">Structured Research Ledger · {report.generatedAt}</span>
        <h1>Patterns across checked papers</h1>
        <p className="patterns-lead">
          See which issues recur across disciplines, how scientific workflows accidentally introduce them,
          how journals and authors respond after a check, and which local tools catch each pattern before submission.
        </p>
        <div className="patterns-caveat" role="note">
          <span>
            <strong>Scope note:</strong> {report.samplingCaveat}
          </span>
          <a href="/methodology" className="pattern-chip">
            How PubBug checks work <ArrowUpRight size={13} aria-hidden="true" />
          </a>
        </div>
      </div>

      <section className="patterns-metrics" aria-label="Corpus overview">
        <div className="patterns-metric">
          <span className="patterns-metric-value">{summary.totalRecords.toLocaleString("en")}</span>
          <span className="patterns-metric-label">Checked records</span>
          <span className="patterns-metric-sub">
            {summary.paperCases} paper · {summary.softwareCases} software · {summary.observations} observations
          </span>
        </div>
        <div className="patterns-metric">
          <span className="patterns-metric-value">{summary.enrichedWorks}</span>
          <span className="patterns-metric-label">Papers with field &amp; journal data</span>
          <span className="patterns-metric-sub">
            {summary.fieldsCount} fields · {summary.venuesCount} journals
          </span>
        </div>
        <div className="patterns-metric">
          <span className="patterns-metric-value">{summary.fundersCount.toLocaleString("en")}</span>
          <span className="patterns-metric-label">Funding bodies</span>
          <span className="patterns-metric-sub">
            {summary.institutionsCount} research institutions
          </span>
        </div>
        <div className="patterns-metric">
          <span className="patterns-metric-value">
            {summary.remediation.corrected + summary.remediation.retracted + summary.remediation.responded}
          </span>
          <span className="patterns-metric-label">Responses &amp; updates</span>
          <span className="patterns-metric-sub">
            {summary.remediation.corrected} corrected · {summary.remediation.retracted} retracted ·{" "}
            {summary.remediation.responded} author or editor replies
          </span>
        </div>
      </section>

      <div className="patterns-tabs" role="tablist" aria-label="Pattern lenses">
        {TABS.map((t, idx) => (
          <button
            key={t.id}
            ref={(el) => {
              tabRefs.current[idx] = el;
            }}
            id={`patterns-tab-${t.id}`}
            type="button"
            role="tab"
            className="patterns-tab"
            aria-selected={tab === t.id}
            aria-controls={`patterns-panel-${t.id}`}
            tabIndex={tab === t.id ? 0 : -1}
            onMouseEnter={() => {
              if (t.id !== "modes" && t.id !== "fields" && t.id !== "researcher") {
                ensureFullData();
              }
            }}
            onFocus={() => {
              if (t.id !== "modes" && t.id !== "fields" && t.id !== "researcher") {
                ensureFullData();
              }
            }}
            onKeyDown={(event) => handleTabKeyDown(event, idx)}
            onClick={() => {
              if (t.id !== "modes" && t.id !== "fields" && t.id !== "researcher") {
                ensureFullData();
              }
              setTab(t.id);
              setEntityQuery("");
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      <p className="sr-only" role="status" aria-live="polite">
        {filterAnnouncement}
      </p>

      {tab === "modes" && activeModeObj && (
        <section
          id="patterns-panel-modes"
          role="tabpanel"
          aria-labelledby="patterns-tab-modes"
          tabIndex={0}
          className="patterns-grid"
        >
          <div className="patterns-panel">
            <h2>Recurring patterns</h2>
            <p className="patterns-panel-sub">
              Records can carry more than one pattern. Select any pattern to inspect how it happens, where it clusters, and how to test for it locally.
            </p>
            <div className="mode-list">
              {report.failureModes.map((m) => {
                const active = m.meta.id === activeModeObj.meta.id;
                const widthPct = Math.max(3, Math.round((m.recordCount / maxModeCount) * 100));
                return (
                  <button
                    key={m.meta.id}
                    type="button"
                    className="mode-row"
                    data-active={active}
                    onMouseEnter={ensureFullData}
                    onFocus={ensureFullData}
                    onClick={() => {
                      ensureFullData();
                      setSelectedMode(m.meta.id);
                      setFilterMode(m.meta.id);
                      setRecordLimit(24);
                      setFilterAnnouncement(
                        `Filtered checked records to ${m.meta.label} (${m.recordCount} records).`,
                      );
                    }}
                  >
                    <div className="mode-row-top">
                      <span className="mode-row-title">{m.meta.label}</span>
                      <span className="mode-row-count">
                        {m.recordCount} ({m.sharePct}%)
                      </span>
                    </div>
                    <div className="mode-bar-track" aria-hidden="true">
                      <div className="mode-bar-fill" style={{ width: `${widthPct}%` }} />
                    </div>
                    <span className="mode-group-tag">{m.meta.group}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="patterns-panel guide-section">
            <div>
              <span className="mode-group-tag">{activeModeObj.meta.group}</span>
              <h2>{activeModeObj.meta.label}</h2>
              <p className="patterns-panel-sub">{activeModeObj.meta.summary}</p>
            </div>

            <div className="remediation-strip">
              <span className="rem-pill">
                {activeModeObj.recordCount} records across {activeModeObj.workCount} works
              </span>
              {activeModeObj.remediation.corrected > 0 && (
                <span className="rem-pill rem-pill-ok">
                  {activeModeObj.remediation.corrected} corrected
                </span>
              )}
              {activeModeObj.remediation.retracted > 0 && (
                <span className="rem-pill rem-pill-ret">
                  {activeModeObj.remediation.retracted} retracted
                </span>
              )}
              {activeModeObj.remediation.responded > 0 && (
                <span className="rem-pill rem-pill-warn">
                  {activeModeObj.remediation.responded} dialogue
                </span>
              )}
            </div>

            <div className="guide-box">
              <strong>How this usually happens</strong>
              <p>{activeModeObj.meta.howItHappens}</p>
            </div>

            <div className="guide-box">
              <strong>How scientists catch it before submission</strong>
              <p>{activeModeObj.meta.howToPrevent}</p>
            </div>

            {activeModeObj.topFields.length > 0 && (
              <div>
                <p className="patterns-panel-sub" style={{ marginBottom: 8 }}>
                  Disciplines where this pattern appears most in PubBug:
                </p>
                <div className="chip-row">
                  {activeModeObj.topFields.map((f) => (
                    <button
                      key={f.fieldId}
                      type="button"
                      className="pattern-chip"
                      data-active={filterField === f.fieldId && filterMode === activeModeObj.meta.id}
                      onMouseEnter={ensureFullData}
                      onFocus={ensureFullData}
                      onClick={() => {
                        ensureFullData();
                        setFilterMode(activeModeObj.meta.id);
                        setFilterField(f.fieldId);
                        setFilterAnnouncement(
                          `Filtered checked records to ${f.name} and ${activeModeObj.meta.label} (${f.count} records).`,
                        );
                      }}
                    >
                      {f.name} ({f.count})
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="guide-actions">
              <a className="cta" href={activeModeObj.meta.checkToolHref}>
                <ShieldCheck size={15} aria-hidden="true" />
                {activeModeObj.meta.checkToolLabel}
              </a>
              <button
                type="button"
                className="pattern-chip"
                onMouseEnter={ensureFullData}
                onFocus={ensureFullData}
                onClick={() => {
                  clearFilters();
                  setFilterMode(activeModeObj.meta.id);
                  setFilterAnnouncement(
                    `Filtered checked records to ${activeModeObj.meta.label} (${activeModeObj.recordCount} records).`,
                  );
                }}
              >
                Filter all {activeModeObj.recordCount} records below
              </button>
            </div>
          </div>
        </section>
      )}

      {tab === "fields" && (
        <section
          id="patterns-panel-fields"
          role="tabpanel"
          aria-labelledby="patterns-tab-fields"
          tabIndex={0}
        >
          <div className="patterns-panel" style={{ marginBottom: 14 }}>
            <h2>Which issues appeared in each field?</h2>
            <p className="patterns-panel-sub">
              Each number counts records with that issue in an OpenAlex field. Select a field or number to filter the records below. Scroll across for more issues.
            </p>
          </div>
          <div className="matrix-wrap">
            <table className="matrix-table">
              <thead>
                <tr>
                  <th>Research field</th>
                  <th>Total</th>
                  {matrixModes.map((m) => (
                    <th key={m.meta.id} title={m.meta.label}>
                      {m.meta.shortLabel}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {matrixFields.map((f) => (
                  <tr key={f.fieldId}>
                    <th scope="row">
                      <button
                        type="button"
                        className="matrix-field-btn"
                        aria-label={`Filter by ${f.name}`}
                        onMouseEnter={ensureFullData}
                        onFocus={ensureFullData}
                        onClick={() => {
                          clearFilters();
                          setFilterField(f.fieldId);
                          setFilterAnnouncement(
                            `Filtered records below to ${f.name} (${f.recordCount} records).`,
                          );
                        }}
                      >
                        <span>{f.name}</span>
                        <span className="matrix-domain">{f.domain}</span>
                      </button>
                    </th>
                    <td>
                      <strong>{f.recordCount}</strong>
                    </td>
                    {matrixModes.map((m) => {
                      const count = f.modeCounts[m.meta.id] || 0;
                      return (
                        <td key={m.meta.id}>
                          {count > 0 ? (
                            <button
                              type="button"
                              className="matrix-cell-btn"
                              style={{ background: cellTint(count, matrixMax) }}
                              aria-label={`${f.name}, ${m.meta.label}: ${count}`}
                              title={`${f.name} · ${m.meta.label}: ${count}`}
                              onMouseEnter={ensureFullData}
                              onFocus={ensureFullData}
                              onClick={() => {
                                clearFilters();
                                setFilterField(f.fieldId);
                                setFilterMode(m.meta.id);
                                setFilterAnnouncement(
                                  `Filtered records below to ${f.name} and ${m.meta.label} (${count} ${count === 1 ? "record" : "records"}).`,
                                );
                              }}
                            >
                              {count}
                            </button>
                          ) : (
                            <span className="matrix-zero">·</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {tab === "venues" && (
        <section
          id="patterns-panel-venues"
          role="tabpanel"
          aria-labelledby="patterns-tab-venues"
          tabIndex={0}
        >
          <div className="patterns-panel" style={{ marginBottom: 14 }}>
            <h2>Corrections and replies by journal</h2>
            <p className="patterns-panel-sub">
              High-volume open-access journals naturally appear more often in PubBug&apos;s checks. Total published output from OpenAlex is shown alongside every journal so volume is never confused with quality. What matters most is whether questions get answered and corrected.
            </p>
            <div className="entity-toolbar" style={{ marginBottom: 0 }}>
              <div className="chip-row">
                <button
                  type="button"
                  className="pattern-chip"
                  data-active={venueView === "publishers"}
                  onClick={() => setVenueView("publishers")}
                >
                  Publishers ({activePublishers.length || summary.publishersCount})
                </button>
                <button
                  type="button"
                  className="pattern-chip"
                  data-active={venueView === "journals"}
                  onClick={() => setVenueView("journals")}
                >
                  Journals ({activeVenues.length || summary.venuesCount})
                </button>
              </div>
              <input
                type="search"
                className="entity-search"
                aria-label={
                  venueView === "publishers"
                    ? "Filter publishers"
                    : "Filter journals or publishers"
                }
                placeholder={
                  venueView === "publishers"
                    ? "Filter publishers..."
                    : "Filter journals or publishers..."
                }
                value={entityQuery}
                onChange={(e) => setEntityQuery(e.target.value)}
              />
            </div>
          </div>

          {needsFullForTab && dataLoading ? (
            <div className="patterns-panel">
              <p className="patterns-panel-sub" role="status" style={{ margin: 0 }}>
                Loading publishers and journals…
              </p>
            </div>
          ) : needsFullForTab && dataError ? (
            <div className="patterns-panel" role="alert">
              <p className="patterns-panel-sub" style={{ margin: 0 }}>
                Could not load publisher and journal data.{" "}
                <button type="button" className="clear-btn" onClick={ensureFullData}>
                  Retry
                </button>
              </p>
            </div>
          ) : venueView === "publishers" ? (
            filteredPublishers.length === 0 ? (
              <div className="patterns-panel">
                <p className="patterns-panel-sub" style={{ margin: 0 }}>
                  {entityQuery ? (
                    <>
                      No publishers match &ldquo;{entityQuery}&rdquo;.{" "}
                      <button
                        type="button"
                        className="clear-btn"
                        onClick={() => setEntityQuery("")}
                      >
                        Clear filter
                      </button>
                    </>
                  ) : (
                    "No publishers available."
                  )}
                </p>
              </div>
            ) : (
              <div className="entity-cards">
                {filteredPublishers.map((p) => (
                  <article
                    key={p.name}
                    className="entity-card"
                    data-active={filterPublisher.toLowerCase() === p.name.toLowerCase()}
                  >
                    <div className="entity-card-head">
                      <button
                        type="button"
                        className="entity-card-title"
                        onClick={() => {
                          clearFilters();
                          setFilterPublisher(p.name);
                          setFilterAnnouncement(
                            `Filtered records below to publisher ${p.name} (${p.recordCount} records).`,
                          );
                        }}
                      >
                        {p.name}
                      </button>
                      <span className="mode-row-count">{p.worksChecked} works</span>
                    </div>
                    <div className="entity-meta">
                      <span>
                        {p.venuesCount} {p.venuesCount === 1 ? "journal" : "journals"}
                      </span>
                      <span>{p.recordCount} records</span>
                      {p.correspondenceCount > 0 && (
                        <span>{p.correspondenceCount} with dialogue</span>
                      )}
                    </div>
                    <div className="remediation-strip">
                      {p.remediation.corrected > 0 && (
                        <span className="rem-pill rem-pill-ok">
                          {p.remediation.corrected} corrected
                        </span>
                      )}
                      {p.remediation.retracted > 0 && (
                        <span className="rem-pill rem-pill-ret">
                          {p.remediation.retracted} retracted
                        </span>
                      )}
                      {p.remediation.responded > 0 && (
                        <span className="rem-pill rem-pill-warn">
                          {p.remediation.responded} dialogue
                        </span>
                      )}
                      <span className="rem-pill">{p.remediation.open} open</span>
                    </div>
                    <div className="chip-row">
                      {p.topModes.map((m) => (
                        <button
                          key={m.modeId}
                          type="button"
                          className="pattern-chip"
                          onClick={() => {
                            clearFilters();
                            setFilterPublisher(p.name);
                            setFilterMode(m.modeId);
                            setFilterAnnouncement(
                              `Filtered records below to ${p.name} and ${m.label} (${m.count} records).`,
                            );
                          }}
                        >
                          {m.shortLabel} ({m.count})
                        </button>
                      ))}
                    </div>
                  </article>
                ))}
              </div>
            )
          ) : filteredVenues.length === 0 ? (
            <div className="patterns-panel">
              <p className="patterns-panel-sub" style={{ margin: 0 }}>
                {entityQuery ? (
                  <>
                    No journals match &ldquo;{entityQuery}&rdquo;.{" "}
                    <button
                      type="button"
                      className="clear-btn"
                      onClick={() => setEntityQuery("")}
                    >
                      Clear filter
                    </button>
                  </>
                ) : (
                  "No journals available."
                )}
              </p>
            </div>
          ) : (
            <div className="entity-cards">
              {filteredVenues.map((v) => (
                <article
                  key={v.venueId}
                  className="entity-card"
                  data-active={filterVenue === v.venueId}
                >
                  <div className="entity-card-head">
                    <button
                      type="button"
                      className="entity-card-title"
                      onClick={() => {
                        clearFilters();
                        setFilterVenue(v.venueId);
                        setFilterAnnouncement(
                          `Filtered records below to journal ${v.name} (${v.recordCount} records).`,
                        );
                      }}
                    >
                      {v.name}
                    </button>
                    <span className="mode-row-count">{v.worksChecked} checked</span>
                  </div>
                  <div className="entity-meta">
                    {v.publisher && <span>{v.publisher}</span>}
                    {v.totalPublishedWorks !== null && (
                      <span>{fmtCompact(v.totalPublishedWorks)} total indexed works</span>
                    )}
                    {v.issn && <span>ISSN {v.issn}</span>}
                  </div>
                  <div className="remediation-strip">
                    {v.remediation.corrected > 0 && (
                      <span className="rem-pill rem-pill-ok">
                        {v.remediation.corrected} corrected
                      </span>
                    )}
                    {v.remediation.retracted > 0 && (
                      <span className="rem-pill rem-pill-ret">
                        {v.remediation.retracted} retracted
                      </span>
                    )}
                    {v.remediation.responded > 0 && (
                      <span className="rem-pill rem-pill-warn">
                        {v.remediation.responded} dialogue
                      </span>
                    )}
                    <span className="rem-pill">{v.remediation.open} open</span>
                  </div>
                  <div className="chip-row">
                    {v.topModes.map((m) => (
                      <button
                        key={m.modeId}
                        type="button"
                        className="pattern-chip"
                        onClick={() => {
                          clearFilters();
                          setFilterVenue(v.venueId);
                          setFilterMode(m.modeId);
                          setFilterAnnouncement(
                            `Filtered records below to ${v.name} and ${m.label} (${m.count} records).`,
                          );
                        }}
                      >
                        {m.shortLabel} ({m.count})
                      </button>
                    ))}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {tab === "funders" && (
        <section
          id="patterns-panel-funders"
          role="tabpanel"
          aria-labelledby="patterns-tab-funders"
          tabIndex={0}
        >
          <div className="patterns-panel" style={{ marginBottom: 14 }}>
            <h2>Funding &amp; grant landscape</h2>
            <p className="patterns-panel-sub">
              Major national science agencies fund millions of papers, so seeing a funder here reflects research volume and open-access coverage—not portfolio error rate. Use this lens to see which pre-submission checks are most useful in each funded field.
            </p>
            <div className="entity-toolbar" style={{ marginBottom: 0 }}>
              <input
                type="search"
                className="entity-search"
                aria-label="Search funding bodies by name or country code"
                placeholder="Search funder name or country code (e.g. NIH, ERC, NSFC, US, GB)..."
                value={entityQuery}
                onChange={(e) => setEntityQuery(e.target.value)}
              />
              <span className="mode-group-tag">
                Showing {filteredFunders.length} of {activeFunders.length || summary.fundersCount} funding bodies
              </span>
            </div>
          </div>

          {needsFullForTab && dataLoading ? (
            <div className="patterns-panel">
              <p className="patterns-panel-sub" role="status" style={{ margin: 0 }}>
                Loading funding bodies…
              </p>
            </div>
          ) : needsFullForTab && dataError ? (
            <div className="patterns-panel" role="alert">
              <p className="patterns-panel-sub" style={{ margin: 0 }}>
                Could not load funding body data.{" "}
                <button type="button" className="clear-btn" onClick={ensureFullData}>
                  Retry
                </button>
              </p>
            </div>
          ) : filteredFunders.length === 0 ? (
            <div className="patterns-panel">
              <p className="patterns-panel-sub" style={{ margin: 0 }}>
                {entityQuery ? (
                  <>
                    No funding bodies match &ldquo;{entityQuery}&rdquo;.{" "}
                    <button
                      type="button"
                      className="clear-btn"
                      onClick={() => setEntityQuery("")}
                    >
                      Clear filter
                    </button>
                  </>
                ) : (
                  "No funding bodies available."
                )}
              </p>
            </div>
          ) : (
            <div className="entity-cards">
              {filteredFunders.map((f) => (
                <article
                  key={f.id}
                  className="entity-card"
                  data-active={filterFunder === f.id}
                >
                  <div className="entity-card-head">
                    <button
                      type="button"
                      className="entity-card-title"
                      onClick={() => {
                        clearFilters();
                        setFilterFunder(f.id);
                        setFilterAnnouncement(`Filtered records below to funder ${f.name}.`);
                      }}
                    >
                      {f.name}
                    </button>
                    <span className="mode-row-count">{f.worksChecked} checked</span>
                  </div>
                  <div className="entity-meta">
                    {f.countryCode && <span>{f.countryCode}</span>}
                    {f.totalFundedWorks !== null && (
                      <span>{fmtCompact(f.totalFundedWorks)} funded works in OpenAlex</span>
                    )}
                    {f.distinctAwards > 0 && (
                      <span>
                        {f.distinctAwards} grant {f.distinctAwards === 1 ? "ID" : "IDs"}
                      </span>
                    )}
                    {f.ror && (
                      <a href={`https://ror.org/${f.ror}`} target="_blank" rel="noreferrer">
                        ROR <ExternalLink size={11} aria-hidden="true" />
                      </a>
                    )}
                  </div>
                  {f.sharedAwards.length > 0 && (
                    <div className="remediation-strip">
                      {f.sharedAwards.slice(0, 2).map((sa) => (
                        <span key={sa.awardId} className="rem-pill rem-pill-warn">
                          Shared grant {sa.awardId} ({sa.workCount} works)
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="chip-row">
                    {f.topFields.slice(0, 2).map((fld) => (
                      <span key={fld.name} className="rem-pill">
                        {fld.name} ({fld.count})
                      </span>
                    ))}
                    {f.topModes.slice(0, 2).map((m) => (
                      <button
                        key={m.modeId}
                        type="button"
                        className="pattern-chip"
                        onClick={() => {
                          clearFilters();
                          setFilterFunder(f.id);
                          setFilterMode(m.modeId);
                          setFilterAnnouncement(
                            `Filtered records below to ${f.name} and ${m.label}.`,
                          );
                        }}
                      >
                        {m.shortLabel} ({m.count})
                      </button>
                    ))}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {tab === "software" && (
        <section
          id="patterns-panel-software"
          role="tabpanel"
          aria-labelledby="patterns-tab-software"
          tabIndex={0}
        >
          <div className="patterns-panel" style={{ marginBottom: 14 }}>
            <h2>Research software &amp; package defects</h2>
            <p className="patterns-panel-sub">
              A single bug in an upstream bioinformatics, statistics, or scientific computing package can quietly affect hundreds of studies. Search below to check tools in your own pipeline.
            </p>
            <div className="entity-toolbar" style={{ marginBottom: 0 }}>
              <input
                type="search"
                className="entity-search"
                aria-label="Search research software and packages"
                placeholder="Search package or software title..."
                value={entityQuery}
                onChange={(e) => setEntityQuery(e.target.value)}
              />
              <span className="mode-group-tag">
                {filteredSoftware.length} software records
              </span>
            </div>
          </div>

          {needsFullForTab && dataLoading ? (
            <div className="patterns-panel">
              <p className="patterns-panel-sub" role="status" style={{ margin: 0 }}>
                Loading software records…
              </p>
            </div>
          ) : needsFullForTab && dataError ? (
            <div className="patterns-panel" role="alert">
              <p className="patterns-panel-sub" style={{ margin: 0 }}>
                Could not load software records.{" "}
                <button type="button" className="clear-btn" onClick={ensureFullData}>
                  Retry
                </button>
              </p>
            </div>
          ) : filteredSoftware.length === 0 ? (
            <div className="patterns-panel">
              <p className="patterns-panel-sub" style={{ margin: 0 }}>
                {entityQuery ? (
                  <>
                    No software records match &ldquo;{entityQuery}&rdquo;.{" "}
                    <button
                      type="button"
                      className="clear-btn"
                      onClick={() => setEntityQuery("")}
                    >
                      Clear filter
                    </button>
                  </>
                ) : (
                  "No software records available."
                )}
              </p>
            </div>
          ) : (
            <div className="record-list">
              {filteredSoftware.map((s) => {
                const badge = remLabel(s.remediation);
                return (
                  <article key={s.id} className="record-card">
                    <div className="record-sub">
                      <span className={badge.className}>{badge.text}</span>
                      <strong>{s.name}</strong>
                      {s.year > 0 && <span>{s.year}</span>}
                    </div>
                    <h3>
                      <a href={s.path}>{s.title}</a>
                    </h3>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {tab === "researcher" && (
        <section
          id="patterns-panel-researcher"
          role="tabpanel"
          aria-labelledby="patterns-tab-researcher"
          tabIndex={0}
        >
          <div className="patterns-panel" style={{ marginBottom: 14 }}>
            <h2>Author &amp; ORCID lookup</h2>
            <p className="patterns-panel-sub">
              PubBug does not publish researcher rankings or leaderboards. Use this opt-in lookup to check whether an ORCID or canonical OpenAlex author ID appears on any checked work—useful for checking your own papers, collaborators, or method lineages.
            </p>
            <form onSubmit={runResearcherLookup} className="entity-toolbar" style={{ marginBottom: 0 }}>
              <input
                type="search"
                className="entity-search"
                aria-label="Search author name, ORCID, or OpenAlex ID"
                placeholder="Enter ORCID (e.g. 0000-0001-...) or author name..."
                value={researcherInput}
                onChange={(e) => setResearcherInput(e.target.value)}
              />
              <button type="submit" className="cta" disabled={researcherLoading}>
                <Search size={14} aria-hidden="true" />
                {researcherLoading ? "Searching..." : "Look up"}
              </button>
            </form>
            {researcherError && (
              <p
                role="alert"
                className="patterns-panel-sub"
                style={{ color: "var(--red)", marginTop: 8, marginBottom: 0 }}
              >
                {researcherError}
              </p>
            )}
          </div>

          {researcherResults !== null &&
            (researcherResults.length === 0 ? (
              <div className="patterns-panel">
                <p className="patterns-panel-sub" style={{ margin: 0 }}>
                  No checked works in PubBug matched &ldquo;{researcherInput}&rdquo;.{" "}
                  <button
                    type="button"
                    className="clear-btn"
                    onClick={() => {
                      setResearcherInput("");
                      setActiveResearcherQuery("");
                      setResearcherResults(null);
                    }}
                  >
                    Clear filter
                  </button>
                </p>
              </div>
            ) : (
              <div className="entity-cards">
                {researcherResults.map((res) => (
                  <article key={res.id} className="entity-card">
                    <div className="entity-card-head">
                      <strong style={{ fontSize: 15 }}>{res.name}</strong>
                      <span className="mode-row-count">
                        {res.worksChecked} {res.worksChecked === 1 ? "work" : "works"}
                      </span>
                    </div>
                    <div className="entity-meta">
                      {res.orcid ? (
                        <a
                          href={`https://orcid.org/${res.orcid}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          ORCID {res.orcid} <ExternalLink size={11} aria-hidden="true" />
                        </a>
                      ) : (
                        <span>OpenAlex {res.id} (unverified ORCID)</span>
                      )}
                      {res.institutions.length > 0 && (
                        <span>{res.institutions.join(" · ")}</span>
                      )}
                    </div>
                    <div className="record-list" style={{ marginTop: 4 }}>
                      {res.records.map((rec) => {
                        const badge = remLabel(rec.remediation);
                        return (
                          <div
                            key={rec.id}
                            style={{ fontSize: 13.5, display: "grid", gap: 3 }}
                          >
                            <a href={rec.path} style={{ color: "var(--ink)", fontWeight: 550 }}>
                              {rec.title}
                            </a>
                            <div className="record-sub">
                              <span className={badge.className}>{badge.text}</span>
                              <span>{rec.position} author</span>
                              {rec.journal && <span>{rec.journal}</span>}
                              {rec.year > 0 && <span>{rec.year}</span>}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </article>
                ))}
              </div>
            ))}
        </section>
      )}

      {tab !== "software" && tab !== "researcher" && (
        <section className="records-section" aria-label="Matching records">
          <div className="records-head">
            <h2>
              {hasActiveFilter
                ? `Matching records (${totalMatchingCount})`
                : `All checked records (${totalMatchingCount})`}
            </h2>
            {hasActiveFilter && (
              <div className="active-filters">
                <span>Filtered by:</span>
                {filterMode && (
                  <strong>
                    {report.failureModes.find((m) => m.meta.id === filterMode)?.meta.shortLabel ||
                      filterMode}
                  </strong>
                )}
                {filterField && (
                  <strong>
                    {report.fields.find((f) => f.fieldId === filterField)?.name || filterField}
                  </strong>
                )}
                {filterPublisher && <strong>{filterPublisher}</strong>}
                {filterVenue && (
                  <strong>
                    {activeVenues.find((v) => v.venueId === filterVenue)?.name || filterVenue}
                  </strong>
                )}
                {filterFunder && (
                  <strong>
                    {activeFunders.find((f) => f.id === filterFunder)?.name || filterFunder}
                  </strong>
                )}
                <button type="button" className="clear-btn" onClick={clearFilters}>
                  Clear filters
                </button>
              </div>
            )}
          </div>

          {needsFullForRecords && dataLoading ? (
            <div className="patterns-panel">
              <p className="patterns-panel-sub" role="status" style={{ margin: 0 }}>
                Loading matching records…
              </p>
            </div>
          ) : needsFullForRecords && dataError ? (
            <div className="patterns-panel" role="alert">
              <p className="patterns-panel-sub" style={{ margin: 0 }}>
                Could not load records.{" "}
                <button type="button" className="clear-btn" onClick={ensureFullData}>
                  Retry
                </button>
              </p>
            </div>
          ) : filteredRecords.length === 0 ? (
            <div className="patterns-panel">
              <p className="patterns-panel-sub" style={{ margin: 0 }}>
                No checked records match these filters.{" "}
                {hasActiveFilter && (
                  <button type="button" className="clear-btn" onClick={clearFilters}>
                    Clear filter
                  </button>
                )}
              </p>
            </div>
          ) : (
            <div className="record-list">
              {filteredRecords.slice(0, recordLimit).map((r) => {
                const badge = remLabel(r.remediation);
                return (
                  <article key={r.id} className="record-card">
                    <div className="record-sub">
                      <span className={badge.className}>{badge.text}</span>
                      {r.fieldName && (
                        <button
                          type="button"
                          className="pattern-chip"
                          onMouseEnter={ensureFullData}
                          onFocus={ensureFullData}
                          onClick={() => {
                            ensureFullData();
                            setFilterField(r.fieldId || r.fieldName || "");
                            setFilterAnnouncement(`Filtered records below to ${r.fieldName}.`);
                          }}
                        >
                          {r.fieldName}
                        </button>
                      )}
                      {r.journal && <span>{r.journal}</span>}
                      {r.year > 0 && <span>{r.year}</span>}
                      {r.citations !== null && r.citations > 0 && (
                        <span>{r.citations.toLocaleString("en")} citations</span>
                      )}
                    </div>
                    <h3>
                      <a href={r.path}>{r.title}</a>
                    </h3>
                    <div className="chip-row">
                      {r.failureModes.map((modeId) => {
                        const modeObj = report.failureModes.find((m) => m.meta.id === modeId);
                        return (
                          <button
                            key={modeId}
                            type="button"
                            className="pattern-chip"
                            onMouseEnter={ensureFullData}
                            onFocus={ensureFullData}
                            onClick={() => {
                              ensureFullData();
                              setSelectedMode(modeId);
                              setFilterMode(modeId);
                              setFilterAnnouncement(
                                `Filtered records below to ${modeObj?.meta.label || modeId}.`,
                              );
                            }}
                          >
                            {modeObj?.meta.shortLabel || modeId}
                          </button>
                        );
                      })}
                      {r.paperPath && (
                        <a href={r.paperPath} className="pattern-chip">
                          Paper dossier →
                        </a>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {totalMatchingCount > recordLimit && (
            <div>
              <button
                type="button"
                className="pattern-chip"
                onMouseEnter={ensureFullData}
                onFocus={ensureFullData}
                onClick={() => {
                  ensureFullData();
                  setRecordLimit((n) => n + 30);
                }}
              >
                Show more ({totalMatchingCount - recordLimit} remaining)
              </button>
            </div>
          )}
        </section>
      )}

      <footer className="patterns-footer-api">
        <span>Open structured data:</span>
        <a href="/api/patterns">GET /api/patterns (JSON)</a>
        <a href="/api/graph">GET /api/graph (Work graph metadata)</a>
        <a href="/cases">All investigation cases</a>
        <a href="/outcomes">Corrections &amp; responses</a>
      </footer>
    </div>
  );
}
