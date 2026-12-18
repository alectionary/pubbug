import { community } from "@/lib/store";
import { reviewStanding } from "@/lib/domain/result-check";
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
    "See how PubBug checks a result, tests for false alarms and decides which findings need review first.",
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
    title: "Repeat the calculation",
    detail:
      "Could rounding explain the difference? If a paper reports 3.2, the original value might have been 3.18. PubBug checks the range of values that could round to the printed number.",
  },
  {
    step: "02",
    title: "Show where the numbers came from",
    detail:
      "A case points readers to the table row, figure panel or spreadsheet cells they need to check. It explains which conclusions still hold. A digital fingerprint (SHA-256) lets readers verify a copy of an archived file.",
  },
  {
    step: "03",
    title: "Invite another explanation",
    detail:
      "Anyone can challenge a finding. For example, a percentage may make sense if the authors counted only the patients who returned for a follow-up visit.",
  },
  {
    step: "04",
    title: "Check automated reports",
    detail:
      "Before a person signs off on an automated report, other AI models independently look for ways the authors’ methods could explain the result.",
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

export default async function MethodologyPage() {
  const data = await community().catch(() => null);
  const cases = unifiedCases(data);
  const totalCases = cases.length;
  const headlineCount = cases.filter((c) => isHeadlineFinding(c)).length;
  const p0Count = cases.filter((c) => c.triage?.priorityTier === "P0").length;
  const fullProofCount = cases.filter(
    (c) => c.proofStandard?.completeness.complete,
  ).length;
  const calibratedCount = DETECTOR_CALIBRATIONS.length;
  const reproducedCount = data ? cases.filter(c => reviewStanding(c, data)?.independent).length : "Unavailable";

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
        <h1>How PubBug checks a paper</h1>
        <p className="page-lead">
          Suppose a table says that 3 of 8 patients improved. The paper gives 75%. Dividing
          3 by 8 gives 37.5%. Which patients did the authors count? If only four
          returned for follow-up, both percentages could describe the same three people.
        </p>
      </section>

      <section className="section-block" aria-label="Case and review counts">
        <div className="method-stats">
          <div className="card method-stat">
            <strong>{totalCases}</strong>
            <span>Total cases</span>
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
            <span>Findings with a match independently reproduced by humans</span>
          </div>
        </div>
      </section>

      <section className="section-block">
        <h2>How to trace a finding</h2>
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
          We test each check on examples that should pass. When the check flags
          one, that counts as a false positive. The table shows how often this
          happened and the upper 95% confidence bound for that rate. We use
          the Clopper-Pearson method to calculate the bound.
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
        <h2>How we rate findings and set priorities</h2>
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
            A mismatch alone tells us nothing about intent. A copying error, a
            software bug or a step the authors left out of the methods can all
            produce the same pattern. A PubBug case makes no allegation of misconduct.
          </p>
          <p>
            Check the original paper, its supplements and any publisher notices.
            If you find a correction or get a different answer, share the link or
            show your calculation in the discussion on the paper or case.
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
