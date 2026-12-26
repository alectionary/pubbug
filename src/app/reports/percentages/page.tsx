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
    <p className={s.deck}>In 93 cases, dividing one number by the other gave the percentage in the paper, allowing for rounding. What happened in the other seven?</p>
    <p>Take <a href="https://doi.org/10.1371/journal.pone.0298873">6 out of 42</a>. A calculator gives you 14.2857%. Round to one decimal place and you get 14.3%. Stop after the first decimal place and you get 14.2%, the figure in the abstract. Dropping digits could explain three of the seven differences.</p>
    <p>In three more abstracts the words mattered. For example, <a href="https://doi.org/10.1371/journal.pone.0311327">152 out of 267</a> is nearly 57%. The authors said “over 50%”. Our checker set those three aside.</p>
    <p>That left one. In <a href="https://doi.org/10.1371/journal.pone.0305808">a study of nerve ultrasound</a>, the abstract reports that scans showed thickening in 38 of 53 patients, or 71.1%. Divide 38 by 53 and you get 71.7% to one decimal place. Dropping digits gives 71.6%. Neither gives 71.1%.</p>
    <p>The numbers alone can’t settle which figure needs explaining. Either percentage describes about seven in ten people in that group. We didn’t test the authors’ conclusions about ultrasound.</p>
    <figure>
      <h2>Every calculation in the sample</h2>
      {groups.map(name => {
        const rows = data.sample.filter(row => group(row) === name);
        return <details key={name} className={table.group}>
          <summary>{name} <strong>{rows.length}</strong></summary>
          <table>
            <thead><tr><th>Abstract</th><th>Printed</th><th>Division × 100</th></tr></thead>
            <tbody>{rows.map(row => <tr key={row.doi}>
              <td><a href={"https://europepmc.org/article/MED/" + row.pmid}>{row.count}/{row.total}</a></td>
              <td>{row.qualifier ? row.qualifier + " " : ""}{row.reported}%</td>
              <td>{(100 * row.count / row.total).toFixed(4)}%</td>
            </tr>)}</tbody>
          </table>
        </details>;
      })}
      <figcaption>Choose a group, then a fraction to read the abstract. The last column shows four decimal places for comparison. The check uses the exact fraction.</figcaption>
    </figure>
    <p><a href="/passed?task=full">Browse the papers with matching percentages and see what still needs checking</a>.</p>
    <h2>What did we miss?</h2>
    <p>We also looked for each selected number combination in the publisher’s abstract, ignoring spaces and letter case. We found all 100. That confirms the transcription. It can’t establish that we chose the right denominator. <a href="/reports/percentages/verify.py" download>Repeat the publisher check</a> with the results file in the same folder.</p>
    <p>Most abstracts never made it into our sample. Authors often give a percentage in one sentence and the group size in another. Our program needs all three numbers side by side. It can miss a qualifier or pair numbers that belong to different groups.</p>
    <p>This exercise tells us about a particular way of writing a percentage in one journal. It gives us no estimate of how many papers are right or wrong.</p>
    <p><a href="/standard/trial#author">Check a sentence of your own</a> or <a href="/second-reading?study=1">check a PubBug finding</a>.</p>
    <section>
      <h2>How we chose the papers</h2>
      <p>We searched Europe PMC for 2024 PLOS One abstracts in its MED collection. Of {data.scanned.toLocaleString("en")} distinct article DOIs, {data.eligible.length} matched the parser. We expanded our original pattern to include the percentage before the fraction because the first pattern found fewer than 100 papers. This was an exploratory analysis.</p>
      <p>We took the first recognised comparison per abstract, sorted eligible lowercase DOIs by their SHA-256 hashes and kept the first 100 without replacements. A match allows half a unit in the last printed decimal place, including ties. We assumed simple counts with equal weight. We kept phrases like “about” separate.</p>
      <p><a href="/reports/percentages/results.json" download>All eligible DOIs and 100 calculations</a> · <a href="/reports/percentages/collect.py" download>Get abstracts</a> · <a href="/reports/percentages/sample.mjs" download>Repeat selection</a></p>
      <p>From the <a href="https://github.com/dnncha/pubbug">PubBug source</a>, run <code>python3 public/reports/percentages/collect.py</code> in a clean working directory with curl, then <code>node public/reports/percentages/sample.mjs</code>. Europe PMC can update abstracts. Compare each abstract’s digest before interpreting differences.</p>
    </section>
  </article>;
}
