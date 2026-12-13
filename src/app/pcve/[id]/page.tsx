import { community } from "@/lib/store";
import { findCase, items } from "@/lib/registry";
import { Replay } from "@/components/Explorer";
import { Copy } from "@/components/Submit";
import { notFound } from "next/navigation";
import { Review } from "@/components/Review";
type Props = { params: Promise<{ id: string }> };
export async function generateMetadata({ params }: Props) {
  const c = findCase((await params).id);
  if (!c) return {};
  const description = c.location + " · " + c.excerpt + " " + c.question;
  return {
    description,
    alternates: { canonical: "/pcve/" + c.id },
    twitter: {
      card: "summary_large_image",
      title: c.title,
      description,
      images: ["/api/og/" + c.id],
    },
    title: c.title,
    openGraph: {
      title: c.title,
      description,
      url: "/pcve/" + c.id,
      images: ["/api/og/" + c.id],
    },
  };
}
export default async function Page({ params }: Props) {
  const c = findCase((await params).id);
  if (!c) notFound();
  const url = "https://pubbug.org/pcve/" + c.id;
  const responses = await community()
    .then((d) => d.reviews.filter((r) => r.finding === c.id))
    .catch(() => undefined);
  const next = items[(items.indexOf(c) + 1) % items.length];
  const record = JSON.stringify(c, null, 2);
  return (
    <div className="narrow">
      <div className="meta">
        <span>{c.category}</span>
        {c.id} {c.credit && <a href={c.credit}>Bunsen audit ↗</a>}{" "}
        {c.legacy && <b>Corrected</b>}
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
          <Copy label="Copy link" value={url} />
          <a
            href={
              "https://twitter.com/intent/tweet?" +
              new URLSearchParams({ text: c.title + "\n" + c.question, url })
            }
            target="_blank"
            rel="noopener noreferrer"
          >
            Share on X ↗
          </a>
        </div>
        <details>
          <summary>Inputs and machine-readable record</summary>
          <pre>{record}</pre>
          <Copy value={record} />
        </details>
      </article>
      <h2 id="review">Check this independently</h2>
      <p className="question">{c.question}</p>
      {responses && (
        <small>
          {responses.length === 0
            ? "No published reviews yet."
            : responses.filter((r) => r.action === "Verify").length +
              " verifications · " +
              responses.filter((r) => r.action === "Challenge").length +
              " challenges"}
        </small>
      )}
      <p>
        Compare the numbers with the original, recalculate and explain how you
        handled the assumptions. Cite the section or correction. Accepted
        reviews appear here under your PubBug name.
      </p>
      <Review
        published={responses}
        question={c.question}
        id={c.id}
        source={c.source}
        location={c.location}
      />
      <p>
        <a href={"/audit?q=" + encodeURIComponent(c.doi)}>
          Check the rest of the paper
        </a>
      </p>
      <article>
        <small>Next finding · {next.journal}</small>
        <h3>
          <a href={"/pcve/" + next.id}>{next.title} →</a>
        </h3>
      </article>
    </div>
  );
}
