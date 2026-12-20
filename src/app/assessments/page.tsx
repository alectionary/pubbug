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
  conflict: "Discrepancy",
  insufficient: "More evidence needed",
  limited: "Partial support",
  consistent: "Consistent",
  waiting: "Awaiting assessment",
};

export default async function Page({searchParams}: {searchParams: Promise<{show?: string}>}) {
  const {show} = await searchParams;
  const data = await community().catch(() => null);
  if (!data) return <div className="narrow"><h1>Evidence assessments</h1><p>We couldn’t load the assessment list. <a href="/assessments">Try again</a></p></div>;
  const rows = records(data);
  const filter = show && Object.hasOwn(labels,show) ? show : "";
  const visible = rows.filter(r => !filter || (r.entry.editorial?.decision ?? "waiting") === filter);
  return <div className="narrow">
    <nav className="breadcrumb-bar"><a href="/community">Community</a> / Evidence assessments</nav>
    <h1>Evidence assessments</h1>
    <p className="page-lead">PubBug has assessed {data.editorialCount} of {rows.length} public submissions. {rows.length-data.editorialCount} await assessment.</p>
    <p>These AI-assisted checks cover specific claims. A discrepancy can be in the paper or the submission. Open a record to compare the original wording and the evidence. <a href="/moderation#editorial">How this works</a></p>
    <nav className="actions" aria-label="Filter by assessment">
      <a className={filter ? "run" : "cta"} href="/assessments">All {rows.length}</a>
      {Object.entries(labels).map(([key,label]) => <a key={key} className={filter===key?"cta":"run"} href={"/assessments?show="+key}>{label} · {rows.filter(r=>(r.entry.editorial?.decision ?? "waiting")===key).length}</a>)}
    </nav>
    {visible.length === 0 && <p>No submissions in this category.</p>}
    {visible.map(({entry,doi,label}) => <article key={entry.number} className="card" style={{overflowWrap:"anywhere"}}>
      <div className="meta">{label} · {labels[entry.editorial?.decision ?? "waiting"]}</div>
      <h2 style={{fontSize:"1.1rem"}}><a href={"/records/"+entry.number}>#{entry.number} · {doi || "View submission"}</a></h2>
      {entry.editorial && <><p>{entry.editorial.reason}</p><p><strong>Next check</strong> · {entry.editorial.next}</p></>}
    </article>)}
  </div>;
}
