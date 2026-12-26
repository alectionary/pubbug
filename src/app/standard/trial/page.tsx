import { JsonLd } from "@/components/JsonLd"
import { ReadingList } from "@/components/ReadingList"
import { readFileSync } from "node:fs"
import { Author } from "./author"
import { RevealLinks } from "../steps"
import { articleJsonLd, breadcrumbJsonLd, buildMetadata } from "@/lib/seo"
import { Example, Reader, type Paper } from "./reader"
import s from "../standard.module.css"
import { displayNumber } from "./numbers"

const trialTitle = "Check a percentage from a paper"
const trialDescription = "Try a real example, paste your own sentence and see what we learned by checking one result from each of 42 papers."

export const metadata = buildMetadata({
  title: trialTitle,
  description: trialDescription,
  path: "/standard/trial",
  ogType: "article",
  ogImage: "/api/og/page-standard",
})

type RecordBody = Paper["test"]["record"]
type Row = Omit<Paper, "test"> & {
  test: Paper["test"] | RecordBody
  result: {
    before: string
    after: {
      status: string; exact: number; total: number; matched: number; low: number; high: number
      reported: string; unit: string; actual: number
    }
  }
}

function evidence(row: Row) {
  return "recipe" in row.test ? row.test.record : row.test
}

function outcome(row: Row) {
  const a = row.result.after
  if (row.kind === "pdf") return a.matched + " of " + a.total + " drawing points within the limit. The horizontal coordinates agree."
  if (row.kind === "xlsx") return a.matched + " of " + a.total + " within the limit. " + a.exact + " exact after the calculation."
  if (a.status === "manual") return "Needs a human check in both versions."
  if (a.status === "mismatch") return "Both versions give a total of " + a.actual + "."
  const range = a.low === a.high ? displayNumber(a.low) : displayNumber(a.low) + " to " + displayNumber(a.high)
  if (row.id === "PB-002") return "Printed p < 0.001. Allowing for rounding of F gives p between " + displayNumber(a.low) + " and " + displayNumber(a.high) + "."
  if (row.id === "PB-003") return "Nearest percentage for a whole number of people in this group is " + range + "%."
  return "Printed " + a.reported + " " + a.unit + ". Calculated " + range + " " + a.unit + ". " +
    (a.status === "compatible" ? "Compatible after rounding." : "Outside the range under the stated assumptions.")
}

export default function Trial() {
  const rows: Row[] = JSON.parse(readFileSync("public/standard/0.2/trial.json", "utf8"))
  const interactive = rows.filter((row): row is Paper & Row => row.kind !== "pdf" && "recipe" in row.test)
  const example = interactive.find(p => p.id === "SOCIAL")
  if (!example) throw new Error("Missing social science example")
  return <div className={s.page}>
    <JsonLd
      data={[
        articleJsonLd({
          headline: trialTitle,
          description: trialDescription,
          path: "/standard/trial",
          imageUrl: "/api/og/page-standard",
          section: "Open Result Standard",
        }),
        breadcrumbJsonLd([
          { name: "PubBug", path: "/" },
          { name: "Open Result Standard", path: "/standard" },
          { name: "Trial", path: "/standard/trial" },
        ]),
      ]}
    />
    <RevealLinks />
    <div className={s.reading}>
      <div className={s.kicker}><a href="/standard">Open Result Standard</a><a href="#author">Check your own sentence</a></div>
      <h1>Is 13 out of 21 really 62%?</h1>
      <p className={s.lead}>Yes, after rounding. Here’s how to check it.</p>
      <p><a href="https://pubmed.ncbi.nlm.nih.gov/31346273/">Camerer and colleagues</a> repeated 21 social science experiments.
        They counted a result if it was statistically significant and pointed in the same direction as the original.
        Thirteen met that test.</p>
      <Example paper={example} />
      <p><strong>What’s still open?</strong> We took the researchers’ count of 13 as given.
        To check it, you’d need to look at each experiment’s results.</p>
      <div className={s.links}>
        <a className="cta" href="#author">Check a sentence</a>
        <a href="#results">How did PubBug do on 42 papers?</a>
        <a href="#papers">Browse papers</a>
        <a href="#download">Get the tests</a>
      </div>

      <section id="author">
        <h2>Does your percentage add up?</h2>
        <p>Paste a count, a total and a percentage together, like <strong>13 of 21 (62%)</strong>.
          PubBug checks as you type. Your text and files stay on this device.</p>
        <Author />
        <details className={s.fold}>
          <summary>Try this with a colleague</summary>
          <p>Choose one result you can share publicly. Save the comparison and keep the receipt. Give your reader the paper and the question first. Let them record their own answer before they open the file.</p>
          <p>Then open the saved calculation here, compare the inputs with the source and download a review. Keep disagreements with the original file. If you revise the calculation, keep both receipts.</p>
          <a href="/reports/percentages">See how 100 published percentages compared</a>
        </details>
      </section>

      <section><h2>Try another paper or check a spreadsheet</h2>
        <div id="rerun">
          <p>Change a number from a paper, or download a spreadsheet from the publisher and compare the cells yourself.</p>
          <Reader papers={interactive} />
        </div>
      </section>

      <section id="results">
        <h2>What did our checker miss?</h2>
        <p>We chose one calculation or comparison from each of 42 papers already on PubBug.
          The first version could run just two. After we worked through the examples, it could run all 42.</p>
        <p><strong>That tells us which checks the software can run.</strong> A check can finish and find a mismatch.
          We haven’t verified 42 papers.</p>

        <section><h3>A correct total hid an impossible count</h3>
          <p>Imagine counting matches in two sets of 20 rows. You get 20 in each. Now change the counts to 19 and 21.
            The total is still 40. But how could 21 rows match when there are only 20?</p>
          <p>We tried that change ourselves in our summary of <a href="#BSN-P-36F657D3">a published spreadsheet</a>.
            The original file has seven pairs of columns. All 20 rows match in each pair.
            We edited the first two counts, leaving the total at 140. The old checker accepted it.</p>
          <p>Now PubBug reads the cells directly. That tells us which values match.
            Shared measurements could explain the agreement. The file alone can’t tell us why it happened.</p>
        </section>

        <section><h3>“More than 9 out of 10” can mean 94%</h3>
          <p>Our first reader treated “more than 9 out of 10” as exactly 90%. So it questioned a perfectly plausible
            94% in <a href="https://pubmed.ncbi.nlm.nih.gov/39229785/">a published summary</a>.
            Now it asks for the exact counts.</p>
          <p>We found this while reading 100 other abstracts. In 91, the percentage fit after rounding.
            Five more fit if the writer dropped the extra digits. This wording explained one more.
            Three still need a closer look.</p>
          <p className={s.note}>We searched 4,414 abstracts from <a href="https://europepmc.org/">Europe PMC</a>
            {" "}and took the first eligible comparison in each of 100 papers. The search favored one English phrasing
            in open-access articles from 2024. We changed our rules as we read, so this sample can’t tell us how common errors are.</p>
          <a href="/standard/0.2/abstracts.json" download>Get all 100 excerpts and checks</a>
        </section>

        <section><h3>How we tested the checker on 42 papers</h3>
          <p>We counted a check if the software could run it from the supplied numbers or files, whatever the answer.</p>
          {([["Original version", 2], ["First run on all 42", 34], ["After fixing the gaps", 42]] as const).map(([label, count]) =>
            <div key={label}>
              <div className={s.measure}>{label}<strong>{count} of 42</strong></div>
              <div className={s.track}><div style={{width: count / 42 * 100 + "%"}} /></div>
            </div>)}
          <p>On the first 31 papers, we went from 2 to 24 checks. We froze the rules and tried 11 more papers.
            The new checker handled 10 of those 11. The original handled none.</p>
          <p>We used the eight remaining examples to add checks for percentages of whole people, F statistics,
            two-by-two tables, predictive values and points drawn in a PDF.
            By the final run we’d seen every example. This leaves us with an open question. How well will the checker do on unfamiliar papers?</p>
          <h3>What counted as a match?</h3>
          <p><strong>21 spreadsheets.</strong> We confirmed each file matched the publisher copy we recorded.
            Across 30 pairs of columns, all 19,639 comparisons fell within the limits we chose in advance.
            Only 10,468 matched exactly after scaling and shifting the values.</p>
          <p>In <a href="#BSN-P-62CF22AC">one spreadsheet</a> all 985 rows met the limit, yet none matched exactly.
            Readers can inspect the limits below and judge whether they make sense for those measurements.</p>
          <p><strong>20 printed results.</strong> We copied the numbers by hand. Each calculation differed from the printed result under our assumptions.
            Other interpretations may fit. <a href="#PB-001">One case concerns an earlier version that was corrected.</a></p>
          <p><strong>One PDF.</strong> After allowing for the stated shift and margin, two lines in <a href="#BSN-P-27B95CBB">a figure</a>
            {" "}agreed at all 1,590 positions. We’d need the original measurements to check how the researchers made the figure.</p>
          <h3>Could the checker catch changes we made?</h3>
          <p>Shifting a column down one row broke the match in all 30 pairs. The checker stopped when we altered any of the 21 files.</p>
          <p>For eight methods, we made 1,600 examples with known answers. The checker accepted all 1,600 and flagged all
            1,600 deliberately wrong versions. Three extra percentages from published studies, including the example above,
            also agreed after rounding. <a href="https://github.com/dnncha/pubbug/blob/main/scripts/check-open-result-reference.py">See the reference calculations</a>.</p>
        </section>

        <section id="papers"><h2>Browse the 42 papers and 3 extra examples</h2>
          <div>
            <p>Bunsen supplied the spreadsheet comparisons. PubBug chose the printed comparisons.
              We used AI to help prepare the examples. Each result links to its source and lists the assumptions we used.</p>
            <div className={s.links}>
              <a href="#xlsx">Spreadsheets</a><a href="#print">Printed results</a><a href="#pdf">PDF</a><a href="#control">Extra examples</a>
            </div>
            {Object.entries({xlsx:"21 spreadsheets",print:"20 printed results",pdf:"One figure",control:"Three extra examples"}).map(([kind,label]) =>
              <div key={kind} id={kind}>
                <h3>{label}</h3>
                <div className={s.papers}>
                <ReadingList label={kind === "xlsx" ? "spreadsheets" : "results"}
                  anchors={rows.filter(row => row.kind === kind).map(row => row.id)}
                  terms={rows.filter(row => row.kind === kind).map(row => [row.title,row.doi,row.id].join(" "))}>
                {rows.filter(row => row.kind === kind).map(row => {
                  const record = evidence(row)
                  const c = record.claims[0]
                  const source = record.sources[0]
                  return <article key={row.id} id={row.id}>
                    <h4>{row.title}</h4>
                      <p>{kind === "xlsx" || kind === "pdf" ? c.method : c.statement}</p>
                      <p><strong>{outcome(row)}</strong></p>
                      <p>{c.assumptions[0]}</p>
                      <p><a href={"https://doi.org/" + row.doi}>Read the paper</a> · <a href={source.url}>{source.locator}</a></p>
                      <small><a href={"#" + row.id}>{row.id}</a> · {row.cohort} · {row.result.before === "manual" ? "Needed manual review in 0.1" : "Ran in 0.1"}</small>
                  </article>
                })}
                </ReadingList>
                </div>
              </div>)}
          </div>
        </section>

        <section id="download"><h2>Download the tests and run them offline</h2>
          <p>The kit includes the tests, results and links to the publisher files. Download those files separately.
            You’ll need Node.js 22 or later. Spreadsheets also need Python 3.10 or later. The PDF needs pypdf.</p>
          <div className={s.links}>
            <a href="/standard/trial/kit.zip" download>Download the trial kit</a>
            <a href="/standard/0.2/trial.json" download>Results as JSON</a>
            <a href="/standard/0.2/spec.md">Methods and limits</a>
          </div>
          <p className={s.note}>Version 0.2 adds a calculation to the <a href="/standard/kit.zip">original 0.1 record</a>.
            Each result file says whether we checked a workbook or used numbers we copied.</p>
        </section>
      </section>
    </div>
  </div>
}
