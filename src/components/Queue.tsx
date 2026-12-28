import { appliesTo, communityScope } from "@/lib/review-scope";
import { ReaderVote } from "./ReaderVote";
import type { publicData } from "@/lib/community";
import { methods } from "@/lib/proof-meta";
import { ReadingList } from "./ReadingList";
import { Replay } from "./Replay";

export function Queue({
  queue,
  reviews,
}: {
  reviews?: ReturnType<typeof publicData>["reviews"] | undefined;
  queue: ReturnType<typeof publicData>["queue"] | undefined;
}) {
  return (
    <>
      <h2 id="reports">Community reports</h2>
      {!queue ? (
        <p>Reports temporarily unavailable. Please try again later.</p>
      ) : !queue.length ? (
        <p>
          No community reports published yet.{" "}
          <a href="/contribute">Start a report</a>
        </p>
      ) : (
        <ReadingList label="reports" terms={queue.map(({draft, number, handle}) =>
          [draft.meta?.paperTitle, draft.meta?.journal, draft.doi, draft.location, draft.excerpt, handle, number, methods[draft.proof.method][0]].join(" ")
        )}>
        {queue.map(entry => {
          const { draft, number, handle, score } = entry;
          const scope = communityScope(entry);
          const id = scope.caseId;
          const findingReviews = reviews?.filter((r) => appliesTo(scope, r)) || [];
          const challenges = findingReviews.filter(
            (r) => r.action === "Challenge",
          ).length;
          return (
            <article key={number} id={id}>
              <div className="meta">
                <span>Community</span> {id} ·{" "}
                {handle ? <a href={"/people/" + handle}>@{handle}</a> : "Anonymous"}
                {challenges > 0 && <b className="badge-challenge">Challenged</b>}
              </div>
              <h3>
                <a href={"/cases/" + id}>
                  {methods[draft.proof.method][0]} ·{" "}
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
                <ReaderVote number={number} score={score}/>
                <a href={"/records/"+number+"#discussion"}>Comments</a>
                <Replay proof={draft.proof} />
                <a href={"/cases/" + id + "#verify"}>Verify or challenge</a>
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
        })}
        </ReadingList>
      )}
    </>
  );
}
