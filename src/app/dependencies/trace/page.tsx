import { resultTrace } from "@/lib/domain/result-trace";
import Omission from "./Omission";
import "../../citations/map.css";
import "./trace.css";

export const metadata={title:"How one trial changed the pooled result"};
const {sources,who,results}=resultTrace;
const pair=([a,n,c,m]:number[])=>a+"/"+n+" and "+c+"/"+m;
const table=(id:string)=>"https://pmc.ncbi.nlm.nih.gov/articles/"+id;

export default function Page(){
  return <div className="citation-map tr-story">
    <nav aria-label="Breadcrumb"><a className="tr-crumb" href="/dependencies">← Result dependencies</a></nav>
    <h1>One trial carried 57% of the weight</h1>
    <p>Seven trials contributed to a study of deaths in critically ill patients with COVID-19. Leave out the largest trial, RECOVERY, and the remaining evidence is consistent with equal odds of death in the two groups.</p>
    <Omission/>
    <h2>Follow four numbers</h2>
    <p>Look at the row for people already receiving invasive mechanical ventilation in <a href={sources.trial.url}>RECOVERY’s preliminary Figure 3</a>. It gives 95 deaths out of 324 and 283 out of 683. Find those same counts in <a href={sources.who.url+"#page=7"}>WHO REACT’s Figure 2</a>.</p>
    <p>RECOVERY reported a rate ratio. WHO REACT used the counts to calculate an odds ratio. The shared input is the group of patients and their outcomes. The two statistics answer different questions.</p>
    <details>
      <summary>Check all seven rows and the calculation</summary>
      <table>
        <caption>Deaths / participants in WHO REACT Figure 2</caption>
        <thead><tr><th>Trial</th><th>Steroids</th><th>Control</th></tr></thead>
        <tbody>{who.map(({name,cells:[a,n,c,m]})=><tr key={name}><th scope="row">{name}</th><td>{a}/{n}</td><td>{c}/{m}</td></tr>)}</tbody>
      </table>
      <p>For RECOVERY, divide 95 by the 229 survivors. Divide that by 283 over 400 in the control group. This gives an odds ratio of 0.59. Take its natural logarithm. Its variance is the sum of the reciprocals of those four counts.</p>
      <p>Weight each log odds ratio by the reciprocal of its variance. Average with those weights. Add and subtract 1.96 divided by the square root of the total weight, then exponentiate all three numbers. Recalculate the weights’ shares each time you omit a trial.</p>
      <p>WHO REACT reported 0.66 (0.53–0.82) and 0.77 (0.56–1.07) without RECOVERY. We used the counts in that figure throughout. Later reports can differ in follow-up and trial population.</p>
    </details>
    <h2>Where else did the counts go?</h2>
    <p>Two other papers identify the trial and use its counts. You can check the arithmetic in their tables. These comparisons do not reproduce the papers’ other models or tell us how the authors obtained the data.</p>
    <details>
      <summary>Check four odds ratios in Fernandes &amp; Brábek</summary>
      <p><a href={table("PMC8180552/#tbl1")}>Table 1</a> gives the counts for three groups in RECOVERY. Add the groups to get the last row. Compute the odds ratio from each row’s counts.</p>
      <table>
        <caption>Mortality odds ratios in Table 1</caption>
        <thead><tr><th>Group</th><th>Published</th><th>Recalculated</th></tr></thead>
        <tbody>{results.map(row=>"ratio" in row && <tr key={row.id}><th scope="row">{row.label==="IMV"?"Invasive ventilation":row.label}</th><td>{row.published.toFixed(2)}</td><td>{row.ratio.toFixed(2)}</td></tr>)}</tbody>
      </table>
    </details>
    {results.slice(1).map(row=>("total" in row && row.total && <article key={row.id}>
      <h3>{row.source==="review"?<a href={table("PMC8180552/#tbl2")}>Fernandes &amp; Brábek · Table 2</a>:<a href={table("PMC7849442/#tbl0010")}>Lee et al. · {row.label}</a>}</h3>
      <p>{row.source==="review"?"All seven trial rows match WHO REACT. The paper also prints the totals after excluding RECOVERY.":"The authors list RECOVERY in Table 2. PubBug summed the remaining rows for the comparison."}</p>
      <div>Published totals · {pair(row.total)}</div>
      <div>Without RECOVERY · {pair(row.withoutRecovery)}</div>
    </article>))}
    <small>Each pair shows deaths / participants, first for steroids and then for controls. The papers overlap. Counting them as independent observations would count some people more than once.</small>
    <p><a href="/api/dependencies/trace">Download inputs, calculations and source hashes</a></p>
    <p>{Object.values(sources).map(({name,pmid})=><a key={pmid} className="tr-paper" href={"/dependencies?id=PMID:"+pmid}>{name} citations</a>)}</p>
  </div>;
}
