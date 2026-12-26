import { board } from "@/lib/checks";
import { unifiedCases } from "@/lib/ledger";
import { community } from "@/lib/store";
import { Board } from "@/components/Board";
import styles from "@/components/Explorer.module.css";
import { JsonLd } from "@/components/JsonLd";
import { SyncStatus } from "@/components/SurfaceChrome";
import {
  breadcrumbJsonLd,
  buildMetadata,
  collectionListJsonLd,
} from "@/lib/seo";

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
  return (
    <div className={`narrow-wide ${styles.checksPage}`}>
      <JsonLd
        data={[
          collectionListJsonLd({
            name: "Open Research Checks on PubBug",
            description:
              "Published figures, tables, spreadsheets and calculations open for a second check.",
            path: "/checks",
            items: unifiedCases(data).slice(0, 40).map((c) => ({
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
          <a className="run" href="/second-reading">Start a blind review</a>
          <a className="run" href="/cases">
            Browse all cases
          </a>
          <a className="cta" href="/contribute">
            Report a calculation
          </a>
        </div>
      </div>
      <Board rows={board(data)} />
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
