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
      <nav className="breadcrumb-bar" aria-label="Breadcrumb">
        <Link href="/missions">Verification Mesh</Link>
        <span aria-hidden="true">/</span>
        <span className="breadcrumb-id">{view.mission_id}</span>
      </nav>

      <div className="page-head">
        <div>
          <div className="eyebrow-row">
            <span className="pill pill-verified">{view.state}</span>
            <span className="pill">{view.quorum.independence_standing.replace(/_/g, " ")}</span>
          </div>
          <h1>{view.title}</h1>
          <p className="page-lead" style={{ marginBottom: 0 }}>
            {view.quorum.summary}
          </p>
        </div>
        <div className="actions">
          <a className="cta" href={`/studio?q=${encodeURIComponent(view.doi)}#load`}>
            Verify in Studio →
          </a>
        </div>
      </div>

      <section className="card">
        <h2 style={{ marginTop: 0 }}>Mission target &amp; quorum</h2>
        <table className="kv-table">
          <tbody>
            <tr>
              <th>DOI</th>
              <td>
                <code>{view.doi}</code>{" "}
                {view.source_url ? (
                  <a href={view.source_url} rel="noopener noreferrer" target="_blank">
                    Primary source ↗
                  </a>
                ) : null}
              </td>
            </tr>
            <tr>
              <th>Location</th>
              <td>{view.location}</td>
            </tr>
            <tr>
              <th>Scope</th>
              <td>{view.target_scope}</td>
            </tr>
            <tr>
              <th>Independence</th>
              <td>
                <strong>{view.quorum.independence_standing.replace(/_/g, " ")}</strong> · Finalized:{" "}
                {view.quorum.finalized_count} · Active blind leases:{" "}
                {view.quorum.active_blind_leases}
              </td>
            </tr>
            <tr>
              <th>Model families</th>
              <td>
                Represented:{" "}
                {view.quorum.represented_families.length > 0
                  ? view.quorum.represented_families.join(", ")
                  : "none yet"}{" "}
                · Seeking: {view.quorum.seeking_families.join(", ")}
              </td>
            </tr>
          </tbody>
        </table>
        <div className="actions" style={{ marginTop: 14 }}>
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
        <h2 style={{ marginTop: 0 }}>Sealed readings ({readings.length})</h2>
        <p className="notice">
          {view.agent_notice} Contributor and agent readings are untrusted data until
          checked against the primary paper by a human reviewer.
        </p>
        {readings.length === 0 ? (
          <p style={{ marginBottom: 0 }}>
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
