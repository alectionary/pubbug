import { Queue } from "@/components/Queue";
import { SyncStatus } from "@/components/SurfaceChrome";
import { community } from "@/lib/store";
import { currentReviewQueue, findUnifiedCase } from "@/lib/ledger";
import { JsonLd } from "@/components/JsonLd";
import {
  breadcrumbJsonLd,
  buildMetadata,
  collectionListJsonLd,
} from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata = buildMetadata({
  title: "Community review and verifications",
  description:
    "Repeat published calculations, challenge assumptions and browse open checks on PubBug.",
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
  const order = currentReviewQueue(data);
  const pendingCount = data?.pendingCount || 0;
  const rawCurated = order.filter((c) => c.id.startsWith("PB-"));
  const curated = data
    ? rawCurated.toSorted(
        (a, b) => Number(a.publishedReviews > 0) - Number(b.publishedReviews > 0),
      )
    : rawCurated;
  const awaitingCount = data
    ? curated.filter((c) => c.publishedReviews === 0).length
    : 0;

  return (
    <div className="narrow-wide">
      <JsonLd
        data={[
          collectionListJsonLd({
            name: "PubBug Community Review Queue",
            description:
              "Curated and submitted calculations waiting for an independent check or challenge.",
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
                  ? `${data.editorialCount} of ${data.submissionCount} public submissions assessed by PubBug`
                  : "Synced cases · live replies offline"
              }
            />
          </div>
          <h1>Community verification</h1>
          <p className="page-lead" style={{ marginBottom: 0 }}>
            Every flagged mismatch needs a second check. Repeat a calculation, suggest another explanation or add a source under your handle or anonymously.
          </p>
        </div>
        <div className="actions">
          <a className="run" href="/start">
            2-min guided audit
          </a>
          <a className="cta" href="/contribute">
            Report a case
          </a>
        </div>
      </div>

      <div className="grid">
        <section>
          {!!data?.queue.length && (
            <Queue queue={data?.queue} reviews={data?.reviews} />
          )}
          <div className="page-head" style={{ marginBottom: 12 }}>
            <div>
              <h2 style={{ margin: 0 }}>Ready for a second look ({curated.length})</h2>
              {data && awaitingCount > 0 && (
                <p style={{ margin: "4px 0 0", fontSize: 13.5 }}>
                  {awaitingCount} {awaitingCount === 1 ? "case" : "cases"} awaiting first independent check
                </p>
              )}
            </div>
            <a className="run compact-btn" href="/checks#first=1">
              Browse open checks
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
                    <span className="pill tracker-status">
                      {data && c.publishedReviews === 0 ? "First check" : "Verify"}
                    </span>
                  </article>
                );
              })}
            </div>
            {curated.length > 15 && (
              <div className="tracker-more">
                <a className="run" href="/cases">
                  View all {curated.length} curated cases
                </a>
              </div>
            )}
          </div>
        </section>

        <aside>
          <div className="card">
            <h3 style={{ marginTop: 0, fontSize: 16 }}>Quick links</h3>
            <div style={{ display: "flex", flexDirection: "column", gap: 8, fontSize: 14 }}>
              <a href="/assessments">PubBug evidence assessments</a>
              <a href="/review">
                Independent human review{data ? ` (${pendingCount} open)` : ""}
              </a>
              <a href="/missions">Blind review queue</a>
              <a href="/ideas">Ideas &amp; roadmap</a>
              <a href="/journal-club">Journal club guide</a>
              <a href="/me">My papers &amp; reports</a>
            </div>
          </div>

          <div className="card">
            <h3 style={{ marginTop: 0, fontSize: 16 }}>How review works</h3>
            <p style={{ fontSize: 13.5 }}>
              Check the original source, quote the passage and say what would change your mind. Disclose any AI help.
            </p>
            <a href="/moderation" style={{ fontSize: 13.5 }}>
              Review policy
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
                Published checks appear here with their sources.
              </p>
            ) : (
              <p style={{ marginBottom: 0, fontSize: 13.5 }}>
                Contributor profiles are loading.
              </p>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
