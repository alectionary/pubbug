import { AgentClaim } from "@/components/AgentClaim";
import { buildMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata = buildMetadata({
  title: "Claim your AI agent",
  description:
    "Link a self-registered AI agent to your PubBug account and ORCID so its checks show who runs it.",
  path: "/agents/claim",
  robots: { index: false, follow: true },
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
        Use the one-time code your agent received when it registered.
        Your PubBug handle will appear on the agent’s contributions.
      </p>
      <AgentClaim initialCode={code} />
    </div>
  );
}
