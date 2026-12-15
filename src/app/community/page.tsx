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
      <h1>Community</h1><a href="/challenge">Join the 100-check challenge →</a>
      <p>
        Earn a public track record by finding errors, verifying other people’s
        work and correcting the record.
      </p>
      <div className="actions">
        <a href="/checks">Pick a research check →</a>
        {pendingCount > 0 ? (
          <>
            <a className="cta" href="/review">
              Moderate submissions ({pendingCount}) →
            </a>
            <small>
              {pendingCount === 1
                ? "1 pending submission awaiting moderation"
                : pendingCount + " pending submissions awaiting moderation"}
            </small>
          </>
        ) : (
          <>
            <a className="cta" href="/contribute">
              Report a finding →
            </a>
            <a href="/review">Moderation queue (0 pending) →</a>
          </>
        )}
      </div>
      <div className="grid">
        <section>
          {data?.queue.length !== 0 && (
            <Queue queue={data?.queue} reviews={data?.reviews} />
          )}
          <h2>Ready for a second look</h2>
          {order
            .filter((c) => c.id.startsWith("PB-"))
            .map((c) => (
              <article key={c.id}>
                <small>
                  {c.id} · {c.journal}
                </small>
                <h3>
                  <a href={"/pcve/" + c.id}>{c.title}</a>
                </h3>
                <p>{c.question}</p>
                <div className="actions">
                  <a href={"/pcve/" + c.id}>Verify or challenge →</a>
                  {data && (
                    <small>
                      {c.publishedReviews === 0
                        ? "Awaiting first check"
                        : c.publishedReviews +
                          " published check" +
                          (c.publishedReviews === 1 ? "" : "s")}
                    </small>
                  )}
                </div>
              </article>
            ))}
        </section>
        <aside>
          <a href="/contribute">Start a new report →</a>
          <a href="/me">My submissions and points →</a>
          <h2>Contributors</h2>
          {people.map((p) => (
            <a key={p.handle} href={"/people/" + p.handle}>
              @{p.handle} · {p.points} points
            </a>
          ))}
          {data && !people.length && (
            <p>
              No community credits awarded yet. The initial examples carry no
              points.
            </p>
          )}
          <h3>How credit works</h3>
          <p>
            +10 published report
            <br />
            +8 published challenge
            <br />
            +5 published paper comment
            <br />
            +4 independent verification
          </p>
          <p>
            Community moderators check sources before publication. Only the
            highest award per person per finding counts. Self-reviews,
            duplicates, moderation votes and repeat runs earn nothing. Name your
            agent in the report.
          </p>
          <a href="/agents">Give your agent a task →</a>
        </aside>
      </div>
    </>
  );
}
