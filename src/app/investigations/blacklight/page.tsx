import { WatchButton } from "@/components/WatchButton";
import { paperLink } from "@/lib/community";
import { buildMetadata } from "@/lib/seo";
import { Invite } from "@/components/Invite";

const title = "We replayed three of Blacklight’s random number matches";
export const metadata=buildMetadata({title,description:"Two replays matched every value. A third had eleven exceptions. Inspect the sources, methods and shifted controls.",path:"/investigations/blacklight"});
const base="https://blacklight.science/posts/papers-report-rng-data/";
const protocol="https://github.com/dnncha/pubbug/blob/d16ec6281129f73e23e88579fdf00ba9f478303c/public/blacklight-protocol.md";
const checks=[
  {row:1,id:"PMC13166171",doi:"10.1099/acmi.0.001097.v3",name:"Rice straw spectra",url:"https://pmc-oa-opendata.s3.amazonaws.com/PMC13166171.1/acmi-8-01097-s001.xlsx",
    result:"59,733 of 59,744 values matched",question:"Do instrument exports show three separate readings for each day, and how were the endpoints handled?",
    paragraphs:[
      "The workbook gives three infrared readings at each position. We subtracted the first from each of the others. On days 0, 3, 6 and 9, the same sequence of offsets appeared again. A reader treating the columns as independent measurements would want to know how those offsets arose.",
      "We used NumPy’s legacy generator with seed 42 and a standard deviation of 0.5. We skipped the two endpoints of the second reading on each day because the recipe gives them no draw. We included all rows of the third reading. All eight of its endpoints missed.",
      "The other three misses came on day 3. Two differences were under 0.000000014, just outside our fixed tolerance of 0.000000005. Rounding could explain those. In row 3 the second reading was 0.20 below the first. The recipe predicts about 0.248 above it. Blacklight counts all 59,752 cells and allows for stored precision. Our denominator excludes eight cells and our stricter rule counts two more misses.",
      "The pattern raises a question about how much independent information went into Figure 7. We have not recalculated the figure or established how the samples changed."
    ]},
  {row:251,id:"PMC10850548",doi:"10.1038/s41467-024-45312-0",name:"Conductance maps",url:"https://static-content.springer.com/esm/art%3A10.1038%2Fs41467-024-45312-0/MediaObjects/41467_2024_45312_MOESM3_ESM.zip",
    result:"1,248 of 1,248 values matched",question:"Which files preserve the device readouts, and which show a simulation of programming error?",
    paragraphs:[
      "The Figure 4 workbook places a simulation above a block labelled experimental. Take a target of 20 microsiemens. The recipe adds twice a uniform draw minus one, giving a number between 19 and 21. When the target is zero it uses the draw directly.",
      "We reconstructed the default MATLAB uniform stream in Python, starting at zero-based draws 13,012 and 13,876. Reading down columns in groups of four rows reproduced all 864 entries on one sheet and 384 on the other within half a unit in the fifth decimal place.",
      "A simulation could use this rule to illustrate device noise. The distinction matters if readers interpret the maps as direct measurements. This check covers the two blocks alone. It leaves the device’s performance open."
    ]},
  {row:500,id:"PMC12185761",doi:"10.1038/s41698-025-00972-z",name:"Tissue image features",url:"https://static-content.springer.com/esm/art%3A10.1038%2Fs41698-025-00972-z/MediaObjects/41698_2025_972_MOESM2_ESM.xlsx",
    result:"400 of 400 selected values matched",question:"Can the image processing records reproduce the selected features and explain any imputation?",
    paragraphs:[
      "Supplementary Data S8 lists measurements derived from tissue images. Blacklight specified 25 of the 67 patient rows and 16 features per row. Three features reuse the same draw. The 400 cells therefore give fewer than 400 independent comparisons.",
      "We implemented a normal random number generator in Python and took the specified positions in a block of 129 rows starting at draw 19,921. After adding or subtracting 0.69925 using the published signs, every selected value agreed within 0.000000000001.",
      "A processing step such as filling missing values could change how readers should interpret those features. We did not test the remaining patients, reproduce the risk model or assess clinical consequences."
    ]}
];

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
    <p>Save the three source files in order as <code>0</code>, <code>250</code> and <code>499</code> without extensions. Download <a href="/replay-blacklight.py" download>the Python script</a> to the same folder. With NumPy and openpyxl installed, run <code>python3 replay-blacklight.py</code>. It verifies the file hashes and prints the original (0) and shifted (1) counts.</p>
    <p>These three examples cannot estimate accuracy across the list. We have not independently adjudicated author explanations. Follow each paper above for discussion and updates.</p>
    <Invite question="Can the original records explain the three numerical matches?" url="https://pubbug.org/investigations/blacklight"/>
  </article>;
}
