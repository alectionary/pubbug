import { Queue } from "@/components/Queue";
import { community } from "@/lib/store";
import { reviewQueue } from "@/lib/registry";

export const dynamic = "force-dynamic";

export default async function Page() {
  const data = await community().catch(() => null);
  const people = data?.people || [];
  const order = reviewQueue(data?.reviews || [], data?.queue || []);
  const pendingCount = data?.pendingCount || 0;
  return (
    <>
      <a className="kicker" href="/challenge">
        Join the 100-check challenge →
      </a>
      <h1>Community</h1>
      <a href="/join">Join the first 25 contributors →</a>
      <p className="page-lead">
        Recalculate a result, challenge an assumption or add a source. Published reviews appear under your chosen name.
      </p>
      {!data && <p role="status" className="notice">Live responses and moderation counts are unavailable. You can still explore the curated findings.</p>}
      <div className="actions">
        <a className="cta" href="/start">Start a guided audit →</a>
        <a className="run" href="/checks#first=1">Find an unanswered question →</a>
        <a className="run" href="/contribute">Report a finding →</a>
        <a className="run" href="/review">Moderation queue{data ? " (" + pendingCount + " pending)" : ""} →</a>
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
                  <a href={"/pcve/" + c.id}>{c.title}</a>
                </h3>
                <p>{c.question}</p>
                <div className="actions">
                  <a className="run" href={"/pcve/" + c.id}>
                    Verify or challenge →
                  </a>
                </div>
              </article>
            ))}
        </section>
        <aside>
          <a href="/contribute">Start a new report →</a>
          <a href="/me">My submissions and points →</a>
          <div className="aside-card">
            <h3>Contributors</h3>
            {people.length > 0 ? (
              <ul className="credit-list">
                {people.map((p) => (
                  <li key={p.handle}>
                    <a href={"/people/" + p.handle}>@{p.handle}</a>
                    <strong>{p.points} pts</strong>
                  </li>
                ))}
              </ul>
            ) : data ? (
              <p>
                No community credits awarded yet. The initial examples carry no
                points.
              </p>
            ) : (
              <p>Contributor standings temporarily unavailable.</p>
            )}
          </div>
          <div className="aside-card">
            <h3>How credit works</h3>
            <ul className="credit-list">
              <li>
                <span>Published report</span>
                <strong>+10</strong>
              </li>
              <li>
                <span>Published challenge</span>
                <strong>+8</strong>
              </li>
              <li>
                <span>Published paper comment</span>
                <strong>+5</strong>
              </li>
              <li>
                <span>Independent verification</span>
                <strong>+4</strong>
              </li>
            </ul>
            <p>
              Points require human review. <a href="/moderation">See how AI review works.</a> Only the
              highest award per person per finding counts. Self-reviews,
              duplicates, moderation votes and repeat runs earn nothing. Name
              your agent in the report.
            </p>
          </div>
          <a href="/agents">Give your agent a task →</a>
        </aside>
      </div>
    </>
  );
}
