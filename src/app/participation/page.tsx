import { traceFor } from "@/lib/trace-index";
import { newReviewCoverage } from "@/lib/domain/investigations";
import { community, store } from "@/lib/store";
import { channels, stages } from "@/lib/participation";
import {
  EPISTEMIC_LABELS,
  STATUS_LABELS,
  unifiedCases,
  type CaseStatus,
  type EpistemicClass,
} from "@/lib/ledger";
import { JsonLd } from "@/components/JsonLd";
import { SyncStatus } from "@/components/SurfaceChrome";
import { breadcrumbJsonLd, buildMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata = buildMetadata({
  title: "Participation and open ledger metrics",
  description:
    "Public participation and verification ledger metrics for PubBug: indexed cases, journals covered, epistemic classes, and review activity.",
  path: "/participation",
});

export default async function Page() {
  const response = await store({ op: "participation" }).catch(() => null);
  const live = response?.ok
    ? ((await response.json()) as {
        totals: { source: string; stage: string; n: number }[];
        registrations: number;
        submissions: number;
        published: number;
        people: number;
        repeat: number;
        pending: number;
        reviewers: number;
        enrolled: number;
        weeklyReviewers: number;
      })
    : null;

  const snapshot = await community().catch(()=>null);
  const coverage = snapshot && newReviewCoverage(unifiedCases(snapshot),snapshot,Date.now());
  const cases = unifiedCases(null);
  const uniquePapers = new Set(cases.map((c) => c.doi.toLowerCase())).size;
  const uniqueJournals = new Set(cases.map((c) => c.journal).filter(Boolean)).size;
  const executableProofs = cases.filter((c) => Boolean(c.proof || traceFor(c))).length;

  const byClass = new Map<EpistemicClass, number>();
  const byStatus = new Map<CaseStatus, number>();
  for (const c of cases) {
    byClass.set(c.epistemicClass, 1 + (byClass.get(c.epistemicClass) ?? 0));
    byStatus.set(c.status, 1 + (byStatus.get(c.status) ?? 0));
  }

  const labels = [
    "Visited",
    "Club guide",
    "Started a check",
    "Calculation completed",
    "Began evidence",
    "Reached sign-up",
    "Shared an invitation",
    "Weekly review",
    "Review desk",
    "Ran a source comparison",
    "Tried a shifted control",
    "Screened a file",
    "Viewed findings feed", "Viewed a finding after the feed", "Viewed a finding", "Entered review text", "Met review length requirements", "Review published in browser",
    "Feedback · source inaccessible", "Feedback · unclear check", "Feedback · too technical", "Feedback · clear",
    "Submitted matching search", "Submitted unmatched search", "Reached the end of the explanation",
    "Typed a search", "Viewed a paper after searching", "Opened evidence or source", "Chose to review",
    "Picked an investigation", "Chose an AI agent", "Followed updates", "Visited on a later UTC day in this browser",
    "Saw the patient question", "Tried an answer", "Opened the study from the question", "Started a review from the question", "Published a review from the question",
    "Accounts created",
    "Submissions received",
  ];
  const events = [...stages, "registered", "submitted"];

  const total = (step: string) => live?.totals.reduce((sum,row) => sum + (row.stage === step ? row.n : 0),0) ?? 0;
  const paths = [
    ["feed","opened","Feed → finding"],
    ["finding","story_end","Finding → end of explanation"],
    ["finding","evidence_open","Finding → chose evidence or source"],
    ["searching","paper_open","Search → paper record"],
    ["finding","review_open","Finding → chose to review"],
    ["finding","writing","Finding → entered review text"],
    ["writing","ready","Wrote → met minimum lengths"],
    ["ready","published_review","Ready → published"],
  ] as const;
  return (
    <div className="narrow-wide">
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "PubBug", path: "/" },
          { name: "Participation", path: "/participation" },
        ])}
      />
      <nav className="breadcrumb-bar" aria-label="Breadcrumb">
        <a href="/cases">Ledger</a>
        <span aria-hidden="true">/</span>
        <span className="breadcrumb-id">Participation &amp; metrics</span>
      </nav>

      <div className="page-head">
        <div>
          <div className="eyebrow-row">
            <SyncStatus
              state={live ? "live" : "static-ledger"}
              label={
                live
                  ? "Live 30-day activity synced"
                  : "Bundled ledger metrics · 30-day live counters offline"
              }
            />
          </div>
          <h1>Participation &amp; open ledger metrics</h1>
          <p className="page-lead" style={{ marginBottom: 0 }}>
            Public coverage of PubBug's verification ledger alongside privacy-preserving 30-day community review counters.
          </p>
        </div>
        <div className="actions">
          <a className="run" href="/api/cases">
            Cases JSON
          </a>
          <a className="cta" href="/cases">
            Browse cases
          </a>
        </div>
      </div>

      <div className="metrics-grid" aria-label="Verification ledger overview">
        <div className="metric-card">
          <span className="metric-card-label">Indexed cases</span>
          <strong className="metric-card-value">{cases.length}</strong>
          <span className="metric-card-sub">Canonical DOI ledger</span>
        </div>
        <div className="metric-card">
          <span className="metric-card-label">Unique papers</span>
          <strong className="metric-card-value">{uniquePapers}</strong>
          <span className="metric-card-sub">Across {uniqueJournals} journals</span>
        </div>
        <div className="metric-card">
          <span className="metric-card-label">Cases with browser checks</span>
          <strong className="metric-card-value">{executableProofs}</strong>
          <span className="metric-card-sub">Calculations, workbook rows or PDF coordinates</span>
        </div>
        <div className="metric-card">
          <span className="metric-card-label">Moderators who voted · 30 days</span>
          <strong className="metric-card-value">{live ? live.reviewers : "-"}</strong>
          <span className="metric-card-sub">
            {live ? `${live.pending} pending in queue` : "Live store offline"}
          </span>
        </div>
      </div>

      <div className="comparison-grid">
        <section className="card" style={{ marginBottom: 0 }}>
          <h2 style={{ marginTop: 0 }}>By epistemic class</h2>
          <table className="kv-table">
            <tbody>
              {(Object.keys(EPISTEMIC_LABELS) as EpistemicClass[]).map((k) => (
                <tr key={k}>
                  <th>{EPISTEMIC_LABELS[k]}</th>
                  <td>
                    <strong>{byClass.get(k) ?? 0}</strong>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="card" style={{ marginBottom: 0 }}>
          <h2 style={{ marginTop: 0 }}>By lifecycle status</h2>
          <table className="kv-table">
            <tbody>
              {(Object.keys(STATUS_LABELS) as CaseStatus[])
                .filter((k) => (byStatus.get(k) ?? 0) > 0)
                .map((k) => (
                  <tr key={k}>
                    <th>{STATUS_LABELS[k]}</th>
                    <td>
                      <strong>{byStatus.get(k) ?? 0}</strong>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </section>
      </div>

      {live && <section id="journey" className="card">
        <h2>New reviewers this week</h2>
        {coverage ? <p><strong>{coverage.first}</strong> cases received a verification or challenge as a named reader’s first public contribution to that case revision in the last seven days. <strong>{coverage.reviewed}</strong> of those cases have a human-reviewed contribution from that group. We exclude anonymous entries, declared author replies and the original reporting account. Account names alone can’t establish independence.</p> : <p>Review coverage is temporarily unavailable.</p>}
        <h2>The patient question · 30 days</h2>
        <p>{total("try_view")} views · {total("try_answer")} answers · {total("try_source")} source opens · {total("try_draft")} review drafts · {total("try_publish")} published reviews</p>
        <p>Each step counts once per tab, referral source and UTC day. A reader can skip steps. We don’t collect the answer. Opening the study doesn’t establish that someone checked it.</p>
        <h2>Reader activity over 30 days</h2>
        <p>Each step requires the previous one in the same tab, referral category and UTC day. Reading and reviewing are separate paths. Reaching the end means it appeared on screen. Leaving after reading can be a successful visit. Each row stands alone. Readers can type directly in a visible form without clicking a review link. A tab can span several papers. These estimates include visits still in progress and can miss events.</p>
        <div className="worksheet" style={{overflowX:"auto"}}><table>
          <thead><tr><th>Step</th><th>Started</th><th>Continued</th><th>Didn’t take this step</th></tr></thead>
          <tbody>{paths.map(([from,to,label]) => {
            const start = total(from), finish = total(to);
            return <tr key={from}><th>{label}</th><td>{start}</td><td>{finish}</td><td>{start && start >= finish ? (start-finish) + " (" + Math.round(100*(start-finish)/start) + "%)" : "—"}</td></tr>;
          })}</tbody>
        </table></div>
        <h3>What readers told us</h3>
        <p>Clear · {total("clear")} · Source inaccessible · {total("source_hard")} · Unclear check · {total("unclear")} · Too technical · {total("too_much")}</p>
        <p>Feedback is optional. Each reason counts at most once per tab, source and day.</p>
      </section>}
      {live ? (
        <section className="card">
          <h2 style={{ marginTop: 0 }}>Last 30 UTC days · Community activity</h2>
          <p>
            <strong>{live.registrations}</strong> registrations ·{" "}
            <strong>{live.submissions}</strong> submissions ·{" "}
            <strong>{live.published}</strong> published contributions by{" "}
            <strong>{live.people}</strong> people ({live.repeat} with multiple publications).
          </p>
          <p><strong>{live.weeklyReviewers ?? "—"}</strong> named accounts published a verification or challenge in the last seven days. These are submissions, not independent confirmations. {live.enrolled ?? "—"} accounts have accepted the reviewer terms.</p>
          <p>Browser events count each step once per source, tab session and UTC day. They can come from different workflows. Direct includes unknown referrers.</p>
          <div className="worksheet" style={{ overflowX: "auto" }} role="region" aria-label="Participation by source">
            <table>
              <caption>Activity by referral source</caption>
              <thead>
                <tr>
                  <th>Activity</th>
                  {channels.map((c) => (
                    <th key={c}>{c}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {events.map((event, i) => (
                  <tr key={event}>
                    <th>{labels[i]}</th>
                    {channels.map((c) => (
                      <td key={c}>
                        {live.totals.find((r) => r.source === c && r.stage === event)?.n || 0}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        <section className="card">
          <h2 style={{ marginTop: 0 }}>30-day live community counters</h2>
          <p style={{ marginBottom: 0 }}>
            Live registration and moderation telemetry is currently offline. Bundled ledger totals above remain up to date.
          </p>
        </section>
      )}

      <p style={{ fontSize: 13.5 }}>
        Activity counters record only the UTC day, referral category, and workflow step. They never record a manuscript, DOI, draft, account identifier, or URL. Browser reporting respects Do Not Track.
      </p>
    </div>
  );
}
