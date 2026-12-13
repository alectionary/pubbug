import { source, type publicData } from "@/lib/community";
import { methods } from "@/lib/proof";
import { Replay } from "./Explorer";
import { Copy } from "./Submit";
import { Review } from "./Review";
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
          return (
            <article key={number} id={id}>
              <div className="meta">
                {id} · <a href={"/people/" + handle}>@{handle}</a>
              </div>
              <h3>
                {methods[draft.proof.method as keyof typeof methods][0]} ·{" "}
                <a href={source(draft.doi)}>{draft.doi}</a>
              </h3>
              <p>
                {draft.location} · {draft.excerpt}
              </p>
              <p>{draft.assumption}</p>
              {draft.agent && <small>Agent declared · {draft.agent}</small>}
              <div className="actions">
                <Replay proof={draft.proof} />
                <Copy value={JSON.stringify(draft, null, 2)} />
              </div>
              <Review
                id={id}
                published={reviews?.filter((r) => r.finding === id)}
                source={source(draft.doi)}
                location={draft.location}
              />
            </article>
          );
        })
      )}
    </>
  );
}
