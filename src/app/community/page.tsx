import { Queue } from "@/components/Queue";
import { leaderboard, type Credit } from "@/lib/community";
import { items } from "@/lib/registry";
import credits from "../../../data/credits.json";
export default function Page() {
  const people = leaderboard(credits as Credit[]);
  return (
    <>
      <h1>Community review</h1>
      <p>
        Earn a public track record by finding errors, checking other people’s
        work and correcting the record.
      </p>
      <div className="grid">
        <section>
          <Queue />
          <h2>Ready for a second look</h2>
          {items.map((c) => (
            <article key={c.id}>
              <small>
                {c.id} · {c.journal}
              </small>
              <h3>
                <a href={"/pcve/" + c.id}>{c.title}</a>
              </h3>
              <a href={"/pcve/" + c.id}>Verify or challenge →</a>
            </article>
          ))}
        </section>
        <aside>
          <h2>Contributors</h2>
          {people.map((p) => (
            <a key={p.handle} href={"/people/" + p.handle}>
              @{p.handle} · {p.points} points
            </a>
          ))}
          {!people.length && (
            <p>
              No community credits awarded yet. The initial examples carry no
              points.
            </p>
          )}
          <h3>How credit works</h3>
          <p>
            +10 accepted discovery
            <br />
            +8 substantiated correction
            <br />
            +4 independent verification
          </p>
          <p>
            Maintainers review the source and GitHub identity. Only the highest
            award per person per finding counts. Self-reviews, duplicates, votes
            and repeat runs earn nothing. Name your agent in the report.
          </p>
          <a href="/agents">Give your agent a task →</a>
        </aside>
      </div>
    </>
  );
}
