import { type publicData } from "@/lib/community";
import { methods } from "@/lib/proof";
import { Replay } from "./Explorer";

export function Queue({
  queue,
  reviews,
}: {
  reviews?: ReturnType<typeof publicData>["reviews"];
  queue: ReturnType<typeof publicData>["queue"] | undefined;
}) {
  return (
    <>
      <h2>Community reports</h2>
      {!queue ? (
        <p>Reports temporarily unavailable. Please try again later.</p>
      ) : !queue.length ? (
        <p>
          No community reports published yet.{" "}
          <a href="/contribute">Start a report →</a>
        </p>
      ) : (
        queue.map(({ draft, number, handle }) => {
          const id = "C-" + number;
          const findingReviews = reviews?.filter((r) => r.finding === id) || [];
          const challenges = findingReviews.filter(
            (r) => r.action === "Challenge",
          ).length;
          return (
            <article key={number} id={id}>
              <div className="meta">
                <span>Community</span> {id} ·{" "}
                <a href={"/people/" + handle}>@{handle}</a>
                {challenges > 0 && <b className="badge-challenge">Challenged</b>}
              </div>
              <h3>
                <a href={"/pcve/" + id}>
                  {methods[draft.proof.method as keyof typeof methods][0]} ·{" "}
                  {draft.meta?.paperTitle || draft.doi}
                </a>
              </h3>
              <p>
                {draft.location} · {draft.excerpt}
              </p>
              {draft.meta?.journal && (
                <small>
                  {draft.meta.journal}
                  {draft.meta.year ? " · " + draft.meta.year : ""}
                </small>
              )}
              <div className="actions">
                <Replay proof={draft.proof} />
                <a href={"/pcve/" + id}>Verify or challenge →</a>
                <small>
                  {findingReviews.length === 0
                    ? "Awaiting first check"
                    : findingReviews.length +
                      " published check" +
                      (findingReviews.length === 1 ? "" : "s")}
                </small>
              </div>
            </article>
          );
        })
      )}
    </>
  );
}
