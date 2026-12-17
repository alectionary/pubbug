import { byline } from "@/lib/community";
import { notFound } from "next/navigation";
import { first, scheduled, currentWeek, workbook7 } from "@/lib/weekly";
import { leads } from "@/lib/checks";
import { findUnifiedCase } from "@/lib/ledger";
import { Independent } from "@/components/Independent";
import { Invite } from "@/components/Invite";
import { community } from "@/lib/store";
import { records } from "@/lib/challenge";
import { WatchButton } from "@/components/WatchButton";
import { SyncStatus } from "@/components/SurfaceChrome";
import {
  buildMetadata,
  checkSeoDescription,
} from "@/lib/seo";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  const c = leads.find((row) => row.slug === slug);
  const unified = findUnifiedCase(slug);
  if (!c) {
    return buildMetadata({
      title: "Independent paper check",
      description: "Weekly independent scientific paper verification on PubBug.",
      path: "/weekly/" + slug,
      canonical: "/checks",
      robots: { index: false, follow: true },
    });
  }
  return buildMetadata({
    title: `Weekly review: ${c.question}`,
    description: checkSeoDescription(c),
    path: "/weekly/" + slug,
    canonical: unified?.canonicalPath ?? "/cases/" + slug,
    ogTitle: c.question,
    ogDescription: checkSeoDescription(c),
    ogImage: {
      url: "/api/og/" + slug,
      width: 1200,
      height: 630,
      type: "image/png",
      alt: c.question,
    },
  });
}

export default async function Page({ params }: Props) {
  const { slug } = await params;
  const week = currentWeek();
  const c = leads.find(row => row.slug === slug);
  if (!c) notFound();
  const unified = findUnifiedCase(slug);
  const data = await community().catch(() => null);
  const responses = data && records(data).filter(r => r.key === slug);
  const title = c.question;
  return <div className="narrow first-audit">
    <nav className="breadcrumb-bar" aria-label="Breadcrumb">
      <a href="/cases">Cases</a>
      <span aria-hidden="true">/</span>
      <span className="breadcrumb-id">Weekly review</span>
    </nav>
    <div className="eyebrow-row">
      <span className="pill pill-verified">{slug === scheduled(week) ? "Weekly review" : "Independent check"}</span>
      <span className="pill">{c.journal} · {c.year}</span>
      {!responses && <SyncStatus state="static-ledger" label="Live responses offline" />}
    </div>
    <h1>{title}</h1>
    <p className="page-lead">{c.title}</p>
    <Independent key={slug} check={c} {...(slug === first ? { workbook: workbook7 } : {})}>
      <h2 style={{ marginTop: 0 }}>Evidence and discussion</h2>
      {slug !== first && <details className="disclosure-clean"><summary>Reproduction method</summary><div className="disclosure-clean-body" style={{ paddingTop: 12 }}><p style={{ marginBottom: 0 }}>{c.steps}</p></div></details>}
      <p><a target="_blank" rel="noreferrer" href={c.credit}>Read the Bunsen analysis ↗</a></p>
      {!responses ? <p style={{ marginBottom: 0 }}>Live community responses are currently offline. You can inspect the case record or download the source workbook above.</p> : responses.length === 0 ? <p style={{ marginBottom: 0 }}>No published responses yet. A different explanation is welcome.</p> :
        responses.map(r => <p key={r.entry.number}><a href={r.url}>{r.label} by {byline(r.entry.handle)}</a> · {r.entry.comment?.body}</p>)}
    </Independent>
    <div className="actions">
      <Invite question={title} url={"https://pubbug.org/weekly/" + slug} />
      <WatchButton doi={c.doi} title={c.title}/>
      <a href={unified?.canonicalPath ?? "/cases/" + slug}>Full discussion →</a>
    </div>
    {week>0 && <h2>Previous reviews</h2>}
    <p>Each Monday at 00:00 UTC, <a href="/weekly">the featured paper</a> changes. Share this page to keep the same question.</p>
    {Array.from({length:Math.min(week,8)},(_,i) => scheduled(week-i-1)).map(s => <p key={s}><a href={"/weekly/"+s}>{leads.find(l=>l.slug===s)?.question}</a></p>)}
  </div>;
}
