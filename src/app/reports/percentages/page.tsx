import { JsonLd } from "@/components/JsonLd";
import { articleJsonLd, breadcrumbJsonLd, buildMetadata } from "@/lib/seo";
import data from "../../../../public/reports/percentages/results.json";
import s from "../trust-in-science/report.module.css";
import table from "./sample.module.css";

const reportTitle = "We checked 100 percentages";
const reportDescription =
  "We took one calculation from each of 100 PLOS One abstracts. See all 100 results and repeat the check.";

export const metadata = buildMetadata({
  title: reportTitle,
  description: reportDescription,
  path: "/reports/percentages",
  ogType: "article",
  ogImage: "/api/og/page-reports-percentages",
});

function group(row: typeof data.sample[number]) {
  if (row.status === "compatible") return "Agrees after rounding";
  if (row.status === "context") return "Qualified wording";
  return row.truncated ? "Fits if digits were dropped" : "Still differs";
}

const groups = ["Agrees after rounding", "Fits if digits were dropped", "Qualified wording", "Still differs"];

export default function Report() {
  return <article className={s.report}>
    <JsonLd
      data={[
        articleJsonLd({
          headline: reportTitle,
          description: reportDescription,
          path: "/reports/percentages",
          imageUrl: "/api/og/page-reports-percentages",
          datePublished: "2026-12-20",
          section: "Reports",
        }),
        breadcrumbJsonLd([
          { name: "PubBug", path: "/" },
          { name: "Reports", path: "/directory" },
          { name: "100 percentages", path: "/reports/percentages" },
        ]),
      ]}
    />
    <div className={s.byline}>PubBug · 20 December 2026</div>
    <h1>We checked 100 percentages</h1>
    <p className={s.deck}>In 93 abstracts, division matched the printed percentage after rounding. What about the other seven?</p>
    <p>Take <a href="https://doi.org/10.1371/journal.pone.0298873">6/42</a> (14.2857%): rounded it is 14.3%, truncated it is 14.2%, matching print. Truncation explains three of the seven.</p>
    <p>Three more used qualifiers: <a href="https://doi.org/10.1371/journal.pone.0311327">152/267</a> (~57%) was written “over 50%”. We set those aside.</p>
    <p>One remained. A <a href="https://doi.org/10.1371/journal.pone.0305808">nerve ultrasound study</a> printed 38 of 53 patients (71.1%). Exact division gives 71.7% rounded or 71.6% truncated.</p>
    <p>Numbers alone cannot tell which figure slipped. Both mean roughly seven in ten patients; we did not test the ultrasound conclusions.</p>
    <figure>
      <h2>Every calculation in the sample</h2>
      {(() => {
        const meta: Record<string, { cls: string; color: string }> = {
          "Agrees after rounding": { cls: table.segOk ?? "", color: "var(--ok)" },
          "Fits if digits were dropped": { cls: table.segTrunc ?? "", color: "var(--green)" },
          "Qualified wording": { cls: table.segQual ?? "", color: "var(--amber)" },
          "Still differs": { cls: table.segDiff ?? "", color: "var(--red)" },
        };
        const counts = groups.map(name => ({
          name,
          rows: data.sample.filter(row => group(row) === name),
        }));
        const summaryLabel = counts.map(({ name, rows }) => `${rows.length} ${name.toLowerCase()}`).join(", ");
        return <>
          <div className={table.barWrap}>
            <div className={table.bar} role="img" aria-label={summaryLabel}>
              {counts.map(({ name, rows }) => (
                <span key={name} className={meta[name]?.cls} style={{ flexGrow: Math.max(rows.length, 0.8) }} title={`${name}: ${rows.length}`} />
              ))}
            </div>
          </div>
          {counts.map(({ name, rows }) => (
            <details key={name} className={table.group}>
              <summary>
                <span className={table.dot} style={{ background: meta[name]?.color }} aria-hidden="true" />
                <span className={table.groupTitle}>{name}</span>
                <strong className={table.groupCount}>{rows.length}</strong>
              </summary>
              <div className={table.tableScroll}>
                <table>
                  <thead><tr><th>Abstract</th><th>Printed</th><th>Division × 100</th></tr></thead>
                  <tbody>{rows.map(row => <tr key={row.doi}>
                    <td><a href={"https://europepmc.org/article/MED/" + row.pmid}>{row.count}/{row.total}</a></td>
                    <td>{row.qualifier ? row.qualifier + " " : ""}{row.reported}%</td>
                    <td>{(100 * row.count / row.total).toFixed(4)}%</td>
                  </tr>)}</tbody>
                </table>
              </div>
            </details>
          ))}
          <figcaption>
            <div className={table.legend} style={{ marginBottom: 8 }}>
              {counts.map(({ name, rows }) => (
                <span key={name}><i style={{ background: meta[name]?.color }} />{name}: <strong>{rows.length}</strong></span>
              ))}
            </div>
            Select a group and fraction to read the abstract. Checks use exact fractions; the right column shows four decimals.
          </figcaption>
        </>;
      })()}
    </figure>
    <p><a href="/passed?task=full">Browse matching papers and open checks</a>.</p>
    <h2>What did we miss?</h2>
    <p>All 100 number combinations appeared verbatim in publisher abstracts (case- and space-insensitive), confirming transcription though not the denominator. <a href="/reports/percentages/verify.py" download>Repeat the publisher check</a> beside the results file.</p>
    <p>Most abstracts split counts and percentages across sentences and were excluded. Our parser requires all three adjacent, and can miss qualifiers or pair mismatched groups.</p>
    <p>This checks one phrasing in one journal and cannot estimate overall error rates.</p>
    <p><a href="/standard/trial#author">Check a sentence</a> or <a href="/second-reading?study=1">check a PubBug finding</a>.</p>
    <section>
      <h2>How we chose the papers</h2>
      <p>We scanned {data.scanned.toLocaleString("en")} 2024 PLOS One MED abstracts on Europe PMC; {data.eligible.length} matched after we added percentage-before-fraction phrasing to reach 100 papers (exploratory).</p>
      <p>We took the first match per abstract, sorted lowercase DOIs by SHA-256, and kept the first 100 without replacement. Matches allow half a unit in the last decimal (ties included) under equal-weight counts; qualifiers like “about” sit separately.</p>
      <p><a href="/reports/percentages/results.json" download>Eligible DOIs &amp; 100 checks</a> · <a href="/reports/percentages/collect.py" download>Get abstracts</a> · <a href="/reports/percentages/sample.mjs" download>Repeat selection</a></p>
      <p>From <a href="https://github.com/dnncha/pubbug">PubBug source</a>, run <code>python3 public/reports/percentages/collect.py</code> (with curl), then <code>node public/reports/percentages/sample.mjs</code>. Check abstract hashes if Europe PMC updates them.</p>
    </section>
  </article>;
}
