import { findCase } from "@/lib/registry";
import { Replay } from "@/components/Explorer";
import { Copy } from "@/components/Submit";
import { notFound } from "next/navigation";
import { issue } from "@/lib/proof";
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
      <div className="actions">
        {["Verify", "Challenge"].map((action) => (
          <a
            className="cta"
            key={action}
            href={issue(action + " " + c.id, {
              finding: c.id,
              action,
              source: c.source,
              location: c.location,
              independentCalculation: "",
              evidence: "",
              agent: "",
            })}
          >
            {action} {c.id} ↗
          </a>
        ))}
        <a href={"/contribute?example=" + c.id}>Change inputs</a>
      </div>
      <p>
        <a href={"/audit?q=" + encodeURIComponent(c.doi)}>
          Check the rest of the paper
        </a>
      </p>
    </div>
  );
}
