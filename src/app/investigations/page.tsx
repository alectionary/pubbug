import styles from "@/app/investigations/reading.module.css";
import { paperLink } from "@/lib/community-meta";
import { caseReading } from "@/lib/domain/case-reading";
import { STATUS_LABELS, unifiedCases, caseDecision } from "@/lib/ledger";
import { community } from "@/lib/store";
import { buildMetadata } from "@/lib/seo";
import { WatchButton } from "@/components/WatchButton";
import { caseParticipation } from "@/lib/review-scope";

export const dynamic = "force-dynamic";

export const metadata = buildMetadata({title:"Open investigations",description:"Recheck a published criticism, test an explanation or find an author’s response.",path:"/investigations"});

export default async function Desk(){
  const data = await community().catch(()=>null);
  const items = unifiedCases(data).filter(c=>caseDecision(c.baseStatus)==="outstanding").map(c=>{
    const {comments,assessments}=caseParticipation(c,data);
    const responses=comments.filter(e=>e.comment.authorDeclared || e.comment.kind==="author-response");
    const latest=Math.max(0,...comments.map(e=>e.created),...assessments.map(a=>a.entry.created));
    return {c,responses,latest};
  }).toSorted((a,b)=>Number(!!b.c.challenges)-Number(!!a.c.challenges) || b.latest-a.latest || (b.c.publishedAt || "").localeCompare(a.c.publishedAt || ""));
  return <div className={styles.page}>
    <div className={styles.eyebrow}><span>Investigations</span></div>
    <h1>Open investigations</h1>
    <p className="page-lead">Read the source first, then compare your answer with other readers.</p>
    <nav className={styles.jumpNav} aria-label="Investigation sections">
      <a href="/great-ai-audit">Great AI Audit findings</a>
      <a href="/">Find a paper</a>
      <a href="/outcomes">What changed</a>
      <a href="/missions">Blind reviews</a>
      <a href="/?following=1">Following</a>
    </nav>
    <article className={`card ${styles.leadCard}`}>
      <small>27 December 2026 · Independent rechecks</small>
      <h2><a href="/investigations/rechecks#rechecks">What holds up when we check the files?</a></h2>
      <p>Trace a published report back to the original spreadsheet, or <a href="/investigations/rechecks#directory">search by auditor or paper</a>.</p>
    </article>
    <article className={`card ${styles.leadCard}`}>
      <small>18 December 2026 · Blacklight</small>
      <h2><a href="/investigations/blacklight">Can a random number generator reproduce published data?</a></h2>
      <p>Two Blacklight formulas matched every value checked; the third differed on 11 readings.</p>
    </article>
    <h2>Questions for readers</h2>
    <p>Disputed findings come first.</p>
    {!data && <p role="status">Reader activity is unavailable. Showing saved cases.</p>}
    {items.slice(0,12).map(({c,responses})=><article className="card" key={c.caseId}>
      <small>{c.group} · {c.journal} · {STATUS_LABELS[c.status]}</small>
      <h3><a href={c.canonicalPath}>{caseReading(c).title}</a></h3>
      {c.doi && <p><a href={paperLink(c.doi)}>{c.paperTitle || c.doi}{c.journal ? ` (${c.journal}${c.year > 0 ? `, ${c.year}` : ""})` : ""}</a></p>}
      <p>{c.question}</p>
      <p><a href={c.source}>Open the source</a> · {c.location}</p>
      {c.response && <p>{c.response}</p>}
      {responses.map(r=><p key={r.number}><a href={"/records/"+r.number}>Author reply (self-declared)</a></p>)}
      <div className="actions"><a href={c.canonicalPath+"#investigation"}>Compare explanations</a><a href={c.canonicalPath+"#verify"}>Challenge or verify</a><WatchButton title={c.paperTitle} doi={c.doi}/></div>
    </article>)}
    <a className={styles.backLink} href="/cases">Browse every case →</a>
  </div>;
}
