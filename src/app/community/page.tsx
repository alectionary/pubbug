import { Queue } from "@/components/Queue";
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
  title: "Community Post-Publication Peer Review & Verifications",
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
  return (
    <>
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
      <h1>Community verification</h1>
      <p className="page-lead">
        Every reported bug needs independent second eyes. Re-run a calculation, post a benign explanation, or add a primary source under your handle or anonymously.
      </p>
      {!data && <p role="status" className="notice">Live responses and moderation counts are unavailable. You can still explore the curated findings.</p>}
      <div className="actions">
        <a className="cta" href="/start">Start a guided audit →</a>
        <a className="run" href="/checks#first=1">Find an unanswered question →</a>
        <a className="run" href="/contribute">Report a finding →</a>
        <a className="run" href="/review">Moderation queue{data ? " (" + pendingCount + " pending)" : ""} →</a>
        <a className="run" href="/ideas">Ideas &amp; roadmap →</a>
        <a href="/me">My work</a>
      </div>
      <div className="grid">
        <section>
          {!!data?.queue.length && (
            <Queue queue={data?.queue} reviews={data?.reviews} />
          )}
          <h2>Ready for a second look</h2>
          {order
            .filter((c) => c.id.startsWith("PB-"))
            .map((c) => (
              <article key={c.id} className="card finding-card">
                <div className="meta">
                  <span className="pill">{c.id}</span>
                  <span>{c.journal}</span>
                  {data && (
                    <span>
                      ·{" "}
                      {c.publishedReviews === 0
                        ? "Awaiting first check"
                        : c.publishedReviews +
                          " published check" +
                          (c.publishedReviews === 1 ? "" : "s")}
                    </span>
                  )}
                </div>
                <h3>
                  <a href={findUnifiedCase(c.id, data)?.canonicalPath ?? "/cases/" + c.id}>{c.title}</a>
                </h3>
                <p>{c.question}</p>
                <div className="actions">
                  <a className="run" href={findUnifiedCase(c.id, data)?.canonicalPath ?? "/cases/" + c.id}>
                    Verify or challenge →
                  </a>
                </div>
              </article>
            ))}
        </section>
        <aside>
          <a href="/contribute">Start a new report →</a>
          <a href="/me">My submissions →</a>
          <div className="aside-card">
            <h3>Contributors</h3>
            {people.length > 0 ? (
              <ul className="credit-list">
                {people.map((p) => (
                  <li key={p.handle}>
                    <a href={"/people/" + p.handle}>@{p.handle}</a>
                  </li>
                ))}
              </ul>
            ) : data ? (
              <p>Published contributions will appear here with their sources.</p>
            ) : (
              <p>Contributor profiles are temporarily unavailable.</p>
            )}
          </div>
          <div className="aside-card">
            <h3>How review works</h3>
            <p>Check the original source, cite the relevant passage and describe what would change your conclusion. Disclose any agent assistance.</p>
            <a href="/moderation">Review standards and decisions →</a>
          </div>
          <a href="/agents">Give your agent a task →</a>
        </aside>
      </div>
    </>
  );
}
