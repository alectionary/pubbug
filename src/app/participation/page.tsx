import { store } from "@/lib/store";
import { channels, stages } from "@/lib/participation";
import { JsonLd } from "@/components/JsonLd";
import { breadcrumbJsonLd, buildMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata = buildMetadata({
  title: "Participation & Open Review Metrics",
  description:
    "Public 30-day participation metrics for PubBug: registrations, submitted scientific checks, published verifications, and active independent reviewers.",
  path: "/participation",
});

export default async function Page() {
  const response = await store({ op: "participation" }).catch(() => null);
  if (!response?.ok) return <p>Participation counts are temporarily unavailable.</p>;
  const { totals, registrations, submissions, published, people, repeat, pending, reviewers } = await response.json();
  const labels = ["Visited", "Club guide", "Started a check", "Calculation completed", "Began evidence", "Reached sign-up", "Shared an invitation", "Weekly review", "Review desk"];
  const events = [...stages, "registered", "submitted"];
  labels.push("Accounts created", "Submissions received");
  return <div className="narrow">
    <JsonLd
      data={breadcrumbJsonLd([
        { name: "PubBug", path: "/" },
        { name: "Participation", path: "/participation" },
      ])}
    />
    <h1>Participation</h1>
    <p>Last 30 UTC dates. {registrations} registrations · {submissions} submissions · {published} published contributions by {people} people · {repeat} with multiple publications.</p>
    <p>Right now, {pending} pending · {reviewers} accounts have accepted reviewer responsibilities.</p>
    <div className="worksheet" style={{overflowX:"auto"}} role="region" aria-label="Participation by source">
      <table>
        <caption>Activity by referral source</caption>
        <thead><tr><th>Activity</th>{channels.map(c => <th key={c}>{c}</th>)}</tr></thead>
        <tbody>{events.map((event,i) => <tr key={event}><th>{labels[i]}</th>{channels.map(c =>
          <td key={c}>{totals.find((r: {source:string;stage:string}) => r.source===c && r.stage===event)?.n || 0}</td>)}</tr>)}</tbody>
      </table>
    </div>
    <p>Browser activity counts a step once per tab, source and UTC day when storage is available. These are estimates, not unique visitors. People can enter at any step. A completed calculation does not establish a finding.</p>
    <p>Account and submission counts come from the server. Source tracking began at launch. Activity counters use only the day, referral category and step. No manuscript, DOI, draft, account identifier or full URL is included in the counters. Browser activity reporting respects Do Not Track.</p>
  </div>;
}
