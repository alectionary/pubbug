import { community } from "@/lib/store";
import { reviewStanding } from "@/lib/domain/result-check";
import { JsonLd } from "@/components/JsonLd";
import {
  DETECTOR_CALIBRATIONS,
  unifiedCases,
} from "@/lib/ledger";
import { getScienceMapSummary } from "@/lib/forensics/science-map";
import { articleJsonLd, breadcrumbJsonLd, buildMetadata } from "@/lib/seo";
import s from "./methodology.module.css";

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
      "Test whether rounding explains the gap. A printed 3.2 could be 3.18; PubBug checks every value that rounds to it.",
  },
  {
    step: "02",
    title: "Show where the numbers came from",
    detail:
      "Each case cites the exact table row, figure panel, or cells and notes what holds. SHA-256 hashes verify archived files.",
  },
  {
    step: "03",
    title: "Invite another explanation",
    detail:
      "Anyone can challenge a finding. A percentage may fit if only patients returning for follow-up were counted.",
  },
  {
    step: "04",
    title: "Check automated reports",
    detail:
      "Before human sign-off, independent AI models test whether the authors’ methods explain the gap.",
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
  const totalMappedDetectors = scienceMapRows.reduce((sum, r) => sum + r.detectorCount, 0);
  const reproducedCount = data ? cases.filter(c => reviewStanding(c, data)?.independent).length : "—";

  return (
    <div className={s.page + " narrow-wide"}>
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

      <section className={s.hero}>
        <div className="eyebrow-row">
          <span className="pill">Methods &amp; calibration</span>
        </div>
        <h1>How PubBug checks a paper</h1>
        <p className={s.lead}>
          If a table lists 3 of 8 patients improved (37.5%) while the text says 75%, both fit if only 4 returned for follow-up. PubBug checks the math, cites the source, and invites counter-explanations.
        </p>
        <div className={s.heroLinks}>
          <a href="/accountability">Ownership, appeals and independent checks</a>
          <a href="/campaigns">Search audit campaigns</a>
          <a href="/api/changes">Revision feed</a>
        </div>
      </section>

      <section className={s.section} aria-label="Case and review counts">
        {!data && <p className={s.offlineNote} role="status">Live review counts are unavailable. The dash marks a missing count.</p>}
        <div className={s.stats}>
          <div className={s.stat}>
            <strong>{totalCases}</strong>
            <span>{data ? "Total cases" : "Saved cases"}</span>
          </div>
          <div className={s.stat}><strong>{cases.filter(c=>c.revised).length}</strong><span>Cases revised by PubBug</span></div>
          <div className={s.stat}><strong>{data?cases.filter(c=>c.challenges).length:"—"}</strong><span>Cases with challenges on this version</span></div>
          <div className={s.stat}>
            <strong>{calibratedCount}</strong>
            <span>Calibrated detectors</span>
          </div>
          <div className={s.stat}>
            <strong>{reproducedCount}</strong>
            <span>Findings with a match independently reproduced by humans</span>
          </div>
        </div>
      </section>

      <section className={s.section}>
        <h2>How to trace a finding</h2>
        <div className={s.stages}>
          {VERIFICATION_STAGES.map((stage) => (
            <article key={stage.step} className={s.stage}>
              <span className={s.stepNum}>{stage.step}</span>
              <h3>{stage.title}</h3>
              <p>{stage.detail}</p>
            </article>
          ))}
        </div>
      </section>

      <section className={s.section}>
        <h2>Detector calibrations</h2>
        <p className={s.sub}>
          Each detector runs on clean controls; every flag is a false positive. Observed flag rates and 95% exact binomial upper bounds appear below.
        </p>
        <div className={s.tableWrap}>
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

      <section className={s.section}>
        <h2>Map of Science coverage ({totalMappedDetectors} detectors across {scienceMapRows.length} domains)</h2>
        <p className={s.sub}>
          All checks allow for rounding. Fields marked “Not yet tested on real papers” pass synthetic tests and still need real-paper false-positive rates.
        </p>
        <div className={s.tableWrap}>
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

      <section className={s.section}>
        <h2>What can these tests tell us?</h2>
        <p className={s.sub}>Controls test single detectors under stated assumptions; low false-alarm rates do not measure how often published claims are wrong.</p>
      </section>
      <section className={s.section}>
        <div className={s.policy}>
          <h2>Evidence and intent</h2>
          <p>
            A mismatch never shows intent; typos, bugs, and omitted steps look identical. PubBug cases never allege misconduct.
          </p>
          <p>
            Check the paper, supplements, and publisher notices first, then post corrections or alternate working on the case.
          </p>
          <div className={s.policyActions}>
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
