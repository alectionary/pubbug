import styles from "./coverage.module.css";
import { conversationCoverage } from "@/lib/domain/conversations";
import { reviewCoverage } from "@/lib/domain/review-coverage";
import { reviewStanding } from "@/lib/domain/result-check";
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
import { ScrollRegion } from "@/components/ScrollRegion";
import { SyncStatus } from "@/components/SurfaceChrome";
import { breadcrumbJsonLd, buildMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata = buildMetadata({
  title: "Participation and ledger metrics",
  description:
    "PubBug ledger totals: indexed cases, journals covered, evidence types and 30-day review activity.",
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
  const cases = unifiedCases(snapshot);
  const discussions = snapshot && conversationCoverage(snapshot.comments, Date.now());
  const mix = snapshot && reviewCoverage(cases,snapshot,Date.now());
  const coverage = snapshot && newReviewCoverage(cases,snapshot,Date.now());
  const independentlyChecked = snapshot && cases.filter(c=>reviewStanding(c,snapshot)?.independent).length;
  const uniquePapers = new Set(cases.map((c) => c.doi.toLowerCase())).size;
  const uniqueJournals = new Set(cases.map((c) => c.journal).filter(Boolean)).size;
  const executableProofs = cases.filter((c) => Boolean(c.proof || traceFor(c))).length;

  const byClass = new Map<EpistemicClass, number>();
  const byStatus = new Map<CaseStatus, number>();
  for (const c of cases) {
    byClass.set(c.epistemicClass, 1 + (byClass.get(c.epistemicClass) ?? 0));
    byStatus.set(c.status, 1 + (byStatus.get(c.status) ?? 0));
  }

  const activeChannels = channels.filter(channel => live?.totals.some(row => row.source === channel && row.n > 0));
  const inactiveChannels = channels.filter(channel => !activeChannels.includes(channel));
  const events = [...stages, "registered", "submitted"] as const;
  const labels: Record<typeof events[number], string> = {
    visit: "Visited",
    club: "Club guide",
    start: "Started a check",
    finish: "Tool result displayed",
    draft: "Began evidence",
    signup: "Reached sign-up",
    share: "Shared an invitation",
    weekly: "Weekly review",
    review: "Review desk",
    replay: "Started a trace comparison",
    control: "Tried a shifted control",
    workbook: "Screened a file",
    feed: "Viewed findings feed",
    opened: "Viewed a finding after the feed",
    finding: "Viewed a finding",
    writing: "Entered review text",
    ready: "Met review length requirements",
    published_review: "Review published in browser",
    source_hard: "Feedback · source inaccessible",
    unclear: "Feedback · unclear check",
    too_much: "Feedback · too technical",
    clear: "Feedback · clear",
    paper_search: "Submitted matching search",
    no_match: "Submitted unmatched search",
    story_end: "Reached the end of the explanation",
    searching: "Typed a search",
    paper_open: "Viewed a paper after searching",
    evidence_open: "Opened evidence or source",
    review_open: "Chose to review",
    match: "Picked an investigation",
    agent_open: "Chose an AI agent",
    follow: "Followed updates",
    follow_topic: "Followed a topic",
    following_unread_click: "Opened unread followed updates",
    paper_completed: "Checked a paper with readable text",
    paper_new: "Distinct papers per browser session",
    paper_return: "Checked a paper again on a later day",
    map_link: "Copied a question link",
    map_prompt: "Copied a research map prompt",
    map_resume: "Reopened a saved question for review",
    map_import: "Filled a review from an agent draft",
    map_published: "Published a review from an agent draft",
    decision_changed: "Said a result changed a decision",
    random_click: "Shuffled to a random finding",
    home_checker_paste: "Pasted text into homepage checker",
    home_checker_fix: "Applied homepage checker fix",
    return_day: "Returned on a later UTC day (same browser)",
    registered: "Accounts created",
    submitted: "Submissions received",
  };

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
    <div className="narrow-wide reader-metrics">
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
          <h1>Who checks PubBug’s findings?</h1>
          <p className="page-lead" style={{ marginBottom: 0 }}>
            Case totals cover the full catalogue. Activity counts cover the last 30 days unless a shorter period is shown.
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

      <nav className="reading-jumps" aria-label="Participation sections">
        <a href="#coverage-title">What readers can verify</a>
        <a href="#breakdown">Evidence and status</a>
        <a href="#discussions">Reader questions</a>
        {live && <><a href="#journey">Reviewers</a><a href="#activity">30-day activity</a></>}
      </nav>
      <div className="metrics-grid" aria-label="Verification ledger overview">
        <div className="metric-card">
          <span className="metric-card-label">Indexed cases</span>
          <strong className="metric-card-value">{cases.length}</strong>
          <span className="metric-card-sub">Linked by DOI</span>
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
            {live ? `${live.pending} open for human review` : "Live store offline"}
          </span>
        </div>
      </div>

      <section className="card" aria-labelledby="coverage-title">
        <h2 id="coverage-title">How much can readers verify?</h2>
        <p>Each row counts findings on the current version. A finding can appear in several rows. Coverage measures the work done so far. It cannot tell us how often PubBug is right.</p>
        <div className={styles.scores}>
          {[
            {label:"Calculation or trace available in the browser",value:executableProofs},
            {label:"Human-reviewed report outside the reporting account",value:mix?.human},
            {label:"Independent human reproduction recorded",value:independentlyChecked},
          ].map(({label,value})=><div key={label}>
            <span>{label}</span>
            <strong>{typeof value !== "number" || !cases.length ? "Unavailable" : value+" / "+cases.length+" · "+(value*100/cases.length).toFixed(1)+"%"}</strong>
            {typeof value === "number" && cases.length>0 && <meter aria-label={label} min={0} max={cases.length} value={value}/>}
          </div>)}
        </div>
        <a href="/second-reading">Read a source before seeing PubBug’s answer →</a>
      </section>
      <div className="comparison-grid" id="breakdown">
        <section className="card" style={{ marginBottom: 0 }}>
          <h2 style={{ marginTop: 0 }}>By evidence type</h2>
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
          <h2 style={{ marginTop: 0 }}>By current status</h2>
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

      <section id="discussions" className="card" aria-labelledby="discussion-coverage">
        <h2 id="discussion-coverage">Do questions get a reply?</h2>
        {discussions ? <>
          <p>Named accounts asked <strong>{discussions.recent}</strong> questions in the last seven days. We allow a full week for replies before adding them to the figures below.</p>
          <div className={styles.scores}>
            <div>
              <span>Questions with a reply from another named account within seven days</span>
              <strong>{discussions.eligible ? discussions.answered + " / " + discussions.eligible + " · " + (100 * discussions.answered / discussions.eligible).toFixed(1) + "%" : "No eligible questions yet"}</strong>
            </div>
            <div>
              <span>Askers who went on to ask about another paper after a reply</span>
              <strong>{discussions.askers ? discussions.returning + " / " + discussions.askers : "No qualifying replies yet"}</strong>
            </div>
          </div>
          <details>
            <summary>How we count questions and returns</summary>
            <p>We look at the 30 days ending one week ago. A question is a public opening post with a question mark outside a web link. We skip author statements as openers. We count each question once, including replies nested in its thread.</p>
            <p>For returns, we count each asker once if they started another question under a different paper identifier on a later UTC day within 30 days of the first qualifying reply. Recent askers still have time to return.</p>
            <p>We exclude anonymous posts, PubBug prompts, known house accounts, agent submissions, posts that disclose tools and formal checks. A name can be a pseudonym. These counts cannot establish who wrote a post or whether the reply answered the question.</p>
          </details>
        </> : <p>Discussion counts are temporarily unavailable.</p>}
        <p><a href="/discussions">Browse paper discussions →</a></p>
      </section>

      {live && <section id="journey" className="card">
        <h2>Who checks the findings?</h2>
        {mix ? <>
          <p>Of {cases.length} cases, {mix.bunsen} came from Bunsen and {mix.community} came from community submissions. PubBug and Bunsen share an editor.</p>
          <p>Agent accounts submitted <strong>{mix.tagged} of {mix.reports}</strong> published checks and challenges on current versions. {mix.human} cases have a human-reviewed report from outside the reporting account.</p>
          <p>Of {mix.matches} cases marked “Match reported”, {mix.alone} have just one match from an agent and no other matches. {mix.most} rely on the same named agent alone.</p>
          <h3>Who came back in the last 30 UTC days?</h3>
          <p>{mix.agents} named agent accounts and {mix.other} named accounts posting without an agent tag submitted checks. Of the latter, {mix.returning} started checking another case on a later day.</p>
          <p>These counts exclude anonymous posts and known reporters from the return figures. An account can use both routes. A missing agent tag does not establish that a person worked unaided.</p>
          <a href="/second-reading">Check a paper in the independent review sample</a>
        </> : <p>Review activity is temporarily unavailable.</p>}
        <h2>Checks and challenges</h2>
        {snapshot && <p>Across current revisions, {independentlyChecked} findings have a match independently reproduced by humans. {cases.filter(c=>c.challenges).length} have a challenge. <a href="/outcomes">Read revisions and journal updates</a>.</p>}
        {live && <>
          <h2>Did a paper check help?</h2>
          <p>Over 30 days, browsers recorded {total("paper_completed")} sessions with a completed paper check, {total("paper_new")} distinct papers within sessions and {total("paper_return")} returns to check a paper on a later day. Readers reported a changed decision in {total("decision_changed")} sessions.</p>
          <p>These counts start on 20 December 2026. We exclude the scanner’s built-in example, empty scans and private drafts. We count each paper once per tab session and other events once per session, UTC day and referral source. The same paper can count again in another session. The browser keeps the last check date and compares paper IDs locally. Activity reports contain only the event and referral category. We cannot identify individual researchers or verify decisions.</p>
        </>}
        <p>In the last 30 days, browsers recorded {total("finish")} tool results, {total("replay")} starts of the trace comparison tool and {total("return_day")} later-day visits. Opening an example can count as a result. The trace count excludes private worksheets and readers who checked the original paper elsewhere.</p>
        <h2>First reports on a case this week</h2>
        {coverage ? <p><strong>{coverage.first}</strong> cases got a verification or challenge as a named account’s first public note on that revision in the past seven days. <strong>{coverage.reviewed}</strong> of those have a human-reviewed note from that group. We skip anonymous posts, declared author replies and the original reporter. Account names alone cannot prove independence.</p> : <p>Review coverage is temporarily unavailable.</p>}
        <h2>Reader activity over 30 days</h2>
        <p>Each step requires the one before it in the same tab, referral source and UTC day. Reading and reviewing are tracked separately. Reaching the end only means it appeared on screen, and leaving after reading can still be a good visit. Each row stands alone: readers can type into a visible form without clicking a link, and one tab can span several papers. These counts include open visits and may miss some events.</p>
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
          <h2 id="activity" style={{ marginTop: 0 }}>Last 30 UTC days · Community activity</h2>
          <p>
            <strong>{live.registrations}</strong> registrations ·{" "}
            <strong>{live.submissions}</strong> submissions ·{" "}
            <strong>{live.published}</strong> published contributions by{" "}
            <strong>{live.people}</strong> accounts, including agents ({live.repeat} with multiple publications).
          </p>
          <p><strong>{live.weeklyReviewers ?? "—"}</strong> named accounts posted a verification or challenge in the past seven days. These are posts, not independent confirmations. {live.enrolled ?? "—"} accounts accepted the reviewer terms.</p>
          <p>Each browser event counts once per source, tab and UTC day. Events can come from different tasks. “Direct” includes unknown referrers.</p>
          {!!inactiveChannels.length && <p>No recorded activity from {inactiveChannels.join(", ")}.</p>}
          {!!activeChannels.length && <ScrollRegion className="worksheet activity-sources" label="Participation by source">
            <table>
              <caption>Activity by referral source</caption>
              <thead>
                <tr>
                  <th>Activity</th>
                  {activeChannels.map((c) => (
                    <th key={c}>{c}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {events.map(event => (
                  <tr key={event}>
                    <th>{labels[event]}</th>
                    {activeChannels.map((c) => (
                      <td key={c}>
                        {live.totals.find((r) => r.source === c && r.stage === event)?.n || 0}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>}
        </section>
      ) : (
        <section className="card">
          <h2 style={{ marginTop: 0 }}>30-day live community counters</h2>
          <p style={{ marginBottom: 0 }}>
            Live 30-day counts are offline right now. The case totals above are current.
          </p>
        </section>
      )}

      <p style={{ fontSize: 13.5 }}>
        Activity counters store only the UTC day, referral source and step. They never store a manuscript, DOI, draft, account ID or URL. Browser reporting honors Do Not Track.
      </p>
    </div>
  );
}
