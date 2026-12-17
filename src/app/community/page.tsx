import { ArrowRight } from "lucide-react";
import { Queue } from "@/components/Queue";
import { SyncStatus } from "@/components/SurfaceChrome";
import { community } from "@/lib/store";
import { reviewQueue } from "@/lib/registry";
import { findUnifiedCase } from "@/lib/ledger";
import { JsonLd } from "@/components/JsonLd";
import {
  breadcrumbJsonLd,
  buildMetadata,
  collectionListJsonLd,
} from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata = buildMetadata({
  title: "Community post-publication peer review and verifications",
  description:
    "Independently recalculate published scientific findings, verify or challenge reported assumptions, and browse PubBug's open community review queue.",
  path: "/community",
  ogImage: {
    url: "/api/og/page-community",
    width: 1200,
    height: 630,
    type: "image/png",
    alt: "PubBug Community Review",
  },
});

export default async function Page() {
  const data = await community().catch(() => null);
  const people = data?.people || [];
  const order = reviewQueue(data?.reviews || [], data?.queue || []);
  const pendingCount = data?.pendingCount || 0;
  const curated = order.filter((c) => c.id.startsWith("PB-"));

  return (
    <div className="narrow-wide">
      <JsonLd
        data={[
          collectionListJsonLd({
            name: "PubBug Community Review Queue",
            description:
              "Curated and community-submitted scientific calculations awaiting independent verification or challenge.",
            path: "/community",
            items: order.slice(0, 30).map((c) => ({
              name: c.title,
              path: findUnifiedCase(c.id, data)?.canonicalPath ?? "/cases/" + c.id,
              description: c.question,
            })),
          }),
          breadcrumbJsonLd([
            { name: "PubBug", path: "/" },
            { name: "Community", path: "/community" },
          ]),
        ]}
      />
      <div className="page-head">
        <div>
          <div className="eyebrow-row">
            <SyncStatus
              state={data ? "live" : "static-ledger"}
              label={
                data
                  ? `${pendingCount} pending in moderation queue`
                  : "Synced cases · live replies offline"
              }
            />
          </div>
          <h1>Community verification</h1>
          <p className="page-lead" style={{ marginBottom: 0 }}>
            Every reported discrepancy needs independent second eyes. Re-run a calculation, post a benign explanation, or add a primary source under your handle or anonymously.
          </p>
        </div>
        <div className="actions">
          <a className="run" href="/start">
            2-min guided audit
          </a>
          <a className="cta" href="/contribute">
            Report a case →
          </a>
        </div>
      </div>

      <div className="grid">
        <section>
          {!!data?.queue.length && (
            <Queue queue={data?.queue} reviews={data?.reviews} />
          )}
          <div className="page-head" style={{ marginBottom: 12 }}>
            <h2 style={{ margin: 0 }}>Ready for a second look ({curated.length})</h2>
            <a className="run compact-btn" href="/checks#first=1">
              Browse all 134 open checks →
            </a>
          </div>
          <div className="tracker-box">
            <div className="tracker-list">
              {curated.slice(0, 15).map((c) => {
                const href = findUnifiedCase(c.id, data)?.canonicalPath ?? "/cases/" + c.id;
                return (
                  <article key={c.id} className="tracker-row">
                    <span className="tracker-dot dot-open" aria-hidden="true" />
                    <div className="tracker-main">
                      <h3>
                        <a href={href}>{c.title}</a>
                      </h3>
                      <div className="tracker-meta">
                        <span className="tracker-id">{c.id}</span>
                        <span aria-hidden="true">·</span>
                        <span>{c.journal}</span>
                        {data && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>
                              {c.publishedReviews === 0
                                ? "Awaiting first check"
                                : `${c.publishedReviews} published check${c.publishedReviews === 1 ? "" : "s"}`}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                    <span className="pill tracker-status">Verify</span>
                    <ArrowRight size={15} className="tracker-chevron" aria-hidden="true" />
                  </article>
                );
              })}
            </div>
            {curated.length > 15 && (
              <div className="tracker-more">
                <a className="run" href="/cases">
                  View all {curated.length} curated cases in the ledger →
                </a>
              </div>
            )}
          </div>
        </section>

        <aside>
          <div className="card">
            <h3 style={{ marginTop: 0, fontSize: 16 }}>Quick links</h3>
            <div style={{ display: "flex", flexDirection: "column", gap: 8, fontSize: 14 }}>
              <a href="/review">
                Moderation queue{data ? ` (${pendingCount} pending)` : ""} →
              </a>
              <a href="/missions">Blind cross-model mesh →</a>
              <a href="/ideas">Ideas &amp; roadmap →</a>
              <a href="/journal-club">Journal club guide →</a>
              <a href="/me">My submissions &amp; watches →</a>
            </div>
          </div>

          <div className="card">
            <h3 style={{ marginTop: 0, fontSize: 16 }}>How review works</h3>
            <p style={{ fontSize: 13.5 }}>
              Check the original source, cite the exact passage, and state what would overturn your conclusion. Disclose any AI agent assistance.
            </p>
            <a href="/moderation" style={{ fontSize: 13.5 }}>
              Review standards &amp; policy →
            </a>
          </div>

          <div className="card">
            <h3 style={{ marginTop: 0, fontSize: 16 }}>Contributors</h3>
            {people.length > 0 ? (
              <ul className="credit-list">
                {people.map((p) => (
                  <li key={p.handle}>
                    <a href={"/people/" + p.handle}>@{p.handle}</a>
                  </li>
                ))}
              </ul>
            ) : data ? (
              <p style={{ marginBottom: 0, fontSize: 13.5 }}>
                Published contributions appear here with their sources.
              </p>
            ) : (
              <p style={{ marginBottom: 0, fontSize: 13.5 }}>
                Live contributor profiles are syncing.
              </p>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
