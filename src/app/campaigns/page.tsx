import { ArrowRight } from "lucide-react";
import { readings, sample } from "@/lib/domain/second-reading";
import { buildMetadata } from "@/lib/seo";
import runs from "../../../public/scan-coverage.json";
import { campaigns, score } from "@/lib/domain/campaigns";
import { STATIC_CASES } from "@/lib/ledger";
import styles from "./campaigns.module.css";

export const metadata = buildMetadata({
  title: "Audit campaigns",
  description: "Inspect sample selection, review outcomes, exclusions and historical scan coverage.",
  path: "/campaigns",
});

export default async function Campaigns({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const query = String((await searchParams).q || "").trim();
  const match = (s: string) => s.toLowerCase().includes(query.toLowerCase());
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <h1 className={styles.title}>Which papers did we check?</h1>
        <p className={styles.lead}>
          See how each sample was selected, including checks that found no issue. Flags are leads to investigate.
        </p>
      </header>

      <nav className={styles.quickLinks} aria-label="Campaign reports">
        <a className={styles.quickLink} href="/passed">
          <span>See which checks passed and what’s outstanding for each paper</span>
          <ArrowRight size={15} aria-hidden="true" />
        </a>
        <a className={styles.quickLink} href="/second-reading?study=1">
          <span>Review a study question without seeing the finding</span>
          <ArrowRight size={15} aria-hidden="true" />
        </a>
        <a className={styles.quickLink} href="/reports/software-checks">
          <span>Four software errors and the published results we checked</span>
          <ArrowRight size={15} aria-hidden="true" />
        </a>
        <a className={styles.quickLink} href="/reports/percentages">
          <span>How often did the arithmetic match in 100 papers?</span>
          <ArrowRight size={15} aria-hidden="true" />
        </a>
      </nav>

      <form className={styles.searchBar}>
        <input
          type="search"
          name="q"
          className={styles.searchInput}
          aria-label="Search campaigns"
          placeholder="Run, paper, DOI or outcome"
          defaultValue={query}
        />
        <button className="run">Search</button>
        <a className={styles.clearLink} href="/campaigns">Clear</a>
      </form>

      {campaigns.map((c) => {
        const stats = score(c.results);
        const pct = Math.round((c.results.length / Math.max(1, c.sample.length)) * 100);
        const rows = c.sample.flatMap((s) => {
          const item = STATIC_CASES.find((x) => x.caseId === s.caseId);
          const reading = c.id === sample.id && readings.find((r) => r.id === s.caseId);
          const result = c.results.find((r) => r.caseId === s.caseId);
          return match([c.id, s.caseId, s.title, item?.doi, result?.outcome || "awaiting review"].join(" "))
            ? [{ s, item, result, reading }]
            : [];
        });
        return (
          <section key={c.id} id={c.id} className={styles.campaign}>
            <h2 className={styles.campaignTitle}>
              {c.id === sample.id ? "Independent readings of PubBug findings" : c.id}
            </h2>
            <p className={styles.campaignReason}>{c.reason}</p>

            <div className={styles.kpiRow}>
              <div className={styles.kpi}>
                <span className={styles.kpiLabel}>Registered</span>
                <strong className={styles.kpiValue}>{c.registered}</strong>
              </div>
              <div className={styles.kpi}>
                <span className={styles.kpiLabel}>Outcomes recorded</span>
                <strong className={styles.kpiValue}>{c.results.length} / {c.sample.length}</strong>
              </div>
              <div className={styles.kpi}>
                <span className={styles.kpiLabel}>Resolved assessments</span>
                <strong className={styles.kpiValue}>{stats.n}</strong>
              </div>
            </div>

            <div
              className={styles.progressTrack}
              role="progressbar"
              aria-valuenow={pct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Campaign outcome recording progress"
            >
              <div className={styles.progressFill} style={{ width: `${pct}%` }} />
            </div>

            <p className={styles.rateNote}>
              {stats.interval
                ? stats.errors +
                  " material errors in " +
                  stats.n +
                  " resolved assessments (Wilson 95% CI " +
                  stats.interval +
                  "; missing reviews may bias this rate)."
                : "No error rate yet. Unreviewed cases count neither for nor against PubBug."}
            </p>

            <details className={styles.details}>
              <summary>Selection and decision rules</summary>
              <p>
                {c.selection}{" "}
                <a href={"https://github.com/dnncha/pubbug/blob/" + c.frame + "/data/article-openings.json"}>
                  Frozen list
                </a>
              </p>
              <p>{c.checks}</p>
              <p>{c.failure}</p>
              <p>
                Only material errors, supported findings, and wording changes enter the rate. This sample tests PubBug’s work and cannot estimate error rates across science.
              </p>
            </details>

            {c.id === sample.id && (
              <section id="accuracy" className={styles.accuracyBox}>
                <h3>Which parts stood up to review?</h3>
                <p className={styles.rateNote}>
                  Observation, explanation, and consequence are scored separately: reviewers can confirm numbers while rejecting an interpretation. Missing assessments stay unscored.
                </p>
                <div className={styles.accuracyGrid}>
                  {(["observation", "explanation", "consequence"] as const).map((part) => {
                    const scores = c.results.flatMap((r) => (r.assessment ? [r.assessment[part]] : []));
                    return (
                      <div key={part} className={styles.accuracyCell}>
                        <strong>{{ observation: "Observation", explanation: "Explanation", consequence: "Consequence" }[part]}</strong>
                        <span>
                          {scores.length
                            ? (["supported", "unsupported", "uncertain", "not claimed"] as const)
                                .map((value) => scores.filter((s) => s === value).length + " " + value)
                                .join(" · ")
                            : "No assessments yet"}{" "}
                          · {c.sample.length - scores.length} unscored
                        </span>
                      </div>
                    );
                  })}
                </div>
                <a href="/second-reading?study=1">Review a source without seeing our answer</a>
              </section>
            )}

            <p className={styles.matchCount}>{rows.length} matching records</p>
            <div className={styles.recordGrid}>
              {rows.map(({ s, item, result, reading }) => (
                <article key={s.caseId} className={styles.recordCard}>
                  <div className={styles.recordMeta}>
                    <code className={styles.idChip}>{s.caseId}</code>
                    <span className={styles.outcomePill}>{result?.outcome || "Awaiting review"}</span>
                  </div>
                  <h3 className={styles.recordTitle}>{s.title}</h3>
                  {result?.assessment && (
                    <p className={styles.recordLine}>
                      Observation {result.assessment.observation} · Explanation {result.assessment.explanation} · Consequence {result.assessment.consequence}
                    </p>
                  )}
                  {item && (
                    <p className={styles.recordLine}>
                      <code>{item.doi}</code> · <a href={item.canonicalPath}>Current finding</a> ·{" "}
                      {(item.claimRevisionHash ?? null) === s.revision ? (
                        <a href={reading ? reading.path : item.canonicalPath + "#verify"}>Review this version</a>
                      ) : (
                        <strong>Version changed. Review the archived version separately.</strong>
                      )}
                    </p>
                  )}
                  {result && (
                    <p className={styles.recordLine}>
                      {result.reason} · <a href={result.source}>{result.reviewer}</a> · {result.date}
                    </p>
                  )}
                </article>
              ))}
            </div>
          </section>
        );
      })}

      <section className={styles.scansSection}>
        <h2 className={styles.scansTitle}>Earlier Bunsen scans</h2>
        <p className={styles.rateNote}>
          December 2026 retrospective totals only. Papers can recur across runs and carry multiple flags; individual negative results and exclusions are unknown.
        </p>
        <div className={styles.scansList}>
          {runs
            .filter((r) => match(r.name + " " + r.kind))
            .map((r) => (
              <details key={r.name} className={styles.scanItem}>
                <summary>
                  {r.name} · {r.papers.toLocaleString("en")} paper scans
                </summary>
                <p>
                  {r.kind} · {r.checked} items · {r.flags} flags
                </p>
                <code style={{ overflowWrap: "anywhere", fontSize: 12 }}>{r.sha256}</code>
              </details>
            ))}
        </div>
      </section>

      <div className={styles.footerLinks}>
        <a href="/campaigns.json">Download protocols and results</a>
        <a href="/scan-coverage.json">Download historical totals</a>
        <a href="/accountability">Review rules</a>
      </div>
    </div>
  );
}
