import { ReviewStatus } from "@/components/ReviewStatus";
import { Queue } from "@/components/Queue";
import { community } from "@/lib/store";
import { currentReviewQueue, findUnifiedCase } from "@/lib/ledger";
import { JsonLd } from "@/components/JsonLd";
import {
  breadcrumbJsonLd,
  buildMetadata,
  collectionListJsonLd,
} from "@/lib/seo";
import s from "./community.module.css";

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
          <h1>Community verification</h1>
          <p className={`page-lead ${s.headLead}`}>
            Repeat a calculation, propose another explanation, or add a source. Post named or anonymously.
          </p>
        </div>
        <div className="actions">
          <a className="run" href="/discussions">Paper discussions</a>
            <a className="run" href="/start">
            2-min guided audit
          </a>
          <a className="cta" href="/contribute">
            Report a case
          </a>
        </div>
      </div>

      {data && <ReviewStatus data={data} />}
      <div className="reading-jumps">
        <a href="#reports">Community reports</a>
        <a href="#open-cases">Open cases</a>
        <a href="#community-links">Quick links</a>
      </div>
      <div className="grid">
        <section>
          <Queue queue={data?.queue} reviews={data?.reviews} />
          <div className={`page-head ${s.openHead}`}>
            <div>
              <h2 id="open-cases" className={s.openTitle}>Open cases ({curated.length})</h2>
              {data && awaitingCount > 0 && (
                <p className={s.openSub}>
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
                const firstCheck = Boolean(data && c.publishedReviews === 0);
                return (
                  <article key={c.id} className={`tracker-row ${s.caseRow}`}>
                    <span className="tracker-dot dot-open" aria-hidden="true" />
                    <div className="tracker-main">
                      <h3 className={s.rowTitle}>
                        <a href={href}>{c.title}</a>
                      </h3>
                      <div className="tracker-meta">
                        <span className={`tracker-id ${s.idCode}`}>{c.id}</span>
                        <span aria-hidden="true">·</span>
                        <span>{c.journal}</span>
                        {data && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>
                              {c.publishedReviews === 0
                                ? "Needs first check"
                                : `${c.publishedReviews} published check${c.publishedReviews === 1 ? "" : "s"}`}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                    <span className={s.rowAction} data-urgent={firstCheck || undefined} aria-hidden="true">
                      Review →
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

        <aside id="community-links">
          <div className={`card ${s.asideCard}`}>
            <h3>Quick links</h3>
            <div className={s.quickLinks}>
              <a href="/missions">Blind review queue</a>
              <a href="/ideas">Ideas &amp; roadmap</a>
              <a href="/journal-club">Journal club guide</a>
              <a href="/me">My papers &amp; reports</a>
            </div>
          </div>

          <div className={`card ${s.asideCard}`}>
            <h3>How review works</h3>
            <p className={s.asideText}>
              Check the source, quote the passage, say what would change your mind, and disclose AI help.
            </p>
            <a href="/moderation" className={s.asideLink}>
              Review policy
            </a>
          </div>

          <div className={`card ${s.asideCard}`}>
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
              <p className={s.asideTextLast}>
                Published checks appear here with their sources.
              </p>
            ) : (
              <p className={s.asideTextLast}>
                Contributor profiles are loading.
              </p>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
