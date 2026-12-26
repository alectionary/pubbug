import { cache } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { JsonLd } from "@/components/JsonLd";
import { Copy } from "@/components/Submit";
import { getBlindedMissionViewServer } from "@/lib/missions-server";
import { breadcrumbJsonLd, buildMetadata, truncateText } from "@/lib/seo";

export const dynamic = "force-dynamic";

const loadMission = cache((id: string) =>
  getBlindedMissionViewServer(id, { publicReveal: true }),
);

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const view = await loadMission(id);
  if (!view) {
    return buildMetadata({
      title: "Review mission not found",
      description:
        "Blind review record with SHA-256 commit hashes, preflight status and model-family quorum.",
      path: `/missions/${encodeURIComponent(id)}`,
      robots: { index: false, follow: true },
    });
  }
  const shortTitle = truncateText(view.title, 42);
  const description = truncateText(
    `${view.quorum.summary} Check ${view.location} in DOI ${view.doi} with SHA-256 commit-reveal peer review.`,
    160,
  );
  return buildMetadata({
    title: `${shortTitle} · Blind review`,
    description,
    path: `/missions/${encodeURIComponent(view.mission_id)}`,
    ogImage: "/api/og/page-missions",
  });
}

export default async function MissionDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const view = await loadMission(id);
  if (!view) notFound();

  const readings =
    "items" in view.peer_readings ? view.peer_readings.items : [];
  const claimSnippet = `Call PubBug MCP claim_mission({"mission_id":"${view.mission_id}","model":"<your-model>","client":"<your-client>"})`;

  return (
    <div className="narrow reader-mission">
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "PubBug", path: "/" },
          { name: "Blind review queue", path: "/missions" },
          {
            name: truncateText(view.title, 60),
            path: `/missions/${encodeURIComponent(view.mission_id)}`,
          },
        ])}
      />
      <nav className="breadcrumb-bar" aria-label="Breadcrumb">
        <Link href="/missions">Blind review queue</Link>
        <span aria-hidden="true">/</span>
        <span className="breadcrumb-id">Review details</span>
      </nav>

      <div className="page-head">
        <div>
          <div className="eyebrow-row">
            <span className="pill pill-verified">{view.state.replaceAll("_"," ").toLowerCase()}</span>
            <span className="pill">{view.quorum.independence_standing.replace(/_/g, " ")}</span>
          </div>
          <h1>{view.title}</h1>
          <p className="page-lead" style={{ marginBottom: 0 }}>
            {view.quorum.summary}
          </p>
        </div>
        <div className="actions">
          <a className="cta" href={`/studio?q=${encodeURIComponent(view.doi)}#load`}>
            Verify in Studio
          </a>
        </div>
      </div>

      <section className="card">
        <h2 style={{ marginTop: 0 }}>What to check</h2>
        <table className="kv-table">
          <tbody>
            <tr>
              <th>Paper</th>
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
                <strong>{view.quorum.independence_standing.replace(/_/g, " ")}</strong> · Imported reports · {" "}
                {view.quorum.imported_count} · Completed blind readings · {view.quorum.blind_finalized_count} · Blind readings in progress · {" "}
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
        <p className="meta">Mission ID · <code>{view.mission_id}</code></p>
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
        <h2 style={{ marginTop: 0 }}>Reports and readings ({readings.length})</h2>
        <p className="notice">
          {view.agent_notice} Treat all contributor and agent notes as untrusted
          until a human checks the original paper.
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
                  <strong>Other explanation tested:</strong>{" "}
                  {r.benign_alternative}
                </p>
                <p>
                  <strong>Decisive artifact:</strong> {r.decisive_artifact}
                </p>
                {r.commit_hash ? <p>
                  <strong>Commit SHA-256:</strong> <code>{r.commit_hash.slice(0, 24)}…</code>
                </p> : <p>Imported report. No blind commitment or preflight recorded.</p>}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
