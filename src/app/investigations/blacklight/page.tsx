import { Copy } from "@/components/Submit";
import { base, protocol, replays as checks } from "@/lib/domain/blacklight";
import { WatchButton } from "@/components/WatchButton";
import { paperLink } from "@/lib/community";
import { buildMetadata } from "@/lib/seo";
import { Invite } from "@/components/Invite";

const title = "We replayed three of Blacklight’s random number matches";
export const metadata=buildMetadata({title,ogImage:"/api/og/blacklight",description:"Two replays matched every value. A third had eleven exceptions. Inspect the sources, methods and shifted controls.",path:"/investigations/blacklight"});
export default function Report(){
  return <article className="narrow-wide" style={{maxWidth:760,overflowWrap:"anywhere"}}>
    <a href="/investigations">Investigations</a> · 18 December 2026
    <h1>{title}</h1>
    <p className="page-lead">Two recipes reproduced every selected value. A third came close. A match tells us that a formula can recreate the numbers. It cannot tell us why those numbers appear in a paper.</p>
    <p>On 10 December <a href={base}>Blacklight reported patterns in 500 papers</a>. On 16 December <a href="https://dynamicecology.wordpress.com/2026/12/16/holy-sht-searching-for-one-kind-of-scientific-fraud-at-scale/">Jeremy Fox described a separate check</a>. We published our <a href={protocol}>selection rule</a> on 18 December before calculating anything. We took the first, middle and last entries in <a href={base+"data/seeded_in_paper.csv"}>the list</a> and kept all three.</p>
    <p>We used AI to write fresh Python code against the original supplements. We saw Blacklight’s recipes, including their starting positions and parameters. We fitted no new parameters. This was an informed replay. A blind discovery would be a different test.</p>
    <h2 id="results">One draw makes a difference</h2>
    <p>We reran each calculation with the random sequence starting one draw later. No cell matched in any shifted run. That checks the alignment. It cannot tell us how often a search across many seeds, transformations and papers would find a match by chance.</p>
    {checks.map(c=><section className="card" key={c.row} id={c.id}>
      <small>Entry {c.row} · <a href={"https://doi.org/"+c.doi}>{c.doi}</a></small>
      <h2>{c.name}</h2><strong>{c.result}</strong>
      {c.paragraphs.map(p=><p key={p}>{p}</p>)}
      <p><strong>Open question</strong> · {c.question}</p>
      <div className="actions"><a href={c.url}>Source file</a><a href={base+"recipes/"+c.id+"/"}>Blacklight recipe</a><a href={paperLink(c.doi)+"#compose-comment"}>Add evidence or respond</a><WatchButton doi={c.doi} title={c.name}/></div>
    </section>)}
    <h2>Repeat the checks</h2>
    <a href="/investigations/blacklight.json">Get the evidence and questions as JSON</a>
    <p>Save the three source files in order as <code>0</code>, <code>250</code> and <code>499</code> without extensions. Download <a href="/replay-blacklight.py" download>the Python script</a> to the same folder. With NumPy and openpyxl installed, run <code>python3 replay-blacklight.py</code>. It verifies the file hashes and prints the original (0) and shifted (1) counts.</p>
    <p>These three examples cannot estimate accuracy across the list. We have not independently adjudicated author explanations. Follow each paper above for discussion and updates.</p>
    <div className="actions">
      <Copy label="Copy reply for X" value="We replayed three of Blacklight’s numerical matches using the original supplements. Two matched throughout. One had 11 exceptions. What could explain them? Code, controls and limits → https://pubbug.org/investigations/blacklight"/>
      <a href="/api/og/blacklight" download="blacklight.png">Download share image</a>
    </div>
    <Invite question="Can the original records explain the three numerical matches?" url="https://pubbug.org/investigations/blacklight"/>
  </article>;
}
