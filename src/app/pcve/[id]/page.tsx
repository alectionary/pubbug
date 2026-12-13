import { findCase } from "@/lib/registry";
import { Replay } from "@/components/Explorer";
import { Copy } from "@/components/Submit";
import { notFound } from "next/navigation";
import { Review } from "@/components/Review";
import credits from "../../../../data/credits.json";
import { leaderboard, type Credit } from "@/lib/community";
type Props = { params: Promise<{ id: string }> };
export async function generateMetadata({ params }: Props) {
  const c = findCase((await params).id);
  if (!c) return {};
  return {
    title: c.title,
    openGraph: { title: c.title, images: ["/api/og/" + c.id] },
  };
}
export default async function Page({ params }: Props) {
  const c = findCase((await params).id);
  if (!c) notFound();
  const record = JSON.stringify(c, null, 2);
  return (
    <div className="narrow">
      <div className="meta">
        <span>{c.category}</span>
        {c.id}
      </div>
      <h1>{c.title}</h1>
      <p>
        <a href={"https://doi.org/" + c.doi}>{c.paperTitle}</a>
        <br />
        {c.journal} · {c.year} · {c.doi}
      </p>
      <article>
        <h2>{c.location}</h2>
        <blockquote>{c.excerpt}</blockquote>
        <p>{c.assumption}</p>
        <div className="actions">
          <Replay proof={c.proof} />
          <a href={c.source}>
            {c.legacy ? "Read correction" : "Read original"} ↗
          </a>
          {c.credit && <a href={c.credit}>Related Bunsen audit ↗</a>}
        </div>
        <details>
          <summary>Inputs and machine-readable record</summary>
          <pre>{record}</pre>
          <Copy value={record} />
        </details>
      </article>
      <h2>Check this independently</h2>
      <p>
        Compare the numbers with the original, recalculate and explain how you
        handled the assumptions. Cite the section or correction. Reviews are
        public on GitHub.
      </p>
      <Review id={c.id} source={c.source} location={c.location} />
      {leaderboard(credits as Credit[]).flatMap((person) =>
        person.work
          .filter((w) => w.id === c.id)
          .map((w) => (
            <p key={person.handle}>
              {w.role} ·{" "}
              <a href={"/people/" + person.handle}>@{person.handle}</a>
            </p>
          )),
      )}
      <p>
        <a href={"/audit?q=" + encodeURIComponent(c.doi)}>
          Check the rest of the paper
        </a>
      </p>
    </div>
  );
}
