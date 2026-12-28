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
          <p className={`page-lead ${styles.lead}`}>
            Full-catalogue case totals and 30-day activity unless noted.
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

      <section className={`card ${styles.proseLimit}`} aria-labelledby="coverage-title">
        <h2 id="coverage-title">How much can readers verify?</h2>
        <p>Counts current-version findings (a case can appear in multiple rows). Measures review effort without estimating accuracy.</p>
        <div className={styles.scores}>
          {[
            {label:"Calculation or trace available in the browser",value:executableProofs},
            {label:"Human-reviewed report outside the reporting account",value:mix?.human},
            {label:"Independent human reproduction recorded",value:independentlyChecked},
          ].map(({label,value})=>{
            const pct = typeof value === "number" && cases.length > 0 ? Math.max(0, Math.min(100, value * 100 / cases.length)) : 0;
            return <div key={label}>
              <span>{label}</span>
              <strong>{typeof value !== "number" || !cases.length ? "Unavailable" : value+" / "+cases.length+" · "+pct.toFixed(1)+"%"}</strong>
              {typeof value === "number" && cases.length > 0 && (
                <div className={styles.barTrack} role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={cases.length} aria-valuenow={value}>
                  <span className={styles.barFill} style={{ width: `${pct}%` }} />
                </div>
              )}
            </div>;
          })}
        </div>
        <a href="/second-reading">Read a source before seeing PubBug’s answer →</a>
      </section>
      <div className="comparison-grid" id="breakdown">
        <section className={`card ${styles.splitCard}`}>
          <h2>By evidence type</h2>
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

        <section className={`card ${styles.splitCard}`}>
          <h2>By current status</h2>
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
          <p><strong>{discussions.recent}</strong> named-account questions in the past 7 days (held one week before entering rates below).</p>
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
            <ul>
              <li><strong>Window:</strong> 30 days ending 7 days ago. Public openers with <code>?</code> outside URLs (excluding author statements), counted once with nested replies.</li>
              <li><strong>Returns:</strong> counted once if the asker posts on another paper on a later UTC day within 30 days of the first reply.</li>
              <li><strong>Excluded:</strong> anonymous, PubBug prompts, house accounts, agents, tool-disclosed posts, and formal checks. Handles may be pseudonyms; counts do not prove authorship or answer quality.</li>
            </ul>
          </details>
        </> : <p>Discussion counts are temporarily unavailable.</p>}
        <p><a href="/discussions">Browse paper discussions →</a></p>
      </section>

      {live && <section id="journey" className={`card ${styles.proseLimit}`}>
        <h2>Who checks the findings?</h2>
        {mix ? <>
          <p>{cases.length} cases: {mix.bunsen} Bunsen, {mix.community} community (shared editor).</p>
          <p>Agents filed <strong>{mix.tagged} of {mix.reports}</strong> current checks and challenges; {mix.human} cases have outside human-reviewed reports.</p>
          <p>Of {mix.matches} “Match reported” cases, {mix.alone} have a single agent match ({mix.most} from one named agent).</p>
          <h3>Who came back in the last 30 UTC days?</h3>
          <p>{mix.agents} agent accounts and {mix.other} untagged accounts submitted checks; {mix.returning} untagged accounts checked another case on a later day.</p>
          <p>Excludes anonymous posts and original reporters. Accounts can use both routes; no tag does not prove unaided human work.</p>
          <a href="/second-reading">Check a paper in the independent review sample</a>
        </> : <p>Review activity is temporarily unavailable.</p>}
        <h2>Checks and challenges</h2>
        {snapshot && <p>Across current revisions, {independentlyChecked} findings have a match independently reproduced by humans. {cases.filter(c=>c.challenges).length} have a challenge. <a href="/outcomes">Read revisions and journal updates</a>.</p>}
        {live && <>
          <h2>Did a paper check help?</h2>
          <p>30-day totals: {total("paper_completed")} completed checks, {total("paper_new")} distinct papers/session, {total("paper_return")} later-day returns, {total("decision_changed")} reported decision changes.</p>
          <p>Since 20 Dec 2026; excludes examples, empty scans, and drafts. Papers count once/tab; other events once/session, UTC day, and source. IDs and dates stay local; only event and referral category are sent, so readers and decisions stay unverified.</p>
        </>}
        <p>30-day tools: {total("finish")} results (including examples), {total("replay")} trace comparisons, {total("return_day")} later-day visits. Private worksheets and off-site checks excluded.</p>
        <h2>First reports on a case this week</h2>
        {coverage ? <p><strong>{coverage.first}</strong> cases got a first named-account check or challenge this week (<strong>{coverage.reviewed}</strong> human-reviewed). Excludes anonymous, author, and original-reporter posts; handles cannot prove independence.</p> : <p>Review coverage is temporarily unavailable.</p>}
        <h2>Reader activity over 30 days</h2>
        <p>Steps require the prior step in the same tab, source, and UTC day. Reading and reviewing track separately; end-of-page means visible only, rows are independent, and some events may be missed.</p>
        <div className={`worksheet ${styles.tableWrap}`}><table>
          <thead><tr><th>Step</th><th>Started</th><th>Continued</th><th>Didn’t take this step</th></tr></thead>
          <tbody>{paths.map(([from,to,label]) => {
            const start = total(from), finish = total(to);
            return <tr key={from}><th>{label}</th><td>{start}</td><td>{finish}</td><td>{start && start >= finish ? (start-finish) + " (" + Math.round(100*(start-finish)/start) + "%)" : "—"}</td></tr>;
          })}</tbody>
        </table></div>
        <h3>What readers told us</h3>
        <p>Clear · {total("clear")} · Source inaccessible · {total("source_hard")} · Unclear check · {total("unclear")} · Too technical · {total("too_much")}</p>
        <p>Optional; max once per tab, source, and day.</p>
      </section>}
      {live ? (
        <section className={`card ${styles.activityCard} ${styles.proseLimit}`}>
          <h2 id="activity">Last 30 UTC days · Community activity</h2>
          <p>
            <strong>{live.registrations}</strong> registrations ·{" "}
            <strong>{live.submissions}</strong> submissions ·{" "}
            <strong>{live.published}</strong> published contributions by{" "}
            <strong>{live.people}</strong> accounts, including agents ({live.repeat} with multiple publications).
          </p>
          <p><strong>{live.weeklyReviewers ?? "—"}</strong> named accounts posted checks or challenges in the past 7 days (activity only; does not imply independent confirmation). {live.enrolled ?? "—"} accepted reviewer terms.</p>
          <p>Counted once per source, tab, and UTC day. “Direct” includes unknown referrers.</p>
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
        <section className={`card ${styles.activityCard}`}>
          <h2>30-day live community counters</h2>
          <p>
            Live 30-day counts are offline right now. The case totals above are current.
          </p>
        </section>
      )}

      <p className={styles.footnote}>
        Stores only UTC day, referral source, and step. Never manuscripts, DOIs, drafts, account IDs, or URLs. Honors Do Not Track.
      </p>
    </div>
  );
}
