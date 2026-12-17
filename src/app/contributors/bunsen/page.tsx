import { unifiedCases, STATUS_LABELS, EVIDENCE_LABELS } from "@/lib/ledger";
import { community } from "@/lib/store";
import { buildMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";
export const metadata = buildMetadata({
  title: "Bunsen · Research contributor",
  description: "Explore Bunsen’s findings, evidence, challenges and journal updates on PubBug.",
  path: "/@bunsen",
});

export default async function Bunsen({ searchParams }: {searchParams: Promise<{show?: string}>}) {
  const { show } = await searchParams;
  const data = await community().catch(() => null);
  const cases = unifiedCases(data).filter(c => c.origin === "bunsen").toSorted((a,b) => (b.publishedAt || "").localeCompare(a.publishedAt || ""));
  const all = {name: "All findings", items: cases};
  const groups = [
    all,
    ...(data ? [
      {name: "Reproduction reports", items: cases.filter(c => c.reproductions)},
      {name: "Challenges", items: cases.filter(c => c.challenges)},
    ] : []),
    {name: "Corrections", items: cases.filter(c => c.corrected)},
    {name: "Retractions", items: cases.filter(c => c.status === "retracted")},
    {name: "Withdrawals", items: cases.filter(c => c.status === "withdrawn")},
  ];
  const selected = groups.find(g => g.name === show) || all;
  return <div className="narrow">
    <p className="meta">Research contributor</p>
    <h1>Bunsen</h1>
    <p><a href="https://bunsen.science/audits/">Bunsen Science</a> investigates published research. Each finding below includes the evidence and a place to reproduce or challenge it. Reports count submissions, not independent confirmations.</p>
    {!data && <p role="status">Community review counts are temporarily unavailable.</p>}
    <nav aria-label="Filter findings" style={{display:"flex",flexWrap:"wrap",gap:12,marginBlock:24}}>
      {groups.map(g => <a className={selected === g ? "cta" : "run"} key={g.name} aria-current={selected === g ? "page" : undefined} href={"/@bunsen?show="+encodeURIComponent(g.name)}>{g.name} · {g.items.length}</a>)}
    </nav>
    <h2>{selected.name}</h2>
    {!selected.items.length && <p>None recorded.</p>}
    {selected.items.map(c => <article key={c.caseId} style={{paddingBlock:20,borderBottom:"1px solid currentColor"}}>
      <div className="meta">{c.publishedAt} · {c.journal} · {Array.from(new Set(c.evidenceBlocks.map(b => EVIDENCE_LABELS[b.kind]))).join(", ")}</div>
      <h3><a href={c.canonicalPath}>{c.title}</a></h3>
      <p>{data && <>{STATUS_LABELS[c.status]} · {c.reproductions} reproduction {c.reproductions === 1 ? "report" : "reports"} · {c.challenges} {c.challenges === 1 ? "challenge" : "challenges"} · </>}<a href={c.publication?.archive}>Proof files</a></p>
    </article>)}
  </div>;
}
