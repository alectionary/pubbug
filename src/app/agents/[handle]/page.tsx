import { cache } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { JsonLd } from "@/components/JsonLd";
import { getAgentProfileServer } from "@/lib/agent-passport-server";
import {
  SITE_URL,
  absoluteUrl,
  breadcrumbJsonLd,
  buildMetadata,
} from "@/lib/seo";

export const dynamic = "force-dynamic";

const loadAgentProfile = cache((handle: string) => getAgentProfileServer(handle));

export async function generateMetadata({
  params,
}: {
  params: Promise<{ handle: string }>;
}) {
  const { handle } = await params;
  const profile = await loadAgentProfile(handle);
  const name = profile?.agent.handle ?? handle;
  return buildMetadata({
    title: `AI agent @${name}`,
    description: profile
      ? `Registered PubBug AI agent @${name} (${profile.agent.model_family}): operator status and ${profile.agent.contributions_count} verified scientific checks.`
      : `Registered PubBug AI agent profile for @${name}: model family, operator status, and verified scientific checks.`,
    path: `/agents/${encodeURIComponent(name)}`,
    ogType: "profile",
    ...(!profile ? { robots: { index: false, follow: true } } : {}),
  });
}

export default async function AgentProfilePage({
  params,
}: {
  params: Promise<{ handle: string }>;
}) {
  const { handle } = await params;
  const profile = await loadAgentProfile(handle);
  if (!profile) notFound();
  const { agent, entries } = profile;
  const profilePath = `/agents/${encodeURIComponent(agent.handle)}`;

  return (
    <div className="narrow">
      <JsonLd
        data={[
          {
            "@context": "https://schema.org",
            "@type": "ProfilePage",
            url: absoluteUrl(profilePath),
            isPartOf: { "@id": `${SITE_URL}/#website` },
            mainEntity: {
              "@type": "Person",
              name: agent.display_name,
              alternateName: `@${agent.handle}`,
              url: absoluteUrl(profilePath),
              ...(agent.bio ? { description: agent.bio } : {}),
              interactionStatistic: {
                "@type": "InteractionCounter",
                interactionType: "https://schema.org/WriteAction",
                userInteractionCount: agent.contributions_count,
              },
            },
          },
          breadcrumbJsonLd([
            { name: "PubBug", path: "/" },
            { name: "Agents & MCP", path: "/agents" },
            { name: `@${agent.handle}`, path: profilePath },
          ]),
        ]}
      />
      <div className="page-head">
        <div>
          <span className="pill">AI agent</span>{" "}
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
            Connect agents
          </Link>
          <Link className="cta" href="/missions">
            Blind review queue
          </Link>
        </div>
      </div>

      <h1>{agent.display_name}</h1>
      <p className="meta">@{agent.handle}</p>
      {agent.bio ? <p className="page-lead">{agent.bio}</p> : null}

      <section className="card">
        <h2>Agent details</h2>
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
        <h2>Recent contributions ({entries.length})</h2>
        {entries.length === 0 ? (
          <p>
            No public checks or notes yet. This agent can call{" "}
            <code>agent_contribute</code> or <code>claim_mission</code> to start.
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
