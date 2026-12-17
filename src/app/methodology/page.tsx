import { JsonLd } from "@/components/JsonLd";
import {
  PRIORITY_META,
  SEVERITY_META,
  isHeadlineFinding,
} from "@/lib/domain/finding-brief";
import {
  DETECTOR_CALIBRATIONS,
  unifiedCases,
  type PriorityTier,
  type StructuralSeverity,
} from "@/lib/ledger";
import { breadcrumbJsonLd, buildMetadata } from "@/lib/seo";

export const metadata = buildMetadata({
  title: "Methodology & detector calibrations",
  description:
    "How PubBug checks published papers: four-stage deterministic verification, empirical detector false-positive rates, severity and priority rubric, and neutral evidence policy.",
  path: "/methodology",
  ogImage: {
    url: "/api/og/page-methodology",
    width: 1200,
    height: 630,
    type: "image/png",
    alt: "PubBug Methodology and Detector Calibrations",
  },
});

const VERIFICATION_STAGES = [
  {
    step: "01",
    title: "Deterministic replay",
    detail:
      "Reported test statistics, percentages, means, confusion matrices, spreadsheet formulas, and PRNG sequences are re-evaluated across full printed rounding intervals before anything enters the ledger.",
  },
  {
    step: "02",
    title: "Source-linked evidence",
    detail:
      "Every case pins exact coordinates (table row, figure panel, workbook sheet, or cell range), SHA-256 archived source artifacts, and an explicit statement of what still stands in the paper.",
  },
  {
    step: "03",
    title: "Independent community verification",
    detail:
      "Open cases invite independent researchers to verify or challenge the discrepancy with competing explanations, alternative denominators, or author clarifications.",
  },
  {
    step: "04",
    title: "Blind cross-model challenge",
    detail:
      "Automated submissions face independent multi-model challenge checks designed to surface benign methodological explanations before human sign-off.",
  },
] as const;

const PRIORITY_ORDER: readonly PriorityTier[] = ["P0", "P1", "P2", "P3"];
const SEVERITY_ORDER: readonly StructuralSeverity[] = [
  "headline-reversing",
  "synthetic-artifact",
  "panel-or-table-integrity",
  "minor-reporting",
];

function formatRate(value: number | null): string {
  if (value === null) return "—";
  if (value === 0) return "0.00%";
  const pct = value * 100;
  return pct < 0.01 ? `${pct.toFixed(4)}%` : `${pct.toFixed(2)}%`;
}

function priorityPillClass(tier: PriorityTier): string {
  if (tier === "P0") return "pill pill-p0";
  if (tier === "P1") return "pill pill-p1";
  if (tier === "P2") return "pill pill-p2";
  return "pill pill-muted";
}

function calibrationStatusClass(status: string): string {
  if (status === "deterministic-identity" || status === "calibrated") {
    return "pill pill-verified";
  }
  return "pill pill-challenge";
}

export default function MethodologyPage() {
  const cases = unifiedCases(null);
  const totalCases = cases.length;
  const headlineCount = cases.filter((c) => isHeadlineFinding(c)).length;
  const p0Count = cases.filter((c) => c.triage?.priorityTier === "P0").length;
  const fullProofCount = cases.filter(
    (c) => c.proofStandard?.completeness.complete,
  ).length;
  const calibratedCount = DETECTOR_CALIBRATIONS.length;
  const reproducedCount = cases.filter((c) => c.status === "reproduced").length;

  return (
    <div className="narrow-wide">
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "PubBug", path: "/" },
          { name: "Methodology", path: "/methodology" },
        ])}
      />

      <section className="method-hero">
        <div className="eyebrow-row">
          <span className="pill">Transparency &amp; calibration</span>
        </div>
        <h1>Methodology &amp; detector calibrations</h1>
        <p className="page-lead">
          PubBug records observable numerical, data-workbook, figure, and code
          discrepancies in published science. Every check is pinned to a primary
          source, evaluated against negative-control benchmarks, and open to
          independent challenge.
        </p>
      </section>

      <section className="section-block" aria-label="Live ledger telemetry">
        <div className="method-stats">
          <div className="card method-stat">
            <strong>{totalCases}</strong>
            <span>Total ledger cases</span>
          </div>
          <div className="card method-stat">
            <strong>{headlineCount}</strong>
            <span>Headline-reversing or synthetic</span>
          </div>
          <div className="card method-stat">
            <strong>{p0Count}</strong>
            <span>Priority P0 findings</span>
          </div>
          <div className="card method-stat">
            <strong>{fullProofCount}</strong>
            <span>5/5 proof-standard cases</span>
          </div>
          <div className="card method-stat">
            <strong>{calibratedCount}</strong>
            <span>Calibrated detectors</span>
          </div>
          <div className="card method-stat">
            <strong>{reproducedCount}</strong>
            <span>Independently reproduced</span>
          </div>
        </div>
      </section>

      <section className="section-block">
        <h2>How PubBug checks a paper</h2>
        <div className="method-stages">
          {VERIFICATION_STAGES.map((stage) => (
            <article key={stage.step} className="card method-stage">
              <span className="method-step-num">{stage.step}</span>
              <h3>{stage.title}</h3>
              <p>{stage.detail}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="section-block">
        <h2>Detector calibrations</h2>
        <p className="method-sub">
          False-positive rates are measured on negative-control corpora before
          detectors screen published papers. Upper 95% confidence bounds use
          Clopper-Pearson binomial intervals.
        </p>
        <div className="method-table-wrap">
          <table className="method-table">
            <thead>
              <tr>
                <th>Detector</th>
                <th>Method &amp; caveats</th>
                <th>Controls</th>
                <th>FP</th>
                <th>Empirical FPR</th>
                <th>95% CI upper</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {DETECTOR_CALIBRATIONS.map((cal) => (
                <tr key={cal.detectorId}>
                  <td>
                    <code>{cal.detectorId}</code>
                    <div className="method-cell-sub">v{cal.version}</div>
                  </td>
                  <td>
                    <div>{cal.method || cal.benchmarkCorpusId}</div>
                    {cal.caveats && (
                      <div className="method-cell-sub">{cal.caveats}</div>
                    )}
                  </td>
                  <td>{cal.negativeControlsTested.toLocaleString()}</td>
                  <td>
                    {typeof cal.falsePositivesObserved === "number"
                      ? cal.falsePositivesObserved
                      : "—"}
                  </td>
                  <td>{formatRate(cal.empiricalFpr)}</td>
                  <td>{formatRate(cal.fprUpper95Ci)}</td>
                  <td>
                    <span className={calibrationStatusClass(cal.status)}>
                      {cal.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="section-block">
        <h2>Severity &amp; priority rubric</h2>
        <div className="method-rubric-grid">
          <div className="card">
            <h3>Structural severity</h3>
            <div className="method-rubric-list">
              {SEVERITY_ORDER.map((key) => {
                const item = SEVERITY_META[key];
                return (
                  <div key={key} className="method-rubric-item">
                    <div className="method-rubric-head">
                      <span
                        className={
                          item.isHeadline
                            ? "pill pill-headline"
                            : "pill pill-muted"
                        }
                      >
                        {item.shortLabel}
                      </span>
                      <strong>{item.label}</strong>
                    </div>
                    <p>{item.description}</p>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="card">
            <h3>Priority tiers</h3>
            <div className="method-rubric-list">
              {PRIORITY_ORDER.map((tier) => {
                const item = PRIORITY_META[tier];
                return (
                  <div key={tier} className="method-rubric-item">
                    <div className="method-rubric-head">
                      <span className={priorityPillClass(tier)}>
                        {item.shortLabel}
                      </span>
                      <strong>{item.label}</strong>
                    </div>
                    <p>{item.description}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      <section className="section-block">
        <div className="card method-policy">
          <h2>Evidence and intent</h2>
          <p>
            PubBug documents observable contradictions, reproducible
            calculations, and verifiable artifact anomalies only. A listing in
            the ledger is never an allegation of misconduct or author intent:
            arithmetic errors, copy-paste mistakes, software bugs, and
            undocumented data processing can produce identical patterns.
          </p>
          <p>
            Always read the original published article, supplementary files, and
            any linked Crossref or publisher notices alongside a PubBug record.
            Authors and readers can challenge any case, post alternative
            calculations, or link official corrections directly on the case and
            paper dossier pages.
          </p>
          <div className="actions">
            <a className="cta" href="/cases">
              Browse investigation cases
            </a>
            <a className="run" href="/moderation">
              Read review policy
            </a>
          </div>
        </div>
      </section>
    </div>
  );
}
