import { JsonLd } from "@/components/JsonLd";
import { Spectra } from "@/components/Spectra";
import styles from "@/app/investigations/reading.module.css";
import { Copy } from "@/components/Submit";
import { base, protocol, replays as checks } from "@/lib/domain/blacklight";
import { WatchButton } from "@/components/WatchButton";
import { paperLink } from "@/lib/community";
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
    <a href="/investigations">Investigations</a> · 18 December 2026
    <h1>{title}</h1>
    <p className="page-lead">A spreadsheet from a study of rice straw lists three readings at each point. Subtract the first reading from the second. On four different days, almost the same sequence of differences appears.</p>
    <p>Blacklight found a way to recreate those differences with a random number generator. We tried its formula on the original spreadsheet and checked two other studies. Two formulas matched every value we checked. The third missed 11. The matches alone can’t explain how the numbers got into the papers.</p>
    <div id="results" className={styles.index}>{checks.map(c=><a key={c.id} href={"#"+c.id}>{c.name}<span>{c.result} →</span></a>)}</div>
    <details><summary>How we chose and checked the three papers</summary>
    <p>On 10 December <a href={base}>Blacklight reported patterns in 500 papers</a>. On 16 December <a href="https://dynamicecology.wordpress.com/2026/12/16/holy-sht-searching-for-one-kind-of-scientific-fraud-at-scale/">Jeremy Fox described a separate check</a>. We published our <a href={protocol}>selection rule</a> on 18 December before calculating anything. We took the first, middle and last entries in <a href={base+"data/seeded_in_paper.csv"}>the list</a> and kept all three.</p>
    <p>We used AI to write Python code that reads the original files. We knew which settings Blacklight had used and kept them fixed. We didn’t try to discover the pattern from scratch.</p>

    <p>We then started each sequence one number later. Every match disappeared. This tells us the starting point matters. It leaves another question unanswered. How often would a search across many settings and papers find a match by chance?</p></details>
    {checks.map(c=><section className="card" key={c.row} id={c.id}>
      <small>Entry {c.row} · <a href={"https://doi.org/"+c.doi}>{c.doi}</a></small>
      <h2>{c.name}</h2><strong>{c.result}</strong>
      {c.id==="PMC13166171" && <Spectra source={c.url}/>}
      {c.paragraphs.map(p=><p key={p}>{p}</p>)}
      <p><strong>Open question</strong> · {c.question}</p>
      <div className="actions"><a href={c.url}>Source file</a><a href={base+"recipes/"+c.id+"/"}>Blacklight’s formula</a><a href={paperLink(c.doi)+"#compose-comment"}>Add evidence or respond</a><WatchButton doi={c.doi} title={c.name}/></div>
    </section>)}
    <h2>Repeat the checks</h2>
    <a href="/investigations/blacklight.json">Get the evidence and questions as JSON</a>
    <p>Save the three source files in order as <code>0</code>, <code>250</code> and <code>499</code> without extensions. Download <a href="/replay-blacklight.py" download>the Python script</a> to the same folder. With NumPy and openpyxl installed, run <code>python3 replay-blacklight.py</code>. It verifies the file hashes and prints the original (0) and shifted (1) counts.</p>
    <p>Three examples can’t tell us how often Blacklight is right across all 500 papers. We haven’t checked the authors’ explanations.</p>
    <div className="actions">
      <Copy label="Copy reply for X" value="We replayed three of Blacklight’s numerical matches using the original supplements. Two matched throughout. One had 11 exceptions. What could explain them? Code, controls and limits → https://pubbug.org/investigations/blacklight"/>
      <a href="/api/og/blacklight" download="blacklight.png">Download share image</a>
    </div>
    <Invite question="Can the original records explain the three numerical matches?" url="https://pubbug.org/investigations/blacklight"/>
  </article>;
}
