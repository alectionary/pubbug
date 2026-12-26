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
      <p className={s.lead}>Yes, after rounding. Try it below.</p>
      <p><a href="https://pubmed.ncbi.nlm.nih.gov/31346273/">Camerer and colleagues</a> repeated 21 social science experiments; 13 showed a statistically significant effect in the original direction.</p>
      <Example paper={example} />
      <p><strong>What stays open?</strong> We accepted the count of 13; checking it means reviewing each experiment’s data.</p>
      <div className={s.links}>
        <a className="cta" href="#author">Check a sentence</a>
        <a href="#results">How did PubBug do on 42 papers?</a>
        <a href="#papers">Browse papers</a>
        <a href="#download">Get the tests</a>
      </div>

      <section id="author">
        <h2>Does your percentage add up?</h2>
        <p>Paste a count, total, and percentage like <strong>13 of 21 (62%)</strong>. Runs locally as you type.</p>
        <Author />
        <details className={s.fold}>
          <summary>Try this with a colleague</summary>
          <p>Save one public check and its receipt. Send the paper and question first so your colleague records an independent answer before opening the file.</p>
          <p>Load the file here, verify inputs against the paper, and save a review. Keep disagreements and all receipts together.</p>
          <a href="/reports/percentages">See 100 published percentage checks</a>
        </details>
      </section>

      <section><h2>Try another paper or check a spreadsheet</h2>
        <div id="rerun">
          <p>Edit a published figure or load an unmodified publisher workbook locally.</p>
          <Reader papers={interactive} />
        </div>
      </section>

      <section id="results">
        <h2>What did our checker miss?</h2>
        <p>From 42 PubBug papers, version 0.1 ran only two checks; version 0.2 ran all 42.</p>
        <p><strong>This measures coverage,</strong> whether checks execute and report outcomes, rather than verifying 42 papers.</p>

        <section><h3>A correct total hid an impossible count</h3>
          <p>Two 20-row sets each have 20 matches. Change them to 19 and 21: the total stays 40, yet 21 rows cannot match out of 20.</p>
          <p>We tried that on <a href="#BSN-P-36F657D3">a published workbook</a> (7 column pairs, 20 rows each): editing two counts while holding the 140 total fooled version 0.1.</p>
          <p>PubBug now reads cells directly. Shared measurements can produce identical cells; workbooks alone cannot explain why.</p>
        </section>

        <section><h3>“More than 9 out of 10” can mean 94%</h3>
          <p>Version 0.1 read “more than 9 out of 10” as exactly 90% and flagged a valid 94% in <a href="https://pubmed.ncbi.nlm.nih.gov/39229785/">one abstract</a>. It now requires exact counts.</p>
          <p>Across 100 other abstracts, 91 matched after rounding, 5 under truncation, 1 used qualified wording, and 3 need review.</p>
          <p className={s.note}>Scanned 4,414 2024 <a href="https://europepmc.org/">Europe PMC</a> open-access abstracts (first match from 100 papers). One English pattern and mid-pass rule edits make this unsuitable for error-rate estimates.</p>
          <a href="/standard/0.2/abstracts.json" download>Download all 100 excerpts and checks</a>
        </section>

        <section><h3>How we tested the checker on 42 papers</h3>
          <p>A check counted if it ran from supplied numbers or files, regardless of verdict.</p>
          {([["Original version", 2], ["First run on all 42", 34], ["After fixing the gaps", 42]] as const).map(([label, count]) =>
            <div key={label}>
              <div className={s.measure}>{label}<strong>{count} of 42</strong></div>
              <div className={s.track}><div style={{width: count / 42 * 100 + "%"}} /></div>
            </div>)}
          <p>On the first 31 papers, coverage rose from 2 to 24. Frozen on 11 held-out papers, version 0.2 handled 10 of 11 (version 0.1: 0).</p>
          <p>The final eight added whole-person percentages, F tests, 2×2 tables, predictive values, and PDF curve points. Generalization to unseen papers remains open.</p>
          <h3>What counted as a match?</h3>
          <p><strong>21 spreadsheets.</strong> All matched publisher hashes. Across 30 column pairs, all 19,639 comparisons met pre-set tolerances; 10,468 matched exactly after scaling and shifting.</p>
          <p>In <a href="#BSN-P-62CF22AC">one workbook</a>, all 985 rows met tolerance with zero exact matches; inspect tolerances below to judge fit.</p>
          <p><strong>20 printed results.</strong> Hand-copied values differed under our assumptions, though other readings may fit. <a href="#PB-001">One covers a corrected version.</a></p>
          <p><strong>One PDF.</strong> Two lines in <a href="#BSN-P-27B95CBB">a figure</a> matched at all 1,590 points within the stated shift and margin; raw data is needed to verify plotting.</p>
          <h3>Could the checker catch changes we made?</h3>
          <p>Shifting any column one row broke all 30 pairs; altering any byte stopped all 21 workbook checks.</p>
          <p>Across eight methods, the checker passed all 1,600 valid synthetic cases and flagged all 1,600 wrong ones; three extra published percentages (including above) also agreed. <a href="https://github.com/dnncha/pubbug/blob/main/scripts/check-open-result-reference.py">Reference calculations</a>.</p>
        </section>

        <section id="papers"><h2>Browse the 42 papers and 3 extra examples</h2>
          <div>
            <p>Bunsen supplied workbooks; PubBug picked printed cases (AI-assisted). Every card links its source and assumptions.</p>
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
          <p>Includes tests, results, and source links (download publisher files separately). Needs Node.js 22+, Python 3.10+ for workbooks, and pypdf for PDF.</p>
          <div className={s.links}>
            <a href="/standard/trial/kit.zip" download>Download the trial kit</a>
            <a href="/standard/0.2/trial.json" download>Results as JSON</a>
            <a href="/standard/0.2/spec.md">Methods and limits</a>
          </div>
          <p className={s.note}>Version 0.2 adds runnable checks to the <a href="/standard/kit.zip">0.1 record</a> and marks workbook vs. transcribed inputs.</p>
        </section>
      </section>
    </div>
  </div>
}
