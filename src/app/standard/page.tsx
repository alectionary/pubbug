import { readFileSync } from "node:fs"
import { JsonLd } from "@/components/JsonLd"
import { RevealLinks } from "./steps"
import { articleJsonLd, breadcrumbJsonLd, buildMetadata } from "@/lib/seo"
import { Revisions } from "./revisions"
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
      <p className={s.lead}>A publishing proposal: ship every scientific claim with its source evidence and a runnable check.</p>

      <div className={s.story}>
        <div className={s.context}>
          <h2>Why did this team report 62%?</h2>
          <p><a href="https://pubmed.ncbi.nlm.nih.gov/31346273/">One team</a> repeated 21 social science experiments; 13 showed a statistically significant effect in the original direction.</p>
        </div>
        <div className={s.math}>
          <p>13 / 21 is 61.9%, which rounds to <strong>62%</strong>.</p>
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
        <p className={s.takeaway}><strong>The arithmetic holds.</strong> Whether those 21 studies represent the field depends on how the team selected them.</p>

        <section>
          <h2>What changes for readers?</h2>
          <ol className={s.rules}>
            <li><strong>Trace claims to sources.</strong> Links go straight to the passage, cells, or measurements behind each result.</li>
            <li><strong>Separate code from judgment.</strong> See which steps replay automatically and which assumptions need human review.</li>
            <li><strong>Track revisions.</strong> Fixing a count flags dependent claims while keeping originals, edits, and credit on record.</li>
          </ol>
          <section><h2>What should authors publish?</h2>
            <p>State one finding, its scope, and its limits; link the source and calculation steps.</p>
            <p>Name what would change your mind. Independent teams get a clear test, cite the exact version checked, and earn credit either way.</p>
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
            <p>In <a href="https://pubmed.ncbi.nlm.nih.gov/3379579/">a 1988 experiment</a>, people holding a pen between their teeth (forcing a smile) rated cartoons 5.14/9 versus 4.32 with their lips: a 0.82-point gap.</p>
            <p>In 2016, <a href="https://pubmed.ncbi.nlm.nih.gov/27784749/">17 labs repeated the task</a> and found 0.03 points. Could reweighting labs reach 0.82?</p>
            <Experiment />
            <p>The broader question stays open: a <a href="https://www.nature.com/articles/s41562-022-01458-9">2022 study</a> found posed smiles raised happiness, while the pen task stayed unclear. Happiness and cartoon ratings test different things.</p>
            <p className={s.note}>2016 95% CI: -0.11 to 0.16. Figures copied from print without rerunning the model or collecting data.</p>
          </div>
        </section>

        <Revisions />
        <details className={s.fold}>
          <summary>Write a result or check a saved file</summary>
          <div id="write">
            <p>Save beside your paper or notebook; anyone can check it without an account.</p>
            <Editor example={example} />
          </div>
        </details>
        <section><h2>Get the specification, code and examples</h2>
          <div id="files">
            <p>Draft 0.1 defines claims; <a href="/standard/0.2/spec.md">Draft 0.2</a> adds runnable numeric checks.</p>
            <div className={s.links}>
              <a href="/standard/kit.zip" download>Download the kit</a>
              <a href="/standard/trial/kit.zip" download>Get the 0.2 checks</a>
            </div>
            <p>Unzip the <a href="https://github.com/dnncha/pubbug/blob/main/LICENSE">MIT</a> kit (includes a cascading correction) and run on Node.js 22+:</p>
            <pre>node run.mjs example.json --review review.json</pre>
            <div className={s.files}>
              {materials.map(([label, file]) => <a key={file} href={base + file} download={file}>{label}<small>{file}</small></a>)}
            </div>
            <p>Builds on <a href="https://link.springer.com/article/10.1186/2041-1480-5-28">micropublications</a>,
              <a href="https://nanopub.net/"> nanopublications</a>, <a href="https://www.octopus.ac/author-guide">Octopus</a>,
              <a href="https://www.cos.io/initiatives/registered-reports"> Registered Reports</a>,
              <a href="https://zmainen.github.io/elife-claim-trees/"> eLife Claim Trees</a>, and
              <a href="https://www.mdpi.com/2304-6775/14/4/78"> correction propagation</a>.
              <a href="https://www.mira.science/"> MIRA</a> export shares questions, claims, and evidence; keep the source file for runnable checks and history.</p>
            <p>Unendorsed PubBug proposal. <a href="https://github.com/dnncha/pubbug/issues/new">Report a result it cannot express</a> or share an implementation (public or synthetic examples only).</p>
          </div>
        </section>
      </div>
    </div>
  )
}
