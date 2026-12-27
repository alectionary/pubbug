import { JsonLd } from "@/components/JsonLd";
import { ReadingList } from "@/components/ReadingList";
import { unifiedCases, STATUS_LABELS, EVIDENCE_LABELS } from "@/lib/ledger";
import { community } from "@/lib/store";
import {
  SITE_URL,
  absoluteUrl,
  breadcrumbJsonLd,
  buildMetadata,
} from "@/lib/seo";
import s from "../contributors.module.css";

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
  return <div className="narrow reader-history">
    <JsonLd
      data={[
        {
          "@context": "https://schema.org",
          "@type": "ProfilePage",
          url: absoluteUrl("/@bunsen"),
          isPartOf: { "@id": `${SITE_URL}/#website` },
          mainEntity: {
            "@type": "Organization",
            name: "Bunsen",
            url: "https://bunsen.science/audits/",
            sameAs: ["https://bunsen.science/"],
            interactionStatistic: {
              "@type": "InteractionCounter",
              interactionType: "https://schema.org/WriteAction",
              userInteractionCount: cases.length,
            },
          },
        },
        breadcrumbJsonLd([
          { name: "PubBug", path: "/" },
          { name: "Contributors", path: "/contributors" },
          { name: "Bunsen", path: "/@bunsen" },
        ]),
      ]}
    />
    <p className="meta">Research contributor</p>
    <h1>Bunsen</h1>
    <p className={s.bunsenIntro}><a href="https://bunsen.science/audits/">Bunsen Science</a> investigates published research. Each finding includes source evidence to reproduce or challenge; report counts show submissions and do not imply independent confirmation.</p>
    {!data && <p role="status">Community review counts are temporarily unavailable.</p>}
    <nav aria-label="Filter findings" className={s.bunsenTabs}>
      {groups.map(g => <a key={g.name} aria-current={selected === g ? "page" : undefined} href={"/@bunsen?show="+encodeURIComponent(g.name)}><span>{g.name}</span><span className={s.bunsenCount}>{g.items.length}</span></a>)}
    </nav>
    <h2>{selected.name}</h2>
    {!selected.items.length && <p>None recorded.</p>}
    <ReadingList key={selected.name} label="findings" terms={selected.items.map(c => [c.title,c.caseId,c.doi,c.journal,c.location,c.publishedAt,STATUS_LABELS[c.status]].join(" "))}>
    {selected.items.map(c => <article key={c.caseId} className="finding-entry">
      <div className="meta">{c.publishedAt} · {c.journal} · {Array.from(new Set(c.evidenceBlocks.map(b => EVIDENCE_LABELS[b.kind]))).join(", ")}</div>
      <h3><a href={c.canonicalPath}>{c.title}</a></h3>
      <p>{data && <>{STATUS_LABELS[c.status]} · {c.reproductions} reproduction {c.reproductions === 1 ? "report" : "reports"} · {c.challenges} {c.challenges === 1 ? "challenge" : "challenges"} · </>}<a href={c.publication?.archive}>Proof files</a></p>
    </article>)}
    </ReadingList>
  </div>;
}
