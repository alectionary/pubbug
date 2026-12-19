import { readFileSync } from "node:fs"
import { buildMetadata } from "@/lib/seo"
import { Experiment, Editor } from "./workshop"
import s from "./standard.module.css"

export const metadata = buildMetadata({
  title: "The Open Result Standard | A proposal for scientific publishing",
  description: "Publish a result others can check. Name the evidence, say what would change your conclusion and keep the history when it changes.",
  path: "/standard",
})

const base = "/standard/0.1/"
const materials = [
  ["Specification", "spec.md"],
  ["Result schema", "schema.json"],
  ["Review schema", "review.schema.json"],
  ["Example result", "example.json"],
  ["Example review", "review.json"],
  ["MIRA example", "example.jsonld"],
  ["Checker", "check.mjs"],
  ["Command line", "run.mjs"],
  ["MIRA export", "mira.mjs"],
  ["Conformance tests", "conformance.mjs"],
]

export default function StandardPage() {
  const example = readFileSync("public/standard/0.1/example.json", "utf8")
  return (
    <div className={s.page}>
      <div className={s.kicker}>Open Result Standard <span>Base 0.1 · Checks 0.2</span></div>
      <h1>Publish what would change your mind.</h1>
      <p className={s.lead}>
        A paper tells us what a team concluded. A result should also tell the next team exactly
        how to test it, where it could break and who deserves credit when our understanding changes.
      </p>
      <div className={s.links}>
        <a className="cta" href="#example">Try a change</a>
        <a href="/standard/trial#author">Check your own numbers</a>
        <a href="#write">Write a result</a>
        <a href={base + "spec.md"}>Read the specification</a>
        <a href="/standard/kit.zip" download>Download the kit</a>
      </div>
      <p className={s.trial}><strong>We tried the draft on 42 papers.</strong> The first version could add up counts
        it had no way to check. <a href="/standard/trial">See where it failed and try version 0.2</a> on an original workbook.</p>
      <section>
        <h2>One question can outlive a paper.</h2>
        <p>Imagine looking up a question you studied ten years ago. You can still cite the exact answer
          you published. Beside it you can see which claims other labs tested, where they disagree
          and the experiment that could settle the difference.</p>
        <p>We propose that anyone can publish one contribution to that record. A careful null result,
          a correction and a convincing reason to keep the original answer each deserve a citation.</p>
        <ol className={s.rules}>
          <li><strong>Say precisely what you found.</strong> Name the people, materials or conditions you studied. Say where the finding may stop applying.</li>
          <li><strong>Show the path from evidence to answer.</strong> Point to the exact source. Separate what you observed, what you calculated and what you inferred.</li>
          <li><strong>Describe a test you could lose.</strong> Name an observation that would make you narrow, revise or abandon the claim. State which assumptions matter.</li>
          <li><strong>Give the next person credit.</strong> Let them publish a check or rival explanation against your exact version, including results that surprised neither of you.</li>
          <li><strong>Follow a correction to its consequences.</strong> Revisit the conclusions that used the changed result. Preserve the earlier answer and explain what still stands.</li>
        </ol>
      </section>
      <section id="example">
        <div className={s.kicker}>A worked example <span>Psychology</span></div>
        <h2>Does a pen between your teeth make cartoons funnier?</h2>
        <p>In <a href="https://pubmed.ncbi.nlm.nih.gov/3379579/">a 1988 experiment</a>,
          people holding a pen between their teeth rated cartoons an average of 5.14 out of 9.
          People holding it with their lips gave them 4.32. The researchers wanted to know
          whether moving the muscles we use to smile could change how amused we feel.</p>
        <p>In 2016, <a href="https://pubmed.ncbi.nlm.nih.gov/27784749/">17 labs repeated the task</a>.
          Their combined estimate was 0.03 points, with a 95% confidence interval from −0.11 to 0.16.
          Could the way those labs were weighted explain the gap between 0.03 and 0.82?</p>
        <Experiment />
        <p>The numbers rule out one explanation. They leave the larger question open.
          A <a href="https://www.nature.com/articles/s41562-022-01458-9">2022 collaboration</a> found
          that mimicking a smile or deliberately smiling could increase feelings of happiness.
          Its results for the pen task were less clear. A rating of a cartoon and a report of
          happiness answer different questions.</p>
        <p className={s.note}>This is our retrospective example. We transcribed published estimates.
          We did not rerun the authors’ statistical model or collect new data. The example makes no
          allegation about either paper.</p>
      </section>
      <section id="write">
        <h2>Write one result.</h2>
        <p>Start with a question you can answer from one source. Save the record alongside a paper,
          dataset or notebook. Anyone can check it without a PubBug account.</p>
        <Editor example={example} />
      </section>
      <section id="files">
        <h2>Build your own implementation.</h2>
        <p>The draft is open under the <a href="https://github.com/dnncha/pubbug/blob/main/LICENSE">MIT license</a>.
          The <a href="/standard/kit.zip" download>starter kit</a> includes the checker, tests and a simulated correction that affects a second result. Unzip it and run this command with Node.js 22 or later.</p>
        <pre>node run.mjs example.json --review review.json</pre>
        <div className={s.files}>
          {materials.map(([label, file]) => <a key={file} href={base + file} download={file}>{label}<small>{file}</small></a>)}
        </div>
        <p>We build on <a href="https://link.springer.com/article/10.1186/2041-1480-5-28">micropublications</a>,
          <a href="https://nanopub.net/"> nanopublications</a>, <a href="https://www.octopus.ac/author-guide">Octopus</a>,
          <a href="https://www.cos.io/initiatives/registered-reports"> Registered Reports</a>,
          <a href="https://zmainen.github.io/elife-claim-trees/"> eLife Claim Trees</a> and
          <a href="https://www.mdpi.com/2304-6775/14/4/78"> work on how far corrections travel</a>.
          The <a href="https://www.mira.science/">MIRA</a> export shares questions, claims and evidence.
          Keep the original file for executable checks and revision history.</p>
        <p>This is a PubBug proposal. Other projects have not endorsed it.
          <a href="https://github.com/dnncha/pubbug/issues/new"> Show us a result this draft cannot express</a> or
          share an independent implementation. Use public or invented examples only.</p>
      </section>
    </div>
  )
}
