import { JsonLd } from "@/components/JsonLd";
import { Spectra } from "@/components/Spectra";
import styles from "@/app/investigations/reading.module.css";
import { Copy } from "@/components/CopyButton";
import { base, protocol, replays as checks } from "@/lib/domain/blacklight";
import { WatchButton } from "@/components/WatchButton";
import { paperLink } from "@/lib/community-meta";
import { articleJsonLd, breadcrumbJsonLd, buildMetadata } from "@/lib/seo";
import { Invite } from "@/components/Invite";

const title = "Can a random number generator reproduce published data?";
const description =
  "We tested Blacklight’s formulas on three studies. Two matched every value we checked. See the 11 exceptions in the third.";
export const metadata = buildMetadata({
  title,
  ogType: "article",
  ogImage: "/api/og/blacklight",
  description,
  path: "/investigations/blacklight",
});
export default function Report(){
  return <article className={styles.page}>
    <JsonLd
      data={[
        articleJsonLd({
          headline: title,
          description,
          path: "/investigations/blacklight",
          imageUrl: "/api/og/blacklight",
          datePublished: "2026-12-18",
          section: "Investigations",
        }),
        breadcrumbJsonLd([
          { name: "PubBug", path: "/" },
          { name: "Investigations", path: "/investigations" },
          { name: "Blacklight replay", path: "/investigations/blacklight" },
        ]),
      ]}
    />
    <div className={styles.eyebrow}><a href="/investigations">Investigations</a><span>·</span><time dateTime="2026-12-18">18 December 2026</time></div>
    <h1>{title}</h1>
    <p className="page-lead">A rice-straw spreadsheet logs three readings per point. Subtract reading one from two, and nearly the same difference sequence repeats across four days.</p>
    <p>Blacklight recreated those differences with a random number generator. We replayed its formulas on that file plus two other studies: two matched every value, the third missed 11. Matches alone cannot explain how these values entered the papers.</p>
    <div id="results" className={styles.index}>{checks.map(c=><a key={c.id} href={"#"+c.id}>{c.name}<span data-tone={c.id==="PMC13166171" ? "warn" : "match"}>{c.result} →</span></a>)}</div>
    <details><summary>How we chose and checked the three papers</summary>
    <p>On 10 December <a href={base}>Blacklight flagged 500 papers</a>; on 16 December <a href="https://dynamicecology.wordpress.com/2026/12/16/holy-sht-searching-for-one-kind-of-scientific-fraud-at-scale/">Jeremy Fox ran an independent check</a>. Before calculating on 18 December, we published our <a href={protocol}>selection rule</a>: take the first, middle, and last rows of <a href={base+"data/seeded_in_paper.csv"}>the list</a> and keep all three.</p>
    <p>AI wrote the Python scripts using Blacklight’s fixed parameters; we did not search from scratch.</p>

    <p>Shifting each sequence by one step broke every match, showing the start point matters. Still open: how often does a wide search across parameters and papers match by chance?</p></details>
    {checks.map(c=><section className="card" key={c.row} id={c.id}>
      <small>Entry {c.row} · <a href={"https://doi.org/"+c.doi}>{c.doi}</a></small>
      <h2>{c.name}</h2>
      <span className={`${styles.statusBadge} ${c.id==="PMC13166171" ? styles.statusWarn : styles.statusMatch}`}>{c.result}</span>
      {c.id==="PMC13166171" && <Spectra source={c.url}/>}
      {c.paragraphs.map(p=><p key={p}>{p}</p>)}
      <p><strong>Open question</strong> · {c.question}</p>
      <div className="actions"><a href={c.url}>Source file</a><a href={base+"recipes/"+c.id+"/"}>Blacklight’s formula</a><a href={paperLink(c.doi)+"#compose-comment"}>Add evidence or respond</a><WatchButton doi={c.doi} title={c.name}/></div>
    </section>)}
    <a href="/great-ai-audit">More findings from the Great AI Audit of Science →</a>
    <h2>Repeat the checks</h2>
    <a href="/investigations/blacklight.json">Download evidence and questions (JSON)</a>
    <p>Save the three files in order as <code>0</code>, <code>250</code>, and <code>499</code> (no extensions) beside <a href="/replay-blacklight.py" download>the Python script</a>. With NumPy and openpyxl, run <code>python3 replay-blacklight.py</code> to check hashes and print original (0) vs. shifted (1) matches.</p>
    <p>Three checks cannot estimate Blacklight’s accuracy across 500 papers, and we have not reviewed author responses.</p>
    <div className="actions">
      <Copy label="Copy reply for X" value="We replayed three Blacklight matches on the original supplements: two matched throughout, one had 11 exceptions. What explains them? Code, controls, and limits → https://pubbug.org/investigations/blacklight"/>
      <a href="/api/og/blacklight" download="blacklight.png">Download share image</a>
    </div>
    <Invite question="Can the original records explain the three numerical matches?" url="https://pubbug.org/investigations/blacklight"/>
  </article>;
}
