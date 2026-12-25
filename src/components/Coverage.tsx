"use client";
import { useId, useState } from "react";
import { ArrowRight } from "lucide-react";
import runs from "../../public/scan-coverage.json";
import s from "./Coverage.module.css";

type Run = (typeof runs)[number];
type Filter = "all" | "Figures" | "Files";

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
const rateRatio = ((fileFlags / fileChecked) / (figFlags / figChecked)).toFixed(1);
const maxRunRate = Math.max(...runs.map((r) => r.flags / r.checked));

export function Coverage({
  published,
  corrected,
  retracted = 0,
}: {
  published: number;
  corrected: number;
  retracted?: number;
}) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [selected, setSelected] = useState<string | null>(null);
  const panelId = useId();
  const toggleId = useId();

  const visibleRuns =
    filter === "all" ? sortedRuns : filter === "Figures" ? figureRuns : fileRuns;

  return (
    <section className={s.shell} data-open={open} aria-label="Scan coverage and counting rules">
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
            <span className={s.metric}>
              <span className={s.metricValue}>{fmt(totalFlags)}</span>
              <span className={s.metricLabel}>Automated flags</span>
            </span>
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
              <div className={s.cardTop}>
                <h3 className={s.cardTitle}>Where automated flags come from</h3>
                <div className={s.legend} aria-hidden="true">
                  <span className={s.legendItem}>
                    <span className={`${s.dot} ${s.dotFigures}`} />
                    Figures
                  </span>
                  <span className={s.legendItem}>
                    <span className={`${s.dot} ${s.dotFiles}`} />
                    Files
                  </span>
                </div>
              </div>

              <div className={s.bars}>
                <div className={s.barRow}>
                  <span className={s.barMeta}>Checked items ({fmt(totalChecked)})</span>
                  <div
                    className={s.barTrack}
                    role="img"
                    aria-label={`${figCheckedPct}% figures (${fmt(figChecked)}), ${fileCheckedPct}% supplementary files (${fmt(fileChecked)})`}
                  >
                    <span className={s.segFigures} style={{ width: `${figCheckedPct}%` }}>
                      {figCheckedPct}% Figures
                    </span>
                    <span
                      className={`${s.segFiles} ${fileCheckedPct < 24 ? s.segNarrow : ""}`}
                      style={{ width: `${fileCheckedPct}%` }}
                    >
                      {fileCheckedPct >= 24 ? `${fileCheckedPct}% Files` : `${fileCheckedPct}%`}
                    </span>
                  </div>
                </div>
                <div className={s.barRow}>
                  <span className={s.barMeta}>Automated flags ({fmt(totalFlags)})</span>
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
              </div>

              <p className={s.callout}>
                Supplementary files make up <strong>{fileCheckedPct}%</strong> of checked items and
                produce <strong>{fileFlagsPct}%</strong> of flags (1 in {fileOneIn} files vs 1 in{" "}
                {figOneIn} figures, an <strong>{rateRatio}×</strong> rate).
              </p>

              <div className={s.tabs} role="group" aria-label="Filter scan runs by material">
                {(
                  [
                    ["all", `All ${runs.length} runs`],
                    ["Figures", `Figures (${figureRuns.length})`],
                    ["Files", `Files (${fileRuns.length})`],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className={s.tab}
                    aria-pressed={filter === key}
                    onClick={() => setFilter(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className={s.runHead} aria-hidden="true">
                <span>Run</span>
                <span>Items</span>
                <span>Flags</span>
                <span>Rate</span>
              </div>
              <ul className={s.runList}>
                {visibleRuns.map((run) => {
                  const rate = (run.flags / run.checked) * 100;
                  const fillPct = Math.max(8, Math.round((run.flags / run.checked / maxRunRate) * 100));
                  const isSelected = selected === run.name;
                  return (
                    <li key={run.name} className={s.runItem}>
                      <button
                        type="button"
                        className={s.runRow}
                        aria-expanded={isSelected}
                        onClick={() => setSelected(isSelected ? null : run.name)}
                      >
                        <span className={s.runName} title={run.name}>
                          <span
                            className={`${s.dot} ${run.kind === "Figures" ? s.dotFigures : s.dotFiles}`}
                            aria-hidden="true"
                          />
                          <span className={s.runSlug}>{run.name}</span>
                        </span>
                        <span className={s.runNum}>{fmt(run.checked)}</span>
                        <span className={s.runNum}>{fmt(run.flags)}</span>
                        <span className={s.runRate}>
                          <span className={s.miniTrack} aria-hidden="true">
                            <span
                              className={`${s.miniFill} ${run.kind === "Figures" ? s.miniFigures : s.miniFiles}`}
                              style={{ width: `${fillPct}%` }}
                            />
                          </span>
                          <span className={s.rateLabel}>{rate.toFixed(1)}%</span>
                        </span>
                      </button>
                      {isSelected && (
                        <div className={s.runDetail}>
                          <span>
                            {fmt(run.papers)} paper scans · {run.kind.toLowerCase()}
                          </span>
                          <code>sha256 {run.sha256.slice(0, 16)}</code>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
              <div className={s.runFoot}>
                December 2026 sweeps · {fmt(sum(visibleRuns, "papers"))} paper scans · Select a run
                for its SHA-256 hash
              </div>
            </div>

            <div className={s.card}>
              <h3 className={s.editorialTitle}>Why you can’t divide these totals</h3>
              <ol className={s.points}>
                <li className={s.point}>
                  <span className={s.pointNum} aria-hidden="true">
                    1
                  </span>
                  <p className={s.pointText}>
                    <strong>Overlapping sweeps:</strong> one paper can enter several December scans
                    and raise several flags. Each pass counts separately.
                  </p>
                </li>
                <li className={s.point}>
                  <span className={s.pointNum} aria-hidden="true">
                    2
                  </span>
                  <p className={s.pointText}>
                    <strong>Leads before review:</strong> automated checks flag anomalies in figures
                    and spreadsheets. Many prove benign once a human inspects the source.
                  </p>
                </li>
                <li className={s.point}>
                  <span className={s.pointNum} aria-hidden="true">
                    3
                  </span>
                  <p className={s.pointText}>
                    <strong>Outside sources:</strong> the {fmt(published)}{" "}
                    <a href="/cases">published cases</a> also include reader tips, direct checks,{" "}
                    {fmt(corrected)} <a href="/outcomes">journal corrections</a>
                    {retracted > 0 ? `, and ${fmt(retracted)} retractions` : ""}. Some corrections
                    predate PubBug.
                  </p>
                </li>
              </ol>

              <div className={s.links}>
                <a className={s.linkRow} href="/campaigns">
                  <span className={s.linkLabel}>
                    Inspect campaigns and negative results
                    <ArrowRight size={14} className={s.arrow} aria-hidden="true" />
                  </span>
                </a>
                <a className={s.linkRow} href="/accountability">
                  <span className={s.linkLabel}>
                    Review PubBug’s decisions
                    <ArrowRight size={14} className={s.arrow} aria-hidden="true" />
                  </span>
                </a>
                <a className={s.linkRow} href="/scan-coverage.json">
                  <span className={s.linkLabel}>
                    Download the scan totals by run
                    <ArrowRight size={14} className={s.arrow} aria-hidden="true" />
                  </span>
                  <span className={s.jsonBadge}>JSON</span>
                </a>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
