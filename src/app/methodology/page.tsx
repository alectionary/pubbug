import { community } from "@/lib/store";
import { reviewStanding } from "@/lib/domain/result-check";
import { JsonLd } from "@/components/JsonLd";
import {
  DETECTOR_CALIBRATIONS,
  unifiedCases,
} from "@/lib/ledger";
import { getScienceMapSummary } from "@/lib/forensics/science-map";
import { articleJsonLd, breadcrumbJsonLd, buildMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

const methodologyTitle = "How PubBug checks a paper";
const methodologyDescription =
  "How PubBug checks a result, measures false alarms and tracks challenges and corrections.";

export const metadata = buildMetadata({
  title: methodologyTitle,
  description: methodologyDescription,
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
      "A case points to the table row, figure panel or spreadsheet cells to check, and notes which conclusions still hold. A SHA-256 fingerprint lets you confirm you have the same archived file.",
  },
  {
    step: "03",
    title: "Invite another explanation",
    detail:
      "Anyone can challenge a finding. A percentage might make sense, for example, if the authors counted only patients who came back for follow-up.",
  },
  {
    step: "04",
    title: "Check automated reports",
    detail:
      "Before a person signs off on an automated report, other AI models look for ways the authors’ methods could explain the result.",
  },
] as const;

function formatRate(value: number | null): string {
  if (value === null) return "—";
  if (value === 0) return "0.00%";
  const pct = value * 100;
  return pct < 0.01 ? `${pct.toFixed(4)}%` : `${pct.toFixed(2)}%`;
}

function calibrationStatusClass(status: string): string {
  if (status === "deterministic-identity" || status === "calibrated") {
    return "pill pill-verified";
  }
  return "pill pill-challenge";
}

function calibrationStatusLabel(status: string): string {
  if (status === "deterministic-identity") return "Exact math check";
  if (status === "calibrated") return "Tested on clean papers";
  if (status === "uncalibrated") return "Not yet tested on real papers";
  return status;
}

export default async function MethodologyPage() {
  const data = await community().catch(() => null);
  const cases = unifiedCases(data);
  const totalCases = cases.length;
  const calibratedCount = DETECTOR_CALIBRATIONS.length;
  const scienceMapRows = getScienceMapSummary(DETECTOR_CALIBRATIONS);
  const totalMappedDetectors = scienceMapRows.reduce((s, r) => s + r.detectorCount, 0);
  const reproducedCount = data ? cases.filter(c => reviewStanding(c, data)?.independent).length : "—";

  return (
    <div className="narrow-wide">
      <JsonLd
        data={[
          articleJsonLd({
            headline: methodologyTitle,
            description: methodologyDescription,
            path: "/methodology",
            imageUrl: "/api/og/page-methodology",
            section: "Methodology",
          }),
          breadcrumbJsonLd([
            { name: "PubBug", path: "/" },
            { name: "Methodology", path: "/methodology" },
          ]),
        ]}
      />

      <section className="method-hero">
        <div className="eyebrow-row">
          <span className="pill">Methods &amp; calibration</span>
        </div>
        <h1>How PubBug checks a paper</h1>
        <p className="page-lead">
          Say a table reports that 3 of 8 patients improved, yet the text says 75%.
          Three divided by eight is 37.5%. If only four patients came back for
          follow-up, both figures could describe the same three people.
        </p>
        <p><a href="/accountability">Ownership, appeals and independent checks</a> · <a href="/campaigns">Search audit campaigns</a> · <a href="/api/changes">Revision feed</a></p>
      </section>

      <section className="section-block" aria-label="Case and review counts">
        {!data && <p role="status">Live review counts are unavailable. The dash marks a missing count.</p>}
        <div className="method-stats">
          <div className="card method-stat">
            <strong>{totalCases}</strong>
            <span>{data ? "Total cases" : "Saved cases"}</span>
          </div>
          <div className="card method-stat"><strong>{cases.filter(c=>c.revised).length}</strong><span>Cases revised by PubBug</span></div>
          <div className="card method-stat"><strong>{data?cases.filter(c=>c.challenges).length:"—"}</strong><span>Cases with challenges on this version</span></div>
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
          We run each check on clean examples that should pass. Every flag there
          counts as a false positive. The table lists how often that happened and
          the highest false-alarm rate consistent with those tests at 95%
          confidence (exact binomial bound).
        </p>
        <div className="method-table-wrap">
          <table className="method-table reading-table">
            <thead>
              <tr>
                <th>Detector</th>
                <th>Method &amp; caveats</th>
                <th>Controls</th>
                <th>False positives</th>
                <th>Flag rate</th>
                <th>95% upper bound</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {DETECTOR_CALIBRATIONS.map((cal) => (
                <tr key={cal.detectorId}>
                  <td data-label="Detector">
                    <code>{cal.detectorId}</code>
                    <div className="method-cell-sub">v{cal.version}</div>
                  </td>
                  <td data-label="Method and caveats">
                    <div>{cal.method || cal.benchmarkCorpusId}</div>
                    {cal.caveats && (
                      <div className="method-cell-sub">{cal.caveats}</div>
                    )}
                  </td>
                  <td data-label="Controls">{cal.negativeControlsTested.toLocaleString()}</td>
                  <td data-label="False positives">
                    {typeof cal.falsePositivesObserved === "number"
                      ? cal.falsePositivesObserved
                      : "—"}
                  </td>
                  <td data-label="False positive rate">{formatRate(cal.empiricalFpr)}</td>
                  <td data-label="95% upper bound">{formatRate(cal.fprUpper95Ci)}</td>
                  <td data-label="Status">
                    <span className={calibrationStatusClass(cal.status)}>
                      {calibrationStatusLabel(cal.status)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="section-block">
        <h2>Map of Science coverage ({totalMappedDetectors} detectors across {scienceMapRows.length} domains)</h2>
        <p className="method-sub">
          Each check allows for rounding. For fields marked “Not yet tested on
          real papers”, we’ve tested invented examples and still need to measure
          false alarms on real papers.
        </p>
        <div className="method-table-wrap">
          <table className="method-table reading-table">
            <thead>
              <tr>
                <th>Discipline</th>
                <th>Checks</th>
                <th>Formats</th>
                <th>Repeatable check</th>
                <th>Calibration</th>
              </tr>
            </thead>
            <tbody>
              {scienceMapRows.map((row) => (
                <tr key={row.id}>
                  <td data-label="Discipline">
                    <div>{row.discipline}</div>
                    <div className="method-cell-sub">{row.subfields.slice(0, 4).join(" · ")}</div>
                  </td>
                  <td data-label="Checks">{row.detectorCount}</td>
                  <td data-label="Formats">{row.supportedFormats.join(", ")}</td>
                  <td data-label="Repeatable check">
                    <span className={row.proofCoverage === "none" ? "pill pill-challenge" : "pill pill-verified"}>
                      {row.proofCoverage}
                    </span>
                  </td>
                  <td data-label="Calibration">
                    <span className={calibrationStatusClass(row.calibrationStatus)}>
                      {calibrationStatusLabel(row.calibrationStatus)}
                    </span>
                    {row.negativeControlsTested !== null && (
                      <div className="method-cell-sub">
                        n={row.negativeControlsTested.toLocaleString()} · 95% CI ≤ {formatRate(row.fprUpper95Ci)}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="section-block">
        <h2>What can these tests tell us?</h2>
        <p>These controls test individual checks under specific assumptions. A low false alarm rate here cannot tell us how often a published interpretation is wrong.</p>
      </section>
      <section className="section-block">
        <div className="card method-policy">
          <h2>Evidence and intent</h2>
          <p>
            A mismatch alone says nothing about intent. A typo, a software bug or
            an omitted method step can look the same. PubBug cases never allege
            misconduct.
          </p>
          <p>
            Check the paper, its supplements and any publisher notices first. If
            you spot a correction or get a different answer, post the link or
            your working on the paper or case.
          </p>
          <div className="actions">
            <a className="cta" href="/cases">
              Browse cases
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
