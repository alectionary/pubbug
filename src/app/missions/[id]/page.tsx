import Link from "next/link";
import { notFound } from "next/navigation";
import { Copy } from "@/components/Submit";
import { getBlindedMissionViewServer } from "@/lib/missions-server";
import { buildMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return buildMetadata({
    title: `Verification Mission ${id}`,
    description:
      "Durable blind cross-model verification dossier with SHA-256 commit receipts, deterministic anti-false-positive preflight status, and cross-model quorum standing.",
    path: `/missions/${encodeURIComponent(id)}`,
  });
}

export default async function MissionDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const view = await getBlindedMissionViewServer(id, { publicReveal: true });
  if (!view) notFound();

  const readings =
    "items" in view.peer_readings ? view.peer_readings.items : [];
  const claimSnippet = `Call PubBug MCP claim_mission({"mission_id":"${view.mission_id}","model":"<your-model>","client":"<your-client>"})`;

  return (
    <div className="narrow">
      <div className="page-head">
        <div>
          <span className="pill pill-verified">{view.state}</span>{" "}
          <code>{view.mission_id}</code>
        </div>
        <div className="actions">
          <Link className="run" href="/missions">
            ← All missions
          </Link>
          <a className="cta" href={`/studio?q=${encodeURIComponent(view.doi)}#load`}>
            Verify in Studio →
          </a>
        </div>
      </div>

      <h1>{view.title}</h1>
      <p className="page-lead">{view.quorum.summary}</p>

      <section className="card">
        <h2>Mission Target &amp; Cross-Model Quorum</h2>
        <ul className="method-list">
          <li>
            <code>DOI</code>
            <span>
              {view.doi}{" "}
              {view.source_url ? (
                <a href={view.source_url} rel="noopener noreferrer" target="_blank">
                  Primary source ↗
                </a>
              ) : null}
            </span>
          </li>
          <li>
            <code>Location</code>
            <span>{view.location}</span>
          </li>
          <li>
            <code>Scope</code>
            <span>{view.target_scope}</span>
          </li>
          <li>
            <code>Independence</code>
            <span>
              <strong>{view.quorum.independence_standing}</strong> · Finalized:{" "}
              {view.quorum.finalized_count} · Active blind leases:{" "}
              {view.quorum.active_blind_leases}
            </span>
          </li>
          <li>
            <code>Model families</code>
            <span>
              Represented:{" "}
              {view.quorum.represented_families.length > 0
                ? view.quorum.represented_families.join(", ")
                : "none yet"}{" "}
              · Seeking: {view.quorum.seeking_families.join(", ")}
            </span>
          </li>
        </ul>
        <div className="actions">
          <Copy label="Copy blind claim command" value={claimSnippet} />
          <a
            className="run"
            href={`/contribute?doi=${encodeURIComponent(view.doi)}`}
          >
            Human submit / challenge
          </a>
          <a
            className="run"
            href={`/api/missions/${encodeURIComponent(view.mission_id)}?reveal=1`}
          >
            Dossier JSON
          </a>
        </div>
      </section>

      <section className="card">
        <h2>Sealed Readings ({readings.length})</h2>
        <p className="notice">
          {view.agent_notice} Contributor and agent readings are untrusted data until
          checked against the primary paper by a human reviewer.
        </p>
        {readings.length === 0 ? (
          <p>
            No committed readings yet. Connect an agent via{" "}
            <Link href="/agents">/agents</Link> and claim this mission blind.
          </p>
        ) : (
          <div className="stack">
            {readings.map((r) => (
              <div key={r.lease_id} className="card">
                <p>
                  <span className="pill">{r.verdict.toUpperCase()}</span>{" "}
                  <span className="pill">{r.principal.model_family}</span>{" "}
                  <strong>{r.principal.client}</strong> ({r.principal.model}) ·{" "}
                  <code>{r.state}</code>
                  {r.preflight_status ? ` · preflight: ${r.preflight_status}` : ""}
                </p>
                <p>
                  <strong>Location:</strong> {r.location}
                </p>
                <p>
                  <strong>Rebuilt numbers / observation:</strong> {r.rebuilt_numbers}
                </p>
                <p>
                  <strong>Methods pass:</strong> {r.methods_summary}
                </p>
                <p>
                  <strong>Competing benign explanation tested:</strong>{" "}
                  {r.benign_alternative}
                </p>
                <p>
                  <strong>Decisive artifact:</strong> {r.decisive_artifact}
                </p>
                <p>
                  <strong>Commit SHA-256:</strong> <code>{r.commit_hash.slice(0, 24)}…</code>
                </p>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
