import { readFileSync } from "node:fs"
import { JsonLd } from "@/components/JsonLd"
import { RevealLinks } from "./steps"
import { articleJsonLd, breadcrumbJsonLd, buildMetadata } from "@/lib/seo"
import { Experiment, Editor } from "./workshop"
import s from "./standard.module.css"

const standardTitle = "Open Result Standard · Checkable scientific claims"
const standardDescription = "Publish a result others can check. Name the evidence, say what would change your conclusion and keep the history when it changes."

export const metadata = buildMetadata({
  title: standardTitle,
  description: standardDescription,
  path: "/standard",
  ogType: "article",
  ogImage: "/api/og/page-standard",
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
      <JsonLd
        data={[
          articleJsonLd({
            headline: standardTitle,
            description: standardDescription,
            path: "/standard",
            imageUrl: "/api/og/page-standard",
            section: "Standards",
          }),
          breadcrumbJsonLd([
            { name: "PubBug", path: "/" },
            { name: "Open Result Standard", path: "/standard" },
          ]),
        ]}
      />
      <RevealLinks />
      <div className={s.kicker}>Open Result Standard <span>A proposal from PubBug</span></div>
      <h1>Where did that number come from?</h1>
      <p className={s.lead}>Open Result is a proposal for scientific papers. Publish each claim with its evidence and a way to check it.</p>

      <div className={s.story}>
        <div className={s.context}>
          <h2>Why did this team report 62%?</h2>
          <p><a href="https://pubmed.ncbi.nlm.nih.gov/31346273/">A research team</a> repeated 21 social science experiments.
            In 13, they found a statistically significant effect in the same direction as the original study.</p>
        </div>
        <div className={s.math}>
          <p>Divide 13 by 21 and you get about 61.9%. Rounded to the nearest whole percent, that’s <strong>62%</strong>.</p>
          <a className="cta" href="/standard/trial">Try changing one number</a>
        </div>
        <picture>
          <source media="(prefers-color-scheme: dark) and (max-width: 430px)" srcSet="/standard/count-compact-dark.png" />
          <source media="(prefers-color-scheme: dark)" srcSet="/standard/count-dark.png" />
          <source media="(max-width: 430px)" srcSet="/standard/count-compact.png" />
          <img src="/standard/count.png" alt="Each square stands for one experiment. The 13 blue squares out of 21 give the paper’s 62%." width="400" height="278" />
        </picture>
      </div>
      <div className={s.reading}>
        <p className={s.takeaway}><strong>The arithmetic checks out.</strong> Were those 21 experiments typical of the whole field?
          To answer that, you’d need to know how the team chose them.</p>

        <section>
          <h2>What would change for readers?</h2>
          <ol className={s.rules}>
            <li><strong>Follow a claim to its source.</strong> A result links to the exact passage, spreadsheet cells or measurements behind it.</li>
            <li><strong>Repeat the check.</strong> You can see which steps a computer can repeat and which assumptions you have to judge for yourself.</li>
            <li><strong>See what changes.</strong> If someone corrects a count, you can find the conclusions that used it. The original, the correction and who did the work stay on record.</li>
          </ol>
          <section><h2>What should authors publish?</h2>
            <p>State one finding. Say who or what you studied and where the finding may stop applying.
              Link the evidence and explain how you got from what you observed to what you concluded.</p>
            <p>Name a result that would change your mind. That gives another team a specific test to run.
              They can cite the exact version they checked and get credit whether they agree or disagree.</p>
          </section>
        </section>

        <section>
          <h2>Try it with a paper</h2>
          <div className={s.links}>
            <a className="cta" href="/standard/trial#author">Check a sentence</a>
            <a href="/standard/trial#results">See what we learned from 42 papers</a>
          </div>
        </section>

        <section><h2>Does smiling make cartoons funnier?</h2>
          <div id="example">
            <p>In <a href="https://pubmed.ncbi.nlm.nih.gov/3379579/">a 1988 experiment</a>, people held a pen
              between their teeth to engage the muscles we use to smile. They rated cartoons 5.14 out of 9 on average.
              People holding the pen with their lips gave them 4.32. The difference was 0.82 points.</p>
            <p>In 2016, <a href="https://pubmed.ncbi.nlm.nih.gov/27784749/">17 labs repeated the task</a>.
              Together they found a difference of just 0.03 points. Could giving some labs more say in the average bring it up to 0.82?</p>
            <Experiment />
            <p>That leaves the original question open. A <a href="https://www.nature.com/articles/s41562-022-01458-9">2022 study</a> found
              that mimicking a smile or deliberately smiling could increase feelings of happiness.
              Results for the pen task were less clear. Feeling happier and rating a cartoon answer different questions.</p>
            <p className={s.note}>The 2016 estimate had a 95% confidence interval from −0.11 to 0.16.
              We copied the published numbers for this example. We didn’t rerun the model or collect new data.</p>
          </div>
        </section>

        <details className={s.fold}>
          <summary>Write a result or check a saved file</summary>
          <div id="write">
            <p>Save a finding alongside your paper or notebook. Anyone can check the file without a PubBug account.</p>
            <Editor example={example} />
          </div>
        </details>
        <section><h2>Get the specification, code and examples</h2>
          <div id="files">
            <p>Draft 0.1 describes how to record a claim. <a href="/standard/0.2/spec.md">Draft 0.2</a> adds more ways to check the numbers.</p>
            <div className={s.links}>
              <a href="/standard/kit.zip" download>Download the kit</a>
              <a href="/standard/trial/kit.zip" download>Get the 0.2 checks</a>
            </div>
            <p>The <a href="https://github.com/dnncha/pubbug/blob/main/LICENSE">MIT-licensed</a> starter kit includes a correction that affects a second result. Unzip it and run this command with Node.js 22 or later.</p>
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
          </div>
        </section>
      </div>
    </div>
  )
}
