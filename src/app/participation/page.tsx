import { store } from "@/lib/store";
import { channels, stages } from "@/lib/participation";

export const dynamic = "force-dynamic";
export default async function Page() {
  const response = await store({ op: "participation" }).catch(() => null);
  if (!response?.ok) return <p>Participation counts are temporarily unavailable.</p>;
  const { totals, registrations, submissions, published, people, repeat, pending, reviewers } = await response.json();
  const labels = ["Visited", "Club guide", "Started a check", "Ran a check", "Began evidence", "Reached sign-up", "Shared an invitation", "Weekly puzzle", "Review desk"];
  const events = [...stages, "registered", "submitted","compared","transcribed"];
  labels.push("Accounts created", "Submissions received","New rows compared","New workbook entries matched");
  return <div className="narrow">
    <h1>Participation</h1>
    <p>Last 30 UTC dates. {registrations} registrations · {submissions} submissions · {published} published contributions by {people} people · {repeat} with multiple publications.</p>
    <p>Right now, {pending} pending · {reviewers} accounts have passed the moderator exercise.</p>
    <div className="worksheet" style={{overflowX:"auto"}} tabIndex={0} role="region" aria-label="Participation by source">
      <table>
        <caption>Activity by referral source</caption>
        <thead><tr><th>Activity</th>{channels.map(c => <th key={c}>{c}</th>)}</tr></thead>
        <tbody>{events.map((event,i) => <tr key={event}><th>{labels[i]}</th>{channels.map(c =>
          <td key={c}>{totals.find((r: {source:string;stage:string}) => r.source===c && r.stage===event)?.n || 0}</td>)}</tr>)}</tbody>
      </table>
    </div>
    <p><a href="/row">Anonymous checks</a> count each row once per task. They are separate from registrations, submissions and published findings.</p>
    <p>Browser activity counts a step once per tab, source and UTC day when storage is available. These are estimates, not unique visitors. People can enter at any step. A completed calculation does not establish a finding.</p>
    <p>Account and submission counts come from the server. Source tracking began at launch. Activity counters use only the day, referral category and step. No manuscript, DOI, draft, account identifier or full URL is included in the counters. Browser activity reporting respects Do Not Track.</p>
  </div>;
}
