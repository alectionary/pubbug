import { readings, sample } from "@/lib/domain/second-reading";
import { buildMetadata } from "@/lib/seo";
import runs from "../../../public/scan-coverage.json";
import { campaigns, score } from "@/lib/domain/campaigns";
import { STATIC_CASES } from "@/lib/ledger";
import styles from "@/app/investigations/reading.module.css";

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
      <h1>Which papers did we check?</h1>
      <p className="page-lead">
        See how each sample was chosen, including checks that found no problem. A flag is a reason to
        investigate.
      </p>
      <p><a href="/passed">See which checks passed and what’s outstanding for each paper →</a></p>
      <p><a href="/second-reading?study=1">Review a study question without seeing the finding →</a></p>
      <p><a href="/reports/software-checks">Four software errors and the published results we checked</a></p>
      <p><a href="/reports/percentages">How often did the arithmetic match in 100 papers?</a></p>
      <form className="actions">
        <input
          type="search"
          name="q"
          aria-label="Search campaigns"
          placeholder="Run, paper, DOI or outcome"
          defaultValue={query}
        />
        <button className="run">Search</button>
        <a href="/campaigns">Clear</a>
      </form>
      {campaigns.map((c) => {
        const stats = score(c.results);
        const rows = c.sample.flatMap((s) => {
          const item = STATIC_CASES.find((x) => x.caseId === s.caseId);
          const reading = c.id === sample.id && readings.find(r => r.id === s.caseId);
          const result = c.results.find((r) => r.caseId === s.caseId);
          return match([c.id, s.caseId, s.title, item?.doi, result?.outcome || "awaiting review"].join(" "))
            ? [{ s, item, result, reading }]
            : [];
        });
        return (
          <section key={c.id} id={c.id}>
            <h2>{c.id === sample.id ? "Independent readings of PubBug findings" : c.id}</h2>
            <p>{c.reason}</p>
            <p>
              Registered {c.registered} · {c.results.length} of {c.sample.length} outcomes recorded ·{" "}
              {stats.n} resolved assessments
            </p>
            <p>
              {stats.interval
                ? stats.errors +
                  " material errors in " +
                  stats.n +
                  " resolved assessments. Wilson 95% interval " +
                  stats.interval +
                  ". Missing reviews may bias this estimate."
                : "No error rate yet. Unreviewed cases count neither for nor against PubBug."}
            </p>
            <details>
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
                Only material errors, supported findings and wording changes enter the rate. This sample
                concerns PubBug’s own work. It cannot measure errors across science.
              </p>
            </details>
            {c.id === sample.id && <section id="accuracy">
              <h3>Which parts stood up to review?</h3>
              <p>We score the original observation, proposed explanation and claimed consequence separately. A reviewer can confirm the numbers and reject the interpretation. Missing assessments stay unscored.</p>
              {(["observation","explanation","consequence"] as const).map(part => {
                const scores = c.results.flatMap(r=>r.assessment ? [r.assessment[part]] : []);
                return <p key={part}><strong>{{observation:"Observation",explanation:"Explanation",consequence:"Consequence"}[part]}</strong> · {scores.length ? (["supported","unsupported","uncertain","not claimed"] as const).map(value=>scores.filter(s=>s===value).length+" "+value).join(" · ") : "No assessments yet"} · {c.sample.length-scores.length} unscored</p>;
              })}
              <a href="/second-reading?study=1">Review a source without seeing our answer</a>
            </section>}
            <p>{rows.length} matching records</p>
            {rows.map(({ s, item, result, reading }) => (
              <article key={s.caseId} className="card">
                <small>
                  {s.caseId} · {result?.outcome || "Awaiting review"}
                </small>
                <h3>{s.title}</h3>
                {result?.assessment && <p>Observation {result.assessment.observation} · Explanation {result.assessment.explanation} · Consequence {result.assessment.consequence}</p>}
                {item && (
                  <p>
                    {item.doi} · <a href={item.canonicalPath}>Current finding</a> ·{" "}
                    {(item.claimRevisionHash ?? null) === s.revision ? (
                      <a href={reading ? reading.path : item.canonicalPath + "#verify"}>Review this version</a>
                    ) : (
                      <strong>Version changed. Review the archived version separately.</strong>
                    )}
                  </p>
                )}
                {result && (
                  <p>
                    {result.reason} · <a href={result.source}>{result.reviewer}</a> · {result.date}
                  </p>
                )}
              </article>
            ))}
          </section>
        );
      })}
      <h2>Earlier Bunsen scans</h2>
      <p>
        December 2026 · Retrospective totals only. Papers can recur across scans. Several flags can concern
        the same paper. The individual negative results and exclusions are unknown.
      </p>
      {runs
        .filter((r) => match(r.name + " " + r.kind))
        .map((r) => (
          <details key={r.name}>
            <summary>
              {r.name} · {r.papers.toLocaleString("en")} paper scans
            </summary>
            <p>
              {r.kind} · {r.checked} items · {r.flags} flags
            </p>
            <code style={{ overflowWrap: "anywhere" }}>{r.sha256}</code>
          </details>
        ))}
      <p>
        <a href="/campaigns.json">Download protocols and results</a> ·{" "}
        <a href="/scan-coverage.json">Download historical totals</a> ·{" "}
        <a href="/accountability">Review rules</a>
      </p>
    </div>
  );
}
