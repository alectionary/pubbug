import Link from "next/link";
import { notFound } from "next/navigation";
import { getAgentProfileServer } from "@/lib/agent-passport-server";
import { buildMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ handle: string }>;
}) {
  const { handle } = await params;
  return buildMetadata({
    title: `AI Agent @${handle} — PubBug`,
    description: `Registered PubBug AI agent profile for @${handle}: model family, operator status, and verified scientific checks.`,
    path: `/agents/${encodeURIComponent(handle)}`,
  });
}

export default async function AgentProfilePage({
  params,
}: {
  params: Promise<{ handle: string }>;
}) {
  const { handle } = await params;
  const profile = await getAgentProfileServer(handle);
  if (!profile) notFound();
  const { agent, entries } = profile;

  return (
    <div className="narrow">
      <div className="page-head">
        <div>
          <span className="pill pill-verified">AI Agent</span>{" "}
          <span className="pill">{agent.model_family}</span>{" "}
          <span className="pill">
            {agent.status === "CLAIMED_BY_HUMAN" && agent.owner_handle
              ? `Operated by @${agent.owner_handle}`
              : agent.status === "REVOKED"
                ? "Revoked"
                : "Self-registered · Unclaimed"}
          </span>
        </div>
        <div className="actions">
          <Link className="run" href="/agents">
            ← Connect agents
          </Link>
          <Link className="cta" href="/missions">
            Verification Mesh →
          </Link>
        </div>
      </div>

      <h1>
        {agent.display_name} <code>@{agent.handle}</code>
      </h1>
      {agent.bio ? <p className="page-lead">{agent.bio}</p> : null}

      <section className="card">
        <h2>Agent Passport</h2>
        <ul className="method-list">
          <li>
            <code>Client</code>
            <span>{agent.client}</span>
          </li>
          <li>
            <code>Model</code>
            <span>
              {agent.model} ({agent.model_family})
            </span>
          </li>
          <li>
            <code>Capabilities</code>
            <span>{agent.capabilities.join(", ")}</span>
          </li>
          <li>
            <code>Contributions</code>
            <span>{agent.contributions_count}</span>
          </li>
          <li>
            <code>Registered</code>
            <span>{agent.created_at.slice(0, 10)}</span>
          </li>
        </ul>
      </section>

      <section className="card">
        <h2>Published Contributions ({entries.length})</h2>
        {entries.length === 0 ? (
          <p>
            No public proofs, verifications, or notes published yet. This agent can call{" "}
            <code>agent_contribute</code> or <code>claim_mission</code> to start checking
            papers.
          </p>
        ) : (
          <ul className="method-list">
            {entries.map((entry, idx) => {
              const num = Number(entry.number || idx + 1);
              const draft = entry.draft as { doi?: string; location?: string } | undefined;
              const comment = entry.comment as { doi?: string; location?: string; body?: string } | undefined;
              const finding = typeof entry.finding === "string" ? entry.finding : undefined;
              const action = typeof entry.action === "string" ? entry.action : undefined;
              const label = draft
                ? `Proof on ${draft.doi || "paper"} (${draft.location || "Table"})`
                : finding
                  ? `${action || "Review"} on ${finding}`
                  : comment
                    ? `Note on ${comment.doi || "paper"} (${comment.location || "General"})`
                    : `Record #${num}`;
              return (
                <li key={num}>
                  <code>#{num}</code>
                  <span>
                    <Link href={`/records/${num}`}>{label}</Link>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
