import { Activity, ArrowUpRight } from "lucide-react";
import { monitoringData } from "@/lib/monitoring-server";
import { buildMetadata } from "@/lib/seo";
import { ReadingList } from "@/components/ReadingList";
import { ReferenceMonitor } from "@/components/ReferenceMonitor";
import { WatchButton } from "@/components/WatchButton";
import { FollowUp } from "./FollowUp";
import "./monitoring.css";

export const dynamic = "force-dynamic";
export const metadata = buildMetadata({
  title:"Monitoring published research",
  description:"Follow changes to published research, check how later papers used a result and monitor your own references.",
  path:"/monitoring",
});
const date = (ms:number)=>new Date(ms).toISOString().slice(0,16).replace("T"," ")+" UTC";
const count = (n:number)=>n.toLocaleString("en");
const tabs = {all:"Follow up",later:"Later papers",method:"Methods",changes:"Changes",health:"Coverage",mine:"My references"};
const kinds = {method:"Check an assumption",later:"Trace a citation",review:"Independent review",update:"New detector version"};
const labels:Record<string,string> = {baseline:"Monitoring started",revision:"Claim revised",status:"Review status changed",decision:"Decision changed",assessment:"Assessment changed",activity:"Case activity changed",replay:"Calculation changed",method:"Method changed",detector:"Detector changed",passages:"Later papers changed",tasks:"Follow-up work changed"};

const detectorNames: Record<string, string> = {
  table_math_contradiction: "Arithmetic and statistical checks",
  supp_xlsx_prng: "Random numbers in spreadsheets",
  supp_xlsx_affine_clone: "Repeated or rescaled columns",
  figure_panel_overlap: "Overlapping figure panels",
  clinical_methods_conflict: "Patient counts and trial methods",
  software_counterexample: "Software calculations",
  documented_record_primary: "Official notices and statements",
  workbook_collapse: "Spreadsheet formulas and precision",
  ml_leakage_reexec: "Data leakage in prediction models",
  reagent_sequence_blast: "Cell lines and genetic sequences",
  trial_outcome_switch_carlisle: "Trial outcomes and randomization",
  overturn_kill_gate: "Alternative explanations for a finding",
};
const detectorName = (key: string) => detectorNames[key] ?? key.replaceAll("_", " ");
const caseLink=(key:string)=>"/monitoring?case="+encodeURIComponent(key);
export default async function Page({searchParams}:{searchParams:Promise<{case?:string;view?:string;q?:string;page?:string;detector?:string}>}) {
  const params=await searchParams;
  const id=params.case || "";
  const view=params.view && Object.hasOwn(tabs,params.view)?params.view:"all";
  const term=params.q?.trim().toLowerCase() || "";
  const {cases,log,available,registry,shared,controls,lessons} = await monitoringData(id,false,true);
  const byId = new Map(cases.map(c=>[c.id,c]));
  const item = byId.get(id);
  const selected = registry.find(rule => rule.detectorId === params.detector);
  const listed = selected ? cases.filter(c => c.detector === selected.detectorId) : cases;
  const latest = log?.runs[0];
  const last = log?.runs.find(r=>r.count);
  const fresh = latest && latest.count>0 && Date.now()-latest.stamp<3600000;
  const scans=[...new Map(cases.filter(c=>c.checked!==null).map(c=>[c.doi,c])).values()];
  const tasks=cases.flatMap(c=>c.tasks.map(task=>({c,task})));
  const matches = tasks.filter(({c,task})=>(!id || c.id===id) && (view==="all" || task.kind===view || view==="method" && task.kind==="update") &&
    (!term || [c.title,c.id,c.slug,c.doi,c.location,task.question,task.reason,task.related].join(" ").toLowerCase().includes(term)))
    .toSorted((a,b)=>a.task.priority-b.task.priority || a.task.reports.length-b.task.reports.length || a.c.id.localeCompare(b.c.id));
  const history=log?.events ?? [];
  const page=Math.min(Math.max(1,Math.ceil(matches.length/10)),Math.max(1,Math.floor(Number(params.page)||1)));
  function link(next:string, index=1, search=term) {
    const query=new URLSearchParams({view:next});
    if (id && !["mine","health"].includes(next)) query.set("case",id);
    if (search && ["all","later","method"].includes(next)) query.set("q",search);
    if (index>1) query.set("page",String(index));
    return "/monitoring?"+query;
  }

  const delays=cases.flatMap(c=>c.reviewDays===null?[]:[c.reviewDays]).toSorted((a,b)=>a-b);
  const median=delays.length ? ((delays[Math.floor((delays.length-1)/2)]??0)+(delays[Math.floor(delays.length/2)]??0))/2 : null;
  const checks=tasks.filter(t=>t.task.kind==="later");
  const reports=checks.flatMap(t=>t.task.reports);
  return <div className="monitor">
    <div className="mon-kicker"><Activity size={17}/> Monitoring <span>{fresh?"Last run "+date(latest.stamp):last?"Checks delayed · Last success "+date(last.stamp):"Scheduled checks unavailable"}</span></div>
    <h1>{item ? item.title : "What needs another look?"}</h1>
    {item ? <><p className="mon-lead"><a href={item.path}>Read the finding</a> · {item.location} · <a href="/monitoring">All cases</a></p>
      <p>{item.revisionNote}</p>
      <p>{item.state.replay} · {item.checked===null?"No current citation scan":count(item.checked)+" later texts checked · "+item.possible+" possible uses"}{item.partial?" · Partial search":""}</p>
      <div className="mon-actions"><a href={link("changes")}>View check history</a><a href={item.path+"#investigation"}>Review the evidence</a><WatchButton doi={item.doi} title={item.title} /></div>
      <details><summary>Related cases and sources</summary>
        <p>Sharing a method or dataset alone does not show whether results are affected.</p>
        {item.peers.length===0 && !item.sources.length && <p>No linked checks found.</p>}
        {item.peers.map(key=><p key={key}><a href={caseLink(key)}>{byId.get(key)?.title}</a> · Same method</p>)}
        {shared.filter(g=>item.sources.includes(g.canonicalKey)).map(g=><p key={g.canonicalKey}><a href={g.url}>{g.registry} · {g.id}</a> · {g.papers.map(p=>p.title).join(" / ")}</p>)}
      </details></> :
      <p className="mon-lead">When a finding changes, trace who used it and where the same assumption applies. <a href="/monitoring?view=mine">Monitor my references →</a></p>}
    {!available && <p role="status">Live reviews are unavailable. Some cases and reports may be missing.</p>}
    {id && !item && <p role="alert">This case is unavailable. <a href="/monitoring">Browse all cases</a></p>}
    {!id && <dl className="mon-totals">
      <div><dt>Published cases</dt><dd>{cases.length}</dd></div>
      <div><dt>Full texts checked¹</dt><dd>{scans.length?count(scans.reduce((n,c)=>n+(c.checked??0),0)):"—"}</dd></div>
      <div><dt>Later-paper checks</dt><dd>{scans.length?checks.length:"—"}</dd></div>
    </dl>}
    <nav className="mon-tabs" aria-label="Monitoring views">{Object.entries(tabs).map(([key,title])=><a key={key} href={link(key)} aria-current={key===view?"page":undefined}>{title}</a>)}</nav>
    {view==="mine" ? <ReferenceMonitor/> : view==="health" ? <>
      <nav className="reading-jumps" aria-label="Coverage sections">
        <a href="#runs">Latest checks</a>
        <a href="#timing">Timing</a>
        <a href="#feedback">Reviewers</a>
        <a href="#methods">Methods</a>
        <a href="#register">Case register</a>
      </nav>
      <h2 id="runs">What ran</h2>
      <p>Runs every 30 minutes: compares revisions, decisions, reviews, methods, and citation passages, and reruns supported math on published inputs. Cannot verify raw data.</p>
      {latest && latest.count>0 ? <p>{latest.count} cases · {latest.scans} citation scans · {latest.replayed} calculations rerun ({latest.count-latest.replayed} without a completed calculation).</p> : <p>No successful latest run.</p>}
      <p>{cases.filter(c=>c.partial).length} partial searches · {cases.filter(c=>c.indexed===null).length} missing scans · {cases.filter(c=>c.state.replay==="Run failed").length} failed calculations.</p>
      {log && <p>Crossref checked {log.sources.recent}/{log.sources.total} DOIs in 25h ({log.sources.failed} retries, {log.sources.pending} awaiting private review; deposits may be routine edits).</p>}
      <details><summary>Recent scheduled runs</summary>{log?.runs.map(r=><p key={r.stamp}>{date(r.stamp)} · {r.count?r.count+" cases, "+r.scans+" scans, "+r.replayed+" calculations":"Case check failed"}</p>)}</details>
      <h2 id="timing">How long follow-up takes</h2>
      <p>{log?.timing?.observed ? "Detected "+log.timing.observed+" dated metadata changes averaging "+log.timing.hours+"h after Crossref deposit." : "No timed metadata changes yet."} Measures deposit detection speed separately from error discovery.</p>
      <p>{log?.decisions?.resolved ? log.decisions.resolved+" monitored cases resolved in "+log.decisions.days+" days on average." : "No resolved transitions yet."}</p>
      <h2 id="feedback">What reviewers reported</h2>
      <p>{checks.filter(t=>t.task.reports.length).length}/{checks.length} later-paper questions have reports ({reports.filter(r=>r.outcome==="Conclusion changed").length} changed, {reports.filter(r=>r.outcome==="Conclusion unchanged").length} unchanged). Reports can conflict.</p>
      <p>{delays.length?"Median time to independent human reproduction: "+median+" days ("+delays.length+" cases).":"No timed independent human reproductions yet."} {cases.filter(c=>c.state.decision==="overturned").length} overturned. <a href="/outcomes">Corrections and withdrawals</a>.</p>
      <h2>How checks improve</h2>
      {lessons.map(l=><div key={l.id}><h3>Accuracy comparison · rule {l.version}</h3>
        <p><a href={byId.get(l.id)?.path}>A challenge changed this comparison</a>. {l.question}</p>
        <p>{controls.filter(t=>t.passed).length} of {controls.length} test examples passed. Controls verify the rule in isolation and cannot estimate literature-wide accuracy.</p>
        {controls.map(t=><p key={t.name}>{t.name} · {t.result} · {t.passed?"Passed":"Failed"}</p>)}
        <a href="/monitoring?view=method">Recheck related assumptions →</a></div>)}
      <h2 id="methods">Which checks did PubBug use?</h2>
      <p>Select a method for controls, limits, and cases. Control false alarms do not predict real-paper error rates. <a href="/campaigns">Independent audits</a>.</p>
      <div className="mon-methods">
        {registry.map(rule => (
          <a key={rule.detectorId} href={"/monitoring?view=health&detector=" + encodeURIComponent(rule.detectorId) + "#register"}
            aria-current={selected === rule ? "true" : undefined}>
            <span>{detectorName(rule.detectorId)}</span>
            <span>{rule.uses.length} {rule.uses.length === 1 ? "case" : "cases"}</span>
          </a>
        ))}
      </div>
      <h2 id="register">{selected ? detectorName(selected.detectorId) : "Case register"}</h2>
      {selected && <>
        <p><a href="/monitoring?view=health#register">Show all cases</a> · <a href="#methods">Choose another method</a></p>
        <p>{selected.method}</p>
        <p><strong>{selected.negativeControlsTested} negative controls · {selected.falsePositivesObserved ?? "Unknown"} false alarms</strong></p>
        <p>{selected.caveats}</p>
        <p className="mon-foot">{selected.detectorId} · v{selected.version} · {selected.benchmarkCorpusId}</p>
        <h3>Cases using this check</h3>
      </>}
      {!listed.length && <p>No published cases use this check.</p>}
      <ReadingList label="cases" terms={listed.map(c => [c.id, c.title, c.doi, c.location, c.state.replay].join(" "))}>
        {listed.map(c => <p key={c.id} className="mon-record"><a href={caseLink(c.id)}>{c.title}</a><small>{c.state.replay}</small></p>)}
      </ReadingList>
    </> : view==="changes" ? <>
      <h2>Changes since monitoring began</h2>
      <p>Times show when PubBug observed an update. <a href={item?item.path+"#investigation":"/outcomes"}>Read the earlier record →</a></p>
      {!history.length && <p>{log?"No new changes recorded here.":"History unavailable."}</p>}
      <ReadingList label="changes" terms={history.map(event => [event.id, byId.get(event.id)?.title, labels[event.kind], date(event.stamp)].join(" "))}>
      {history.map(event=><article key={event.seq}><small>{date(event.stamp)} · {labels[event.kind] || "Record changed"}</small>
        <h3><a href={byId.get(event.id)?.path}>{byId.get(event.id)?.title || event.id}</a></h3>
        {["status","decision","replay","detector"].includes(event.kind) && <p>{event.before} → {event.after}</p>}
      </article>)}
      </ReadingList>
    </> : <>
      <form id="questions" className="mon-search" action="/monitoring">
        <input type="hidden" name="view" value={view}/>{id && <input type="hidden" name="case" value={id}/>}
        <input aria-label="Search follow-up questions" name="q" defaultValue={term} placeholder="Paper, DOI or method"/>
        <button className="run">Search</button>
      </form>
      <p><strong>{matches.length ? `${(page-1)*10+1}-${Math.min(page*10,matches.length)} of ` : ""}{matches.length} questions</strong> {term && <a href={link(view,1,"")}>Clear search</a>} · {view==="later"?"A citation alone does not establish reliance.":"Priority goes to changed methods and possible uses of corrected results."}</p>
      {!matches.length && <p>No matching questions. {item && <a href={item.path+"#investigation"}>See the case history.</a>}</p>}
      {matches.slice((page-1)*10,page*10).map(({c,task})=><article key={task.key} id={task.key}>
        <small>{kinds[task.kind]} · {c.location}</small>
        <h2><a href={c.path}>{c.title}</a></h2>
        <p>{task.reason}</p>
        {task.kind==="method" && task.related.split(",").map(key=><a className="mon-trigger" key={key} href={byId.get(key)?.path}>What changed in {byId.get(key)?.slug} → </a>)}
        {task.excerpt && <blockquote>{task.excerpt}</blockquote>}
        <p><strong>{task.question}</strong></p>
        <div className="mon-actions">
          <a href={task.evidence}>{task.kind==="later"?"Read the later paper":"Check the source"} <ArrowUpRight size={14}/></a>
          {task.kind==="review" && <a href={"/second-reading/"+c.id}>Start an independent review →</a>}
          <a href={caseLink(c.id)}>Case activity</a>
        </div>
        {task.reports.map(r=><p key={r.number}><a href={"/records/"+r.number}>Reported · {r.outcome}</a> · Check this account against the source</p>)}
        {task.kind!=="review" && available && <FollowUp range={c.range} task={task} doi={c.doi} id={c.id} path={c.path} revision={c.state.revision}/>}
      </article>)}
      <div className="mon-actions">{page>1 && <a href={link(view,page-1)+"#questions"}>← Previous</a>}{matches.length>10 && <span>Page {page} of {Math.ceil(matches.length/10)}</span>}{page*10<matches.length && <a href={link(view,page+1)+"#questions"}>Next →</a>}</div>
    </>}
    <div className="mon-foot">¹ Citing texts checked per source paper (texts can cite multiple sources). Leads capped at 30/case. <a href="/literature">Coverage and sources</a> · <a href={"/api/monitoring"+(id?"?case="+encodeURIComponent(id):"")}>Download data</a></div>
  </div>;
}
