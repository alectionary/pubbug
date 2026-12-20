import { STATIC_CASES } from "@/lib/ledger";
import { Search, ChevronDown, ArrowRight } from "lucide-react";
import s from "./results.module.css";
import { ReviewStatus } from "@/components/ReviewStatus";
import { records } from "@/lib/challenge";
import { community } from "@/lib/store";
import { buildMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";
export const metadata = buildMetadata({
  title: "Evidence assessments",
  description: "See what PubBug checked in each public submission, what the evidence supports and what still needs checking.",
  path: "/assessments",
  robots: { index: false, follow: false },
});

const labels = {
  conflict: "Discrepancies",
  insufficient: "Needs evidence",
  limited: "Partial support",
  consistent: "Supported",
  waiting: "Waiting",
};
const order = Object.keys(labels);
const titles = new Map(STATIC_CASES.map(c => [c.caseId,c.title]));

export default async function Page({searchParams}: {searchParams: Promise<{show?: string; q?: string; page?: string}>}) {
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.trim().slice(0,160) : "";
  const filter = typeof params.show === "string" && order.includes(params.show) ? params.show : "";
  const data = await community().catch(() => null);
  if (!data) return <div className="narrow"><h1>Evidence assessments</h1><p>We couldn’t load the assessment list. <a href="/assessments">Try again</a></p></div>;
  const rows = records(data).map(({entry,doi,label})=>{
    const ref = entry.comment || entry.draft;
    const id = entry.comment?.caseId || ("caseId" in entry && entry.caseId) || entry.finding || "";
    const title = titles.get(id) || ref?.meta?.paperTitle || ref?.location || doi || label;
    const state = entry.editorial?.decision ?? ("waiting" as const);
    return {entry,doi,title,state,label};
  }).filter(({entry,doi,title})=>!q || (/^#?\d+$/.test(q)
    ? entry.number === Number(q.replace("#",""))
    : [title,doi,entry.editorial?.reason,entry.editorial?.next].join(" ").toLowerCase().includes(q.toLowerCase())));
  const results = rows.filter(r=>!filter || r.state===filter).toSorted((a,b)=>order.indexOf(a.state)-order.indexOf(b.state));
  const size = 20;
  const page = Math.max(1, Math.min(Math.ceil(results.length/size),Math.floor(Number(params.page)) || 1));
  const start = (page-1)*size;
  function link(show: string, n=1) {
    const search = new URLSearchParams();
    if (show) search.set("show",show);
    if (q) search.set("q",q);
    if (n>1) search.set("page",String(n));
    return "/assessments"+(search.size ? "?"+search : "");
  }
  return <div className={"narrow "+s.desk}>
    <nav className="breadcrumb-bar" aria-label="Breadcrumb"><a href="/community">Community</a> / Assessments</nav>
    <h1>Evidence assessments</h1>
    <ReviewStatus data={data} active="assessments" />
    <form className={s.search} role="search" action="/assessments">
      <Search size={18} aria-hidden />
      {filter && <input type="hidden" name="show" value={filter}/>}
      <input type="search" name="q" maxLength={160} defaultValue={q} placeholder="Paper, DOI or record #" aria-label="Search assessments" />
      <button className="run">Search</button>
    </form>
    <div role="navigation" className={s.filters} aria-label="Filter results">
      {["",...order].map(k=><a key={k} href={link(k)} aria-current={filter===k?"page":undefined} data-kind={k}>
        {k && <i/>}{labels[k as keyof typeof labels] || "All"} <b>{k ? rows.filter(r=>r.state===k).length : rows.length}</b>
      </a>)}
    </div>
    <div className={s.info}>
      <span>{results.length ? (start+1)+"–"+Math.min(start+size,results.length)+" of "+results.length : "No results"}{!filter && !q && " · Discrepancies first"}</span>
      {q || filter ? <a href="/assessments">Clear filters</a> : <a href="/moderation#editorial">How checks work</a>}
    </div>
    {!results.length && <p>{!q && filter==="waiting" ? "All public submissions have been checked." : "No submissions match these filters."}</p>}
    {results.slice(start,start+size).map(({entry,doi,title,label,state})=>
      <details className={s.row} key={entry.number} data-kind={state}>
        <summary>
          <span className={s.meta}><b><i/>{state==="conflict"?"Discrepancy":labels[state]}</b> #{entry.number} · {label}</span>
          <strong>{title}</strong>
          <ChevronDown size={19} aria-hidden />
        </summary>
        <div className={s.body}>
          {entry.editorial && <><p>{entry.editorial.reason}</p><div className={s.next}><b>Next check</b>{entry.editorial.next}</div></>}
          <div className={s.info}><a href={"/records/"+entry.number}>View submission <ArrowRight size={15} aria-hidden /></a><span>{doi}</span></div>
        </div>
      </details>)}
    <div role="navigation" className={s.pages} aria-label="Result pages">
      {page>1 && <a className="run" href={link(filter,page-1)}>Previous</a>}
      {results.length>size && <span>Page {page} of {Math.ceil(results.length/size)}</span>}
      {start+size<results.length && <a className="run" href={link(filter,page+1)}>Next</a>}
    </div>
  </div>;
}
