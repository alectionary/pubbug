import { Correspondence } from "@/components/Correspondence";
import { ReadingList } from "@/components/ReadingList";
import styles from "@/app/investigations/reading.module.css";
import { Accountability } from "@/components/Accountability";
import { paperLink } from "@/lib/community-meta";
import { STATIC_CASES, STATUS_LABELS } from "@/lib/ledger";
import { breadcrumbJsonLd, buildMetadata, collectionListJsonLd } from "@/lib/seo";
import { JsonLd } from "@/components/JsonLd";
import { caseReading } from "@/lib/domain/case-reading";
import { checkedOn, workbookRecheck } from "@/lib/domain/workbook-rechecks";
import { traceFor } from "@/lib/trace-index";

export const dynamic = "force-dynamic";

const description="Track corrections, retractions, author responses, and finding revisions. Inspect evidence and rerun published checks.";
export const metadata=buildMetadata({title:"Research corrections, responses and retractions",description,path:"/outcomes"});

const date=(c:typeof STATIC_CASES[number])=>c.correspondence?.lastEventDate || c.publishedAt || "";
function paperLabel(c:typeof STATIC_CASES[number]){
  const title=c.paperTitle || c.doi;
  if (!c.journal) return title;
  return `${title} (${c.journal}${c.year > 0 ? `, ${c.year}` : ""})`;
}
export default function Outcomes(){
  const updates=STATIC_CASES.filter(c=>["corrected","withdrawn","overturned","retracted"].includes(c.status) || c.response || ["author-responded","resolved","clarified","editor-engaged"].includes(c.correspondence?.status || "")).toSorted((a,b)=>date(b).localeCompare(date(a)));
  const replays=STATIC_CASES.filter(c=>traceFor(c));
  const reports = replays.flatMap(c=>{
    const report = workbookRecheck(c);
    return report ? [{c,report}] : [];
  });
  const pairs = reports.flatMap(({report})=>report.comparisons);
  const hits = pairs.filter(pair=>pair.matches===pair.rows).length;
  return <div className={styles.page}>
    <JsonLd data={[
      collectionListJsonLd({name:"Research outcomes",description,path:"/outcomes",items:updates.map(c=>({name:c.title,path:c.canonicalPath,description:c.location}))}),
      breadcrumbJsonLd([{name:"PubBug",path:"/"},{name:"Outcomes",path:"/outcomes"}]),
    ]}/>
    <div className={styles.eyebrow}><span>Outcomes &amp; revisions</span></div>
    <h1>What changed after publication?</h1>
    <nav className={styles.jumpNav} aria-label="Outcome sections">
      <a href="#updates">Responses and decisions ({updates.length})</a>
      <a href="#workbooks">Source files ({replays.length})</a>
      <a href="/participation">Participation</a>
    </nav>
    <div className={styles.statStrip}>
      <div className={styles.statCard}><strong>{updates.length}</strong><span>Responses &amp; decisions</span></div>
      <div className={styles.statCard}><strong>{reports.length}</strong><span>Workbooks rechecked</span></div>
      <div className={styles.statCard}><strong>{hits}/{pairs.length}</strong><span>Exact column pairs</span></div>
    </div>
    <p>Revising our explanation can leave the observation intact. <a href="/campaigns#accuracy">See how independent reviewers assess observations, explanations, and conclusions separately</a>.</p>
    {STATIC_CASES.filter(c=>c.answer).map(c=><article key={c.caseId} className={`card ${styles.callout}`}>
      <small>Challenge answered · {c.answer?.date}</small>
      <h2><a href={c.canonicalPath+"#answer"}>{caseReading(c).title}</a></h2>
      <p>{c.answer?.answer}</p>
      <p><a href={c.answer?.source.url}>See the source</a>{c.doi && <> · <a href={paperLink(c.doi)}>{paperLabel(c)}</a></>}</p>
    </article>)}
    <p className="page-lead">Author replies, journal corrections, and PubBug revisions each get their own record.</p>

    <p><a href="/accountability">Read challenges, appeals and conflict disclosures</a></p>
    <Accountability/>
    <h2 id="updates">Responses and decisions</h2>
    <ReadingList label="updates" terms={updates.map(c => [c.title,c.paperTitle,c.journal,c.doi,c.year,STATUS_LABELS[c.status],c.response].join(" "))}>
    {updates.map(c=><article className="card" key={c.caseId}>
      <small>{c.journal} · {c.year} · {c.doi}</small>
      <h3><a href={c.canonicalPath}>{c.title}</a></h3>
      {c.doi && <p><a href={paperLink(c.doi)}>{paperLabel(c)}</a></p>}
      <p>{STATUS_LABELS[c.status]}</p>
      <Correspondence item={c}/>
      {c.response && <p>{c.response}</p>}
      {c.revisionNote && <details><summary>How the investigation changed</summary><p>{c.revisionNote}</p></details>}
      {c.publicUpdates?.map((link,i)=><p key={link}><a href={link}>Public update {i+1} ↗</a></p>)}
    </article>)}
    </ReadingList>
    <h2 id="workbooks">Recheck the source data</h2>
    <p>Rerun selected rows, shift the alignment, and compare with the source file. Rerunning the same formula is not an independent review.</p>
    {reports.length>0 && <section id="rechecked" className="card">
      <small>Automated source check · {checkedOn}</small>
      <h3>What the original files confirm</h3>
      <p>We re-downloaded {reports.length} workbooks. Files and selected cells matched our copies. Every row matched in {hits} of {pairs.length} column pairs under the original scale, offset, and tolerance.</p>
      <p>Shared zeros can inflate matches, so we also shifted one column by a row as a control. This checks arithmetic only. It cannot explain how the data were produced or invalidate a conclusion.</p>
      <p><a href="/workbook-rechecks.json" download>Download the measurements and file hashes</a> · <a href="/second-reading">Review a paper yourself</a></p>
      <ReadingList label="workbooks" anchors={reports.map(({c}) => "file-" + c.caseId)}
        terms={reports.map(({c,report}) => [caseReading(c).title,c.doi,c.caseId,report.sheet].join(" "))}>
      {reports.map(({c,report})=><article className={styles.workbook} key={c.caseId} id={"file-"+c.caseId}>
        <h3><a href={c.canonicalPath}>{caseReading(c).title}</a></h3>
        <p><a href={report.url}>{report.sheet} · Original workbook</a> · <a href={c.canonicalPath+"#replay"}>Try another alignment</a>{c.doi && <> · <a href={paperLink(c.doi)}>{paperLabel(c)}</a></>}</p>
        {report.comparisons.map(p=><p key={p.columns}>Columns {p.columns} · {p.matches} of {p.rows} matched, including {p.sharedZeros} shared zeros. After shifting, {p.shifted} of {p.rows-1} matched.</p>)}
      </article>)}
      </ReadingList>
    </section>}
    {replays.filter(c=>!workbookRecheck(c)).map(c=><p key={c.caseId}><a href={c.canonicalPath+"#replay"}>{c.title}</a>{c.doi ? <> · <a href={paperLink(c.doi)}>{paperLabel(c)}</a></> : <> · {c.journal} {c.year}</>}</p>)}
    <a className={styles.backLink} href="/tools/duplicate-spectrum-checker">Compare two other traces →</a>
  </div>;
}
