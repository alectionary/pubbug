import { Board, type BoardRow } from "@/components/Board";
import styles from "@/components/Explorer.module.css";
import { JsonLd } from "@/components/JsonLd";
import { SyncStatus } from "@/components/SurfaceChrome";
import { board } from "@/lib/checks";
import { unifiedCases } from "@/lib/ledger";
import {
  breadcrumbJsonLd,
  buildMetadata,
  collectionListJsonLd,
} from "@/lib/seo";
import { community } from "@/lib/store";

export const dynamic = "force-dynamic";
export const metadata = buildMetadata({
  title: "Open checks in published papers",
  description:
    "Browse open figure, spreadsheet and math checks across published journals. Repeat a calculation or share another explanation.",
  path: "/checks",
  ogImage: {
    url: "/api/og/page-checks",
    width: 1200,
    height: 630,
    type: "image/png",
    alt: "Open Checks in Published Papers on PubBug",
  },
});

export default async function Page() {
  const data = await community().catch(() => null);
  const allCases = unifiedCases(data);
  const rows: BoardRow[] = board(data).map((row) => ({
    url: row.url,
    slug: "slug" in row ? row.slug : row.id,
    question: row.question,
    title: row.title,
    doi: row.doi,
    journal: row.journal,
    location: row.location,
    group: row.group,
    replies: row.replies,
    unit: row.unit,
    impact: {
      impactTier: row.impact.impactTier,
      impactRank: row.impact.impactRank,
      impactOutcome: row.impact.impactOutcome,
      coreOverturn: row.impact.coreOverturn,
      domainRisk: row.impact.domainRisk,
      totalCitations: row.impact.totalCitations,
      citationsPerYear: row.impact.citationsPerYear,
      guidelineOrTrialRefs: row.impact.guidelineOrTrialRefs,
    },
  }));
  return (
    <div className={`narrow-wide ${styles.checksPage}`}>
      <JsonLd
        data={[
          collectionListJsonLd({
            name: "Open Research Checks on PubBug",
            description:
              "Published figures, tables, spreadsheets and calculations open for a second check.",
            path: "/checks",
            totalItems: allCases.length,
            items: allCases.slice(0, 40).map((c) => ({
              name: `${c.paperTitle} (${c.journal}, ${c.year})`,
              path: c.canonicalPath,
              description: c.question,
            })),
          }),
          breadcrumbJsonLd([
            { name: "PubBug", path: "/" },
            { name: "Open checks", path: "/checks" },
          ]),
        ]}
      />
      <div className={styles.checksHead}>
        <div>
          <div className={styles.checksEyebrow}>
            <a className={styles.guidedPill} href="/start">
              Try a 2-minute guided check
            </a>
            {!data && <SyncStatus state="static-ledger" />}
          </div>
          <h1>Find a case to review</h1>
          <p className={styles.checksLead}>
            Choose a question and check the original source. You can compare answers before deciding whether to publish yours.
          </p>
        </div>
        <div className={styles.checksActions}>
          <a className="run" href="/second-reading">
            Start a blind review
          </a>
          <a className="run" href="/cases">
            Browse all cases
          </a>
          <a className="cta" href="/contribute">
            Report a calculation
          </a>
        </div>
      </div>
      <Board rows={rows} />
      <div className={styles.checksFooter}>
        <span className={styles.checksFooterLabel}>Related</span>
        <a href="/cases">All cases</a>
        <a href="/map">Research map</a>
        <a href="/missions">Review missions</a>
        <a href="/review">Moderation queue</a>
        <a href="/api/checks">JSON for agents</a>
      </div>
    </div>
  );
}
