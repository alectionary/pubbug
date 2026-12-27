import { byline } from "@/lib/community-meta";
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
  truncateText,
} from "@/lib/seo";
import styles from "../weekly.module.css";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  const c = leads.find((row) => row.slug === slug);
  if (!c) {
    return buildMetadata({
      title: "Independent paper check",
      description: "Weekly independent scientific paper verification on PubBug.",
      path: "/weekly/" + slug,
      robots: { index: false, follow: true },
    });
  }
  return buildMetadata({
    title: truncateText(`Weekly review: ${c.question}`, 58),
    description: checkSeoDescription(c),
    path: "/weekly/" + slug,
    robots: { index: false, follow: true },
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
  const allRecords = data ? records(data) : null;
  const responses = allRecords ? allRecords.filter(r => r.key === slug) : null;
  const nextDropMs = Date.UTC(2026, 11, 14) + (week + 1) * 604800000;
  const nextDropDate = new Date(nextDropMs).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
  const daysRemaining = Math.max(1, Math.ceil((nextDropMs - Date.now()) / 86400000));
  const title = c.question;
  return <div className={`narrow first-audit ${styles.page}`}>
    <nav className="breadcrumb-bar" aria-label="Breadcrumb">
      <a href="/cases">Cases</a>
      <span aria-hidden="true">/</span>
      <span className="breadcrumb-id">Weekly review</span>
    </nav>
    <div className="eyebrow-row">
      <span className="pill pill-verified" style={{ fontSize: 12 }}>{slug === scheduled(week) ? "Weekly review" : "Independent check"}</span>
      <span className="pill" style={{ fontSize: 12 }}>{c.journal} · {c.year}</span>
      {!responses && <SyncStatus state="static-ledger" label="Live responses offline" />}
    </div>
    <h1>{title}</h1>
    <p className="page-lead">{c.title}</p>
    <Independent key={slug} check={c} {...(slug === first ? { workbook: workbook7 } : {})}>
      <h2 style={{ marginTop: 0 }}>Evidence and discussion</h2>
      {slug !== first && <details className="disclosure-clean"><summary>Reproduction method</summary><div className="disclosure-clean-body" style={{ paddingTop: 12 }}><p style={{ marginBottom: 0 }}>{c.steps}</p></div></details>}
      <p><a target="_blank" rel="noreferrer" href={c.credit}>Read the Bunsen analysis ↗</a></p>
      {!responses ? <p style={{ marginBottom: 0 }}>Live responses are offline. Inspect the case record or download the source workbook above.</p> : responses.length === 0 ? <p style={{ marginBottom: 0 }}>No published responses yet. Alternative explanations welcome.</p> :
        responses.map(r => <p key={r.entry.number}><a href={r.url}>{r.label} by {byline(r.entry.handle)}</a> · {r.entry.comment?.body}</p>)}
    </Independent>
    <div className="actions">
      <a className="run" style={{ minHeight: 44 }} href={(unified?.canonicalPath ?? "/cases/"+slug)+"#compose-comment"}>Ask about this result</a>
      <Invite question={title} url={"https://pubbug.org/weekly/" + slug} />
      <WatchButton doi={c.doi} title={c.title}/>
      <a style={{ minHeight: 44, display: "inline-flex", alignItems: "center" }} href="/feed.xml">Weekly RSS</a>
      <a style={{ minHeight: 44, display: "inline-flex", alignItems: "center" }} href="/checks#first=1">Next open check</a>
      <a style={{ minHeight: 44, display: "inline-flex", alignItems: "center" }} href={(unified?.canonicalPath ?? "/cases/" + slug)+"#discussion"}>Full discussion</a>
    </div>
    {week>0 && <h2>Previous reviews</h2>}
    <p>The <a href="/weekly">featured paper</a> rotates Mondays at 00:00 UTC. Next: {nextDropDate} (00:00 UTC · {daysRemaining} {daysRemaining === 1 ? "day" : "days"}). Share this URL to link directly to this question.</p>
    {Array.from({length:Math.min(week,8)},(_,i) => scheduled(week-i-1)).map(s => {
      const count = allRecords ? allRecords.filter(r => r.key === s).length : null;
      return <p key={s}>
        <a href={"/weekly/"+s}>{leads.find(l=>l.slug===s)?.question}</a>
        {count !== null && (
          <>
            {" · "}
            {count === 0
              ? "0 responses · Needs first check"
              : `${count} ${count === 1 ? "response" : "responses"}`}
          </>
        )}
      </p>;
    })}
  </div>;
}
