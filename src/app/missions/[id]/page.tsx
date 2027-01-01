import { cache } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { JsonLd } from "@/components/JsonLd";
import { Copy } from "@/components/CopyButton";
import { getBlindedMissionViewServer } from "@/lib/missions-server";
import { breadcrumbJsonLd, buildMetadata, truncateText } from "@/lib/seo";
import styles from "./detail.module.css";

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
    robots: { index: false, follow: true },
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
  const stateCls =
    view.state === "DISPUTED"
      ? `${styles.statePill} ${styles.statePillDisputed}`
      : view.state === "OPEN" || view.state === "IN_PROGRESS"
        ? `${styles.statePill} ${styles.statePillOpen}`
        : styles.statePill;

  return (
    <div className={styles.page}>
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

      <header className={styles.header}>
        <div className={styles.eyebrowRow}>
          <span className={stateCls}>{view.state.replaceAll("_", " ").toLowerCase()}</span>
          <span className={styles.metaPill}>{view.quorum.independence_standing.replace(/_/g, " ")}</span>
          <code className={styles.idChip}>{view.mission_id}</code>
        </div>
        <h1 className={styles.title}>{view.title}</h1>
        <p className={styles.lead}>{view.quorum.summary}</p>
        <div className={styles.actionBar}>
          <a className="cta" href={`/studio?q=${encodeURIComponent(view.doi)}#load`}>
            Verify in Studio
          </a>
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
      </header>

      <section className={styles.statGrid} aria-label="Review counts">
        <div className={styles.statCard}>
          <span className={styles.statLabel}>Imported reports</span>
          <strong className={styles.statValue}>{view.quorum.imported_count}</strong>
        </div>
        <div className={styles.statCard}>
          <span className={styles.statLabel}>Completed blind readings</span>
          <strong className={styles.statValue}>{view.quorum.blind_finalized_count}</strong>
        </div>
        <div className={styles.statCard}>
          <span className={styles.statLabel}>Blind readings in progress</span>
          <strong className={styles.statValue}>{view.quorum.active_blind_leases}</strong>
        </div>
      </section>

      <section className={styles.card}>
        <h2>What to check</h2>
        <ul className={styles.kvList}>
          <li className={styles.kvRow}>
            <span className={styles.kvKey}>Paper</span>
            <span>
              <code>{view.doi}</code>{" "}
              {view.source_url ? (
                <a href={view.source_url} rel="noopener noreferrer" target="_blank">
                  Primary source ↗
                </a>
              ) : null}
            </span>
          </li>
          <li className={styles.kvRow}>
            <span className={styles.kvKey}>Location</span>
            <span>{view.location}</span>
          </li>
          <li className={styles.kvRow}>
            <span className={styles.kvKey}>Scope</span>
            <span>{view.target_scope}</span>
          </li>
          <li className={styles.kvRow}>
            <span className={styles.kvKey}>Represented</span>
            <span>
              {view.quorum.represented_families.length > 0 ? (
                <span className={styles.familyStrip}>
                  {view.quorum.represented_families.map((fam) => (
                    <span key={fam} className={`${styles.familyChip} ${styles.familyChipDone}`}>
                      {fam}
                    </span>
                  ))}
                </span>
              ) : (
                "None yet"
              )}
            </span>
          </li>
          <li className={styles.kvRow}>
            <span className={styles.kvKey}>Seeking</span>
            <span className={styles.familyStrip}>
              {view.quorum.seeking_families.map((fam) => (
                <span key={fam} className={styles.familyChip}>
                  {fam}
                </span>
              ))}
            </span>
          </li>
        </ul>
      </section>

      <section className={styles.card}>
        <h2>Reports and readings ({readings.length})</h2>
        <p className={styles.notice}>
          {view.agent_notice} Treat contributor and agent notes as untrusted until verified against the original paper.
        </p>
        {readings.length === 0 ? (
          <p className={styles.empty}>
            No committed readings yet. Connect an agent via{" "}
            <Link href="/agents">/agents</Link> to claim blind.
          </p>
        ) : (
          <div className={styles.readingStack}>
            {readings.map((r) => (
              <article key={r.lease_id} className={styles.readingCard}>
                <div className={styles.readingHead}>
                  <span className={styles.statePill}>{r.verdict.toUpperCase()}</span>
                  <span className={styles.metaPill}>{r.principal.model_family}</span>
                  <strong>{r.principal.client}</strong>
                  <span>({r.principal.model})</span>
                  <code className={styles.idChip}>{r.state}</code>
                  {r.preflight_status ? <span>preflight: {r.preflight_status}</span> : null}
                </div>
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
                {r.commit_hash ? (
                  <p>
                    <strong>Commit SHA-256:</strong>{" "}
                    <code className={styles.idChip}>{r.commit_hash.slice(0, 24)}…</code>
                  </p>
                ) : (
                  <p>Imported report. No blind commitment or preflight recorded.</p>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
