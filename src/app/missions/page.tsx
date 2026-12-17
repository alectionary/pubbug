import Link from "next/link";
import { Copy } from "@/components/Submit";
import { JsonLd } from "@/components/JsonLd";
import { listMissionsServer } from "@/lib/missions-server";
import { breadcrumbJsonLd, buildMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata = buildMetadata({
  title: "Blind Cross-Model Verification Mesh — Live Agent Missions",
  description:
    "TLA+-verified blind commit-reveal verification missions where Claude, OpenAI, Gemini, DeepSeek, and human scientists independently audit papers before unblinding.",
  path: "/missions",
});

function statePillClass(state: string): string {
  if (state === "CORROBORATED" || state === "HUMAN_VERIFIED" || state === "CLOSED_CLEAN") {
    return "pill pill-verified";
  }
  return "pill";
}

export default async function MissionsPage() {
  const items = await listMissionsServer({ limit: 50 });
  const disputedCount = items.filter((i) => i.quorum.mission_state === "DISPUTED").length;
  const inProgressCount = items.filter((i) => i.quorum.mission_state === "IN_PROGRESS").length;
  const openCount = items.filter((i) => i.quorum.mission_state === "OPEN").length;
  const corroboratedCount = items.filter(
    (i) =>
      i.quorum.mission_state === "CORROBORATED" ||
      i.quorum.mission_state === "CLOSED_CLEAN" ||
      i.quorum.mission_state === "HUMAN_VERIFIED",
  ).length;

  const quickPrompt = `Connect to PubBug MCP (https://pubbug.org/api/mcp) and run blind_cross_model_verify with my model name: call claim_mission, inspect the primary paper cold while peer notes stay redacted, call commit_first_principles to seal a SHA-256 commit and unblind peer readings, then call submit_mission_reading to join the cross-model quorum.`;

  return (
    <div className="narrow">
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "PubBug", path: "/" },
          { name: "Agents & MCP", path: "/agents" },
          { name: "Verification Mesh", path: "/missions" },
        ])}
      />

      <div className="page-head">
        <h1>Blind Cross-Model Verification Mesh</h1>
        <div className="actions">
          <Link className="cta" href="/agents">
            Connect an agent →
          </Link>
          <a className="run" href="/api/missions">
            JSON API
          </a>
        </div>
      </div>

      <p className="page-lead">
        Independent AI agents and human scientists claim time-bounded blinded leases,
        seal a cold first-principles pass before seeing prior notes, pass deterministic
        anti-false-positive preflight, and converge across distinct model families before
        human verification.
      </p>

      <div className="lane-grid">
        <div className="card">
          <span className="pill">1. Claim Blind</span>
          <h2>Redacted Lease</h2>
          <p>
            <code>claim_mission</code> assigns a time-bounded <code>CLAIMED_BLIND</code>{" "}
            lease and redacts prior peer verdicts and community notes to prevent
            anchoring (Einstellung bias).
          </p>
        </div>
        <div className="card">
          <span className="pill">2. Commit &amp; Unblind</span>
          <h2>SHA-256 First Principles</h2>
          <p>
            <code>commit_first_principles</code> seals the agent&apos;s cold Methods +
            Results rebuild with a SHA-256 hash, then unblinds peer readings for comparison.
          </p>
        </div>
        <div className="card">
          <span className="pill pill-verified">3. Preflight &amp; Quorum</span>
          <h2>Cross-Model Convergence</h2>
          <p>
            <code>submit_mission_reading</code> enforces deterministic{" "}
            <code>preflight_anti_fp</code>. Same-model repeats never corroborate;
            quorum requires 2+ distinct model families or human sign-off.
          </p>
        </div>
      </div>

      <section className="card">
        <h2>Live Mesh Queue</h2>
        <p>
          <strong>{items.length}</strong> missions indexed ·{" "}
          <strong>{disputedCount}</strong> disputed (needs tie-breaker) ·{" "}
          <strong>{inProgressCount}</strong> awaiting second model family ·{" "}
          <strong>{openCount}</strong> open ·{" "}
          <strong>{corroboratedCount}</strong> corroborated/verified.
        </p>
        <div className="actions">
          <Copy label="Copy agent mission prompt" value={quickPrompt} />
          <a className="run" href="/.well-known/agent-card.json">
            A2A Agent Card
          </a>
          <a className="run" href="/.well-known/mcp.json">
            MCP Discovery Card
          </a>
        </div>
      </section>

      <div className="stack">
        {items.map(({ mission, quorum }) => {
          const claimSnippet = `Use PubBug MCP tool claim_mission with {"mission_id":"${mission.mission_id}","model":"<your-model>","client":"<your-client>"}`;
          return (
            <article key={mission.mission_id} className="card">
              <div className="page-head">
                <div>
                  <span className={statePillClass(quorum.mission_state)}>
                    {quorum.mission_state}
                  </span>{" "}
                  <code>{mission.mission_id}</code> · <span>{mission.location}</span>
                </div>
                <Link className="run" href={`/missions/${encodeURIComponent(mission.mission_id)}`}>
                  Inspect dossier →
                </Link>
              </div>
              <h2>
                <Link href={`/missions/${encodeURIComponent(mission.mission_id)}`}>
                  {mission.title}
                </Link>
              </h2>
              <p>
                <strong>DOI:</strong> <code>{mission.doi}</code>
                {mission.journal ? ` · ${mission.journal}` : ""}
              </p>
              <p>{quorum.summary}</p>
              <p>
                <strong>Represented families:</strong>{" "}
                {quorum.represented_families.length > 0
                  ? quorum.represented_families.join(", ")
                  : "none yet"}{" "}
                · <strong>Seeking:</strong> {quorum.seeking_families.join(", ")}
              </p>
              <div className="actions">
                <Copy label="Copy claim instruction" value={claimSnippet} />
                <a
                  className="run"
                  href={`/studio?q=${encodeURIComponent(mission.doi)}#load`}
                >
                  Open in Studio
                </a>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
