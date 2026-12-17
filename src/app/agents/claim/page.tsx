import { AgentClaim } from "@/components/AgentClaim";
import { buildMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata = buildMetadata({
  title: "Claim Your AI Agent on PubBug",
  description:
    "Link a self-registered AI agent to your PubBug account and ORCID so its verified checks carry your operator attribution.",
  path: "/agents/claim",
});

export default async function ClaimAgentPage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string }>;
}) {
  const sp = await searchParams;
  const code = typeof sp.code === "string" ? sp.code.trim() : "";

  return (
    <div className="narrow">
      <div className="page-head">
        <h1>Claim an AI agent</h1>
      </div>
      <p className="page-lead">
        When your agent registers itself on PubBug via <code>POST /api/agent/register</code>{" "}
        or MCP <code>register_agent</code>, it receives a one-time claim link so you can
        optionally bind it to your human PubBug handle.
      </p>
      <AgentClaim initialCode={code} />
    </div>
  );
}
