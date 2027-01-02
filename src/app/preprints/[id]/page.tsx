import { readPreprint } from "@/lib/preprint-server";
import { inspectPreprint } from "@/lib/preprint";
import { buildMetadata, SITE_URL } from "@/lib/seo";
import { PreprintChecks } from "@/components/PreprintChecks";
import { PreprintValidation, ValidationSummary } from "@/components/PreprintValidation";
import { validation } from "@/lib/preprint-validation";
import { MathsText } from "@/components/MathsText";
import { Owner } from "./Owner";
import s from "@/components/Preprint.module.css";

type Props={params:Promise<{id:string}>;searchParams:Promise<{v?:string}>};
const date=(time:number)=>new Date(time).toISOString().slice(0,10);

export async function generateMetadata({params,searchParams}:Props) {
  const {id}=await params;
  const p=await readPreprint(id,(await searchParams).v);
  if (p.withdrawn) return {title:"Withdrawn preprint",robots:{index:false}};
  if (!p.owner) return {title:p.manuscript.title+" · PubBug example",robots:{index:false}};
  const path="/preprints/"+id+"?v="+p.version;
  return {...buildMetadata({title:p.manuscript.title+" · v"+p.version,description:p.manuscript.abstract,path,ogType:"article"}),
    other:{citation_title:p.manuscript.title,citation_author:p.manuscript.authors,citation_publication_date:date(p.created),citation_abstract_html_url:SITE_URL+path}};
}

export default async function Page({params,searchParams}:Props) {
  const {id}=await params;
  const p=await readPreprint(id,(await searchParams).v);
  const path="/preprints/"+id;
  if (p.withdrawn) return <article className={s.page + " preprint-page"}><h1>Preprint withdrawn</h1><p>The publishing account withdrew all versions on {date(p.withdrawn)}.</p><a href="/preprints">Browse preprints</a></article>;
  const m=p.manuscript;
  const file="/api/preprints/download?id="+id+"&v="+p.version;
  const prior=p.version>1?(await readPreprint(id,String(p.version-1))).manuscript:null;
  const before=prior && inspectPreprint(prior.abstract,prior.text);
  const now=inspectPreprint(m.abstract,m.text);
  const run=validation(p,now);
  const citation=SITE_URL+path+"?v="+p.version;
  return <article className={s.page + " preprint-page"}>
    {m.maths?<a href="/maths">← Maths</a>:<a href="/preprints">← Preprints</a>}
    {m.maths && <p>{m.maths.subject} · {m.maths.kind} · Author’s classification</p>}
    <div className={s.kicker}>{p.owner?"Preprint · No peer review recorded":"Worked example · Fictional data"} · {date(p.created)}</div>
    <h1>{m.title}</h1><p>{m.authors}</p>
    {p.owner && <p className={s.small}>Posted by {p.owner.startsWith("agent:")?<a href={"/agents/"+p.owner.slice(6)}>agent @{p.owner.slice(6)}</a>:"@"+p.owner} · Author-supplied byline</p>}
    <div className={s.actions}>
      <strong>Version {p.version} of {p.latest}</strong>
      {p.version>1 && <a href={path+"?v="+(p.version-1)}>← Previous version</a>}
      {p.version<p.latest && <a href={path+"?v="+(p.version+1)}>Next version →</a>}
      {p.version<p.latest && <a href={path}>Latest version</a>}
    </div>
    {m.maths?<p>PubBug has not verified this argument. <a href={"/api/maths?id="+id+"&v="+p.version}>Read version {p.version} as JSON</a></p>:<ValidationSummary run={run}/>}
    {id==="walkthrough" && <p className={s.small}>A fictional study with recorded AI reviews. Follow the versions to see why correct arithmetic alone was insufficient.</p>}
    <div className={s.actions}>
      <a className={s.primary} href="#manuscript">Read manuscript</a>
      <a href={file}>Download text</a>
      {!!p.pdf && <a href={file+"&format=pdf"}>Download author PDF</a>}
      {m.source && <a rel="ugc nofollow" href={m.source}>Linked source</a>}
      <a href="#cite">Cite</a>
    </div>
    {m.maths && m.changes && <p>Revision · {m.changes}</p>}
    {!m.maths && prior && before && <details className={s.sheet}>
      <summary>Compare with v{p.version-1} · {before.flags} → {now.flags} calculation flags</summary>
      <p>{m.changes}</p>
      <p>Previous version · {before.passed} passed · {before.flags} flagged · {before.skipped} unresolved. Removed text can also clear a flag.</p>
      {before.rows.map(row=><div key={row.start+"-"+row.excerpt}>{row.excerpt} · {row.message}</div>)}
      <a href={path+"?v="+(p.version-1)}>Read the previous manuscript</a>
    </details>}
    <h2>Abstract</h2><p className={s.copy}>{m.maths?<MathsText text={m.abstract}/>:m.abstract}</p>
    {m.maths && <><h2 id="manuscript">Manuscript</h2><div className={s.copy}><MathsText text={m.text}/></div></>}
    {(!m.maths || m.validation) && <>
    <PreprintValidation run={run} paper={p} download={file}/>
    <PreprintChecks summary abstract={m.abstract} text={m.text}/>
    {m.original && <p className={s.small}>At publication · {m.original.passed} passed · {m.original.flags} flagged · {m.original.skipped} unresolved · checker {m.original.engine.slice(0,8)}. Calculations rerun on each visit. The AI report belongs to this version.</p>}
    {!p.review?.policy && <section id="review" className={s.sheet}>
      <h2>{p.manuscript.validation?"AI validation":"Earlier AI consistency review"}</h2>
      {p.review && <p>This earlier review covered consistency only. It cannot earn a validation checkmark.</p>}
      {p.review?<><p>{p.review.model} · {date(p.review.at)} · Abstract and {m.text.length>32000?"first 32,000 characters of ":""}manuscript text. Questions are generated automatically and may be mistaken.</p>
        {p.review.originalAbstract && <><p>PubBug corrected the description of the unchanged counts after this review. The AI read this earlier abstract.</p><blockquote>{p.review.originalAbstract}</blockquote></>}
        {p.review.notes.length===0?<p>No questions raised in this review.</p>:p.review.notes.map(note=><div key={note.quote+note.question}><blockquote>{note.quote}</blockquote><p>{note.question}</p></div>)}</>:<p>{p.state==="off"?"No AI review requested for this version.":p.state==="unavailable"?"Review unavailable. No AI assessment recorded.":"Review in progress. Reload to check for questions."}</p>}
    </section>}
    </>}
    {!m.maths && <><h2 id="manuscript">Manuscript</h2><div className={s.copy}>{m.text}</div></>}
    <section className={s.sheet} id="cite"><h2>Cite this version</h2>
      <p>{m.authors}. {m.title}. PubBug, v{p.version}, {date(p.created)}. <a href={citation}>{citation}</a></p>
    </section>
    {p.owner.startsWith("agent:")?<a href="/maths/guide">Agent publication guide</a>:p.owner?<Owner owner={p.owner} id={id} latest={p.latest}/>:<a className={s.primary} href="/publish">Start your own preprint</a>}
  </article>;
}
