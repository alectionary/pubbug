"use client";
import { useId, useState } from "react";
import runs from "../../public/scan-coverage.json";
import s from "./Coverage.module.css";

type Run = (typeof runs)[number];
type GroupKey = "Data" | "Statistics" | "Figures" | "Methods" | "Community";

export type CoverageGroups = Partial<Record<GroupKey, number>>;
export type YearBucket = { label: string; fullLabel: string; count: number };

function sum(list: Run[], field: "papers" | "checked" | "flags") {
  return list.reduce((n, r) => n + r[field], 0);
}

const fmt = (n: number) => n.toLocaleString("en-US");
const sortedRuns = [...runs].toSorted((a, b) => b.flags - a.flags);
const figureRuns = sortedRuns.filter((r) => r.kind === "Figures");
const fileRuns = sortedRuns.filter((r) => r.kind === "Files");
const totalPapers = sum(runs, "papers");
const totalChecked = sum(runs, "checked");
const totalFlags = sum(runs, "flags");
const figChecked = sum(figureRuns, "checked");
const fileChecked = sum(fileRuns, "checked");
const figFlags = sum(figureRuns, "flags");
const fileFlags = sum(fileRuns, "flags");
const figCheckedPct = Math.round((figChecked / totalChecked) * 100);
const fileCheckedPct = 100 - figCheckedPct;
const figFlagsPct = Math.round((figFlags / totalFlags) * 100);
const fileFlagsPct = 100 - figFlagsPct;
const figOneIn = Math.round(figChecked / figFlags);
const fileOneIn = Math.round(fileChecked / fileFlags);
const fileRatePct = ((fileFlags / fileChecked) * 100).toFixed(1);
const figRatePct = ((figFlags / figChecked) * 100).toFixed(1);
const rateRatio = ((fileFlags / fileChecked) / (figFlags / figChecked)).toFixed(1);

const EMPTY_GROUPS: CoverageGroups = {};
const EMPTY_YEARS: YearBucket[] = [];
const GROUP_KEYS: GroupKey[] = ["Data", "Statistics", "Community", "Figures", "Methods"];
const GROUP_META: Record<GroupKey, { label: string; tone: string }> = {
  Data: { label: "Spreadsheets & data", tone: s.toneData ?? "" },
  Statistics: { label: "Math & statistics", tone: s.toneStatistics ?? "" },
  Community: { label: "Reader tips", tone: s.toneCommunity ?? "" },
  Figures: { label: "Figures & images", tone: s.toneFigures ?? "" },
  Methods: { label: "Methods & text", tone: s.toneMethods ?? "" },
};

export function Coverage({
  published,
  corrected,
  retracted = 0,
  cleanPasses = 0,
  groups = EMPTY_GROUPS,
  years = EMPTY_YEARS,
}: {
  published: number;
  corrected: number;
  retracted?: number;
  cleanPasses?: number;
  groups?: CoverageGroups;
  years?: YearBucket[];
}) {
  const [open, setOpen] = useState(false);
  const [showRaw, setShowRaw] = useState(false);
  const [activeYear, setActiveYear] = useState<string | null>(null);
  const panelId = useId();
  const toggleId = useId();

  const groupRows = GROUP_KEYS
    .map((key) => ({
      key,
      label: GROUP_META[key].label,
      tone: GROUP_META[key].tone,
      count: groups[key] ?? 0,
    }))
    .filter((row) => row.count > 0)
    .toSorted((a, b) => b.count - a.count);
  const maxGroup = Math.max(1, ...groupRows.map((row) => row.count));
  const maxYear = Math.max(1, ...years.map((bucket) => bucket.count));
  const selectedBucket = years.find((b) => b.label === activeYear) ?? null;

  return (
    <section className={s.shell} data-open={open} aria-label="Scan coverage and state of affairs">
      <button
        type="button"
        className={s.header}
        aria-expanded={open}
        aria-controls={panelId}
        aria-labelledby={toggleId}
        onClick={() => setOpen((v) => !v)}
      >
        <span className={s.metrics}>
          <span className={s.metricGroup}>
            <span className={s.metric}>
              <span className={s.metricValue}>{fmt(totalPapers)}</span>
              <span className={s.metricLabel}>Paper scans</span>
            </span>
            {cleanPasses > 0 ? (
              <span className={s.metric}>
                <span className={`${s.metricValue} ${s.metricGreen}`}>{fmt(cleanPasses)}</span>
                <span className={s.metricLabel}>Passed scans</span>
              </span>
            ) : (
              <span className={s.metric}>
                <span className={s.metricValue}>{fmt(totalFlags)}</span>
                <span className={s.metricLabel}>Flagged leads</span>
              </span>
            )}
          </span>
          <span className={s.metricGroup}>
            <span className={s.metric}>
              <span className={s.metricValue}>{fmt(published)}</span>
              <span className={s.metricLabel}>Published cases</span>
            </span>
            <span className={s.metric}>
              <span className={s.metricValue}>{fmt(corrected)}</span>
              <span className={s.metricLabel}>Corrected cases</span>
            </span>
          </span>
        </span>
        <span className={s.toggle}>
          <span id={toggleId}>How we count</span>
          <span className={s.toggleIcon} aria-hidden="true">
            {open ? "−" : "+"}
          </span>
        </span>
      </button>

      {open && (
        <div id={panelId} className={s.drawer}>
          <div className={s.grid}>
            <div className={s.card}>
              <h3 className={s.cardTitle}>What our scans flag</h3>
              <div className={s.trackList}>
                <div className={s.trackBlock}>
                  <div className={s.trackHead}>
                    <span className={s.trackName}>
                      <span className={`${s.dot} ${s.dotFiles}`} aria-hidden="true" />
                      Spreadsheets &amp; data files
                    </span>
                    <span className={`${s.trackRate} ${s.rateFiles}`}>
                      1 in {fileOneIn} flagged <span className={s.ratePct}>({fileRatePct}%)</span>
                    </span>
                  </div>
                  <p className={s.trackDesc}>
                    Copied or rescaled columns, shifted curves, live <code>RAND()</code> formulas,
                    and tables that don’t add up.
                  </p>
                  <div className={s.trackSub}>
                    {fmt(fileChecked)} files checked · {fmt(fileFlags)} flags
                  </div>
                </div>

                <div className={s.trackBlock}>
                  <div className={s.trackHead}>
                    <span className={s.trackName}>
                      <span className={`${s.dot} ${s.dotFigures}`} aria-hidden="true" />
                      Paper figures
                    </span>
                    <span className={`${s.trackRate} ${s.rateFigures}`}>
                      1 in {figOneIn} flagged <span className={s.ratePct}>({figRatePct}%)</span>
                    </span>
                  </div>
                  <p className={s.trackDesc}>
                    Duplicated, cropped, flipped, or overlapping image panels inside the same paper.
                  </p>
                  <div className={s.trackSub}>
                    {fmt(figChecked)} figures checked · {fmt(figFlags)} flags
                  </div>
                </div>
              </div>

              <div className={s.bars}>
                <div className={s.barGroup}>
                  <span className={s.barMeta}>Items scanned ({fmt(totalChecked)})</span>
                  <div
                    className={s.barTrack}
                    role="img"
                    aria-label={`${figCheckedPct}% figures (${fmt(figChecked)}), ${fileCheckedPct}% supplementary files (${fmt(fileChecked)})`}
                  >
                    <span className={s.segFigures} style={{ width: `${figCheckedPct}%` }}>
                      {figCheckedPct}% Figures
                    </span>
                    <span className={`${s.segFiles} ${s.segFilesShort}`} style={{ width: `${fileCheckedPct}%` }}>
                      {fileCheckedPct}%<span className={s.segFilesUnit}>{"\u00a0"}Files</span>
                    </span>
                  </div>
                </div>

                <div className={s.barGroup}>
                  <span className={s.barMeta}>Flags raised ({fmt(totalFlags)})</span>
                  <div
                    className={s.barTrack}
                    role="img"
                    aria-label={`${figFlagsPct}% from figures (${fmt(figFlags)}), ${fileFlagsPct}% from supplementary files (${fmt(fileFlags)})`}
                  >
                    <span className={s.segFigures} style={{ width: `${figFlagsPct}%` }}>
                      {figFlagsPct}% Figures
                    </span>
                    <span className={s.segFiles} style={{ width: `${fileFlagsPct}%` }}>
                      {fileFlagsPct}% Files
                    </span>
                  </div>
                </div>

                <p className={s.barCaption}>
                  Spreadsheets are {fileCheckedPct}% of scanned items yet raise {fileFlagsPct}% of
                  flags ({rateRatio}× the figure rate).
                </p>
              </div>
            </div>

            <div className={s.card}>
              <h3 className={s.cardTitle}>Inside the {fmt(published)} published cases</h3>

              {groupRows.length > 0 && (
                <>
                  <h4 className={s.subTitle}>By type of issue</h4>
                  <ul className={s.typeList}>
                    {groupRows.map((row) => (
                      <li key={row.key}>
                        <a className={s.typeRow} href={`/cases?group=${encodeURIComponent(row.key)}`}>
                          <span className={s.typeLabel}>{row.label}</span>
                          <span className={s.typeTrack} aria-hidden="true">
                            <span
                              className={`${s.typeFill} ${row.tone}`}
                              style={{ width: `${Math.round((row.count / maxGroup) * 100)}%` }}
                            />
                          </span>
                          <span className={s.typeCount}>{fmt(row.count)}</span>
                        </a>
                      </li>
                    ))}
                  </ul>
                </>
              )}

              {years.length > 0 && (
                <div className={s.yearSection}>
                  <div className={s.yearHead}>
                    <h4 className={s.subTitle} style={{ margin: 0 }}>
                      Publication year of audited papers
                    </h4>
                    {selectedBucket && (
                      <span className={s.yearHint}>
                        {selectedBucket.fullLabel}: {fmt(selectedBucket.count)}{" "}
                        {selectedBucket.count === 1 ? "case" : "cases"}
                      </span>
                    )}
                  </div>
                  <div className={s.yearChart} role="group" aria-label="Cases by publication year">
                    {years.map((bucket, idx) => {
                      const isPeak = bucket.count === maxYear;
                      const heightPct = bucket.count > 0 ? Math.max(8, Math.round((bucket.count / maxYear) * 100)) : 2;
                      const isActive = activeYear === bucket.label;
                      return (
                        <button
                          key={bucket.label}
                          type="button"
                          className={s.yearCol}
                          data-peak={isPeak}
                          data-bucket={idx === 0 ? "older" : "single"}
                          aria-pressed={isActive}
                          aria-label={`${bucket.fullLabel}: ${bucket.count} ${bucket.count === 1 ? "case" : "cases"}`}
                          title={`${bucket.fullLabel}: ${bucket.count}`}
                          onMouseEnter={() => setActiveYear(bucket.label)}
                          onMouseLeave={() => setActiveYear(null)}
                          onClick={() => setActiveYear(isActive ? null : bucket.label)}
                        >
                          <span className={s.yearBarWrap}>
                            {isPeak && (
                              <span className={s.yearPeak} aria-hidden="true">
                                {bucket.count}
                              </span>
                            )}
                            <span
                              className={s.yearBar}
                              style={{ height: `${heightPct}%` }}
                              aria-hidden="true"
                            />
                          </span>
                          <span className={s.yearLabel}>{bucket.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className={s.foot}>
            <p className={s.footNote}>
              Papers can appear in several sweeps, many flags prove benign on inspection, and{" "}
              <a href="/cases">published cases</a> also include reader tips, {fmt(corrected)}{" "}
              <a href="/outcomes">corrections</a>
              {retracted > 0 ? `, and ${fmt(retracted)} retractions` : ""}.
            </p>
            <div className={s.footLinks}>
              <a href="/scans">Scan index</a>
              <span className={s.sep} aria-hidden="true">
                ·
              </span>
              <a href="/campaigns">Campaigns</a>
              <span className={s.sep} aria-hidden="true">
                ·
              </span>
              <a href="/accountability">Decisions</a>
              <span className={s.sep} aria-hidden="true">
                ·
              </span>
              <button
                type="button"
                className={s.rawBtn}
                aria-expanded={showRaw}
                onClick={() => setShowRaw((v) => !v)}
              >
                {showRaw ? "Hide scan runs" : `${runs.length} scan runs`}
              </button>
              <span className={s.sep} aria-hidden="true">
                ·
              </span>
              <a href="/scan-coverage.json">
                Download the scan totals by run
                <span className={s.jsonBadge}>JSON</span>
              </a>
            </div>
          </div>

          {showRaw && (
            <div className={s.rawWrap}>
              <table className={s.rawTable}>
                <thead>
                  <tr>
                    <th scope="col">Run</th>
                    <th scope="col">Material</th>
                    <th scope="col">Papers</th>
                    <th scope="col">Items</th>
                    <th scope="col">Flags</th>
                    <th scope="col">Rate</th>
                    <th scope="col">SHA-256</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedRuns.map((run) => (
                    <tr key={run.name}>
                      <td>{run.name}</td>
                      <td>{run.kind}</td>
                      <td>{fmt(run.papers)}</td>
                      <td>{fmt(run.checked)}</td>
                      <td>{fmt(run.flags)}</td>
                      <td>{((run.flags / run.checked) * 100).toFixed(1)}%</td>
                      <td>{run.sha256.slice(0, 12)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
