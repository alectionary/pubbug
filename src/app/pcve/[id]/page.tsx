import { ReaderVote } from "@/components/ReaderVote";
import { PrivateNotes } from "@/components/studio/CommunityCheck";
import { studioLink } from "@/lib/assignment";
import { community } from "@/lib/store";
import { findCase, items } from "@/lib/registry";
import { Replay } from "@/components/Replay";
import { Invite } from "@/components/Invite";
import { ShareNote } from "@/components/ShareNote";
import { Copy } from "@/components/Submit";
import { notFound } from "next/navigation";
import { Review } from "@/components/Review";
import { methods, type Proof } from "@/lib/proof";
import { source as doiSource, paperLink } from "@/lib/community";
import { JsonLd } from "@/components/JsonLd";
import {
  breadcrumbJsonLd,
  buildMetadata,
  findingReportJsonLd,
  truncateText,
} from "@/lib/seo";

type Props = { params: Promise<{ id: string }> };

type UnifiedFinding = {
  id: string;
  title: string;
  paperTitle: string;
  journal: string;
  year: number;
  doi: string;
  location: string;
  excerpt: string;
  assumption: string;
  agent: string;
  source: string;
  credit?: string;
  corrected: boolean;
  question: string;
  proof: Proof;
  category: string;
  handle?: string;
  community?: boolean;
  score?: number | undefined;
};

async function resolveFinding(id: string): Promise<{
  finding?: UnifiedFinding | undefined;
  responses?: Awaited<ReturnType<typeof community>>["reviews"] | undefined;
}> {
  const data = await community().catch(() => undefined);
  const curated = findCase(id);
  if (curated) {
    return {
      finding: curated,
      responses: data?.reviews.filter((r) => r.finding === curated.id),
    };
  }
  if (/^C-[1-9]\d{0,12}$/.test(id) && data) {
    const num = Number(id.slice(2));
    const entry = data.queue.find((e) => e.number === num);
    if (entry) {
      const cat = methods[entry.draft.proof.method][0];
      return {
        finding: {
          id,
          title: cat + " · " + entry.draft.location,
          paperTitle: entry.draft.meta?.paperTitle || entry.draft.doi,
          journal: entry.draft.meta?.journal || "Community report",
          year:
            entry.draft.meta?.year || new Date(entry.created).getUTCFullYear(),
          doi: entry.draft.doi,
          location: entry.draft.location,
          excerpt: entry.draft.excerpt,
          assumption: entry.draft.assumption,
          agent: entry.draft.agent,
          source: entry.draft.meta?.source || doiSource(entry.draft.doi),
          corrected: false,
          question:
            "Does the source at " +
            entry.draft.location +
            " confirm these numbers, or is there another explanation?",
          proof: entry.draft.proof,
          category: cat,
          handle: entry.handle,
          community: true,
          score: entry.score,
        },
        responses: data.reviews.filter((r) => r.finding === id),
      };
    }
  }
  return {};
}

export async function generateMetadata({ params }: Props) {
  const { finding: c } = await resolveFinding((await params).id);
  if (!c) return {};
  const description = truncateText(
    `${c.paperTitle} (${c.journal}, ${c.year}, DOI ${c.doi}) — ${c.location}: ${c.excerpt}. ${c.question}`,
    160,
  );
  return buildMetadata({
    title: c.title,
    description,
    path: "/pcve/" + c.id,
    ogType: "article",
    ogTitle: c.title,
    ogDescription: description,
    ogImage: {
      url: "/api/og/" + c.id,
      width: 1200,
      height: 630,
      type: "image/png",
      alt: c.title,
    },
  });
}

export default async function Page({ params }: Props) {
  const { finding: c, responses } = await resolveFinding((await params).id);
  if (!c) notFound();
  const url = "https://pubbug.org/pcve/" + c.id;
  const curatedIdx = items.findIndex((i) => i.id === c.id);
  const next = items[(curatedIdx + 1) % items.length];
  const related = items
    .filter(
      (i) =>
        i.id !== c.id &&
        i.id !== next?.id &&
        (i.category === c.category || i.journal === c.journal),
    )
    .slice(0, 3);
  const record = JSON.stringify(c, null, 2);
  const verifications =
    responses?.filter((r) => r.action === "Verify").length || 0;
  const challenges =
    responses?.filter((r) => r.action === "Challenge").length || 0;
  return (
    <div className="narrow">
      <JsonLd
        data={[
          findingReportJsonLd({
            id: c.id,
            title: c.title,
            description: `${c.location}: ${c.excerpt}. ${c.assumption} ${c.question}`,
            path: "/pcve/" + c.id,
            paperTitle: c.paperTitle,
            doi: c.doi,
            journal: c.journal,
            year: c.year,
            sourceUrl: c.source,
            imageUrl: "/api/og/" + c.id,
            category: c.category,
            ...(c.handle ? { author: "@" + c.handle } : {}),
          }),
          breadcrumbJsonLd([
            { name: "PubBug", path: "/" },
            { name: "Findings", path: "/#findings" },
            { name: c.id, path: "/pcve/" + c.id },
          ]),
        ]}
      />
      <div className="meta">
        <span>{c.category}</span>
        {c.id}{" "}
        {c.handle && (
          <>
            · <a href={"/people/" + c.handle}>@{c.handle}</a>
          </>
        )}
        {c.credit && <a href={c.credit}>Bunsen audit ↗</a>}{" "}
        {c.corrected && <b>Corrected</b>}
        {challenges > 0 && <b className="badge-challenge">Challenged</b>}
        {verifications > 0 && !challenges && (
          <b className="badge-verified">
            {verifications} verified
          </b>
        )}
      </div>
      <h1>{c.title}</h1>
      {c.community && <div className="actions">
        {!c.handle && "Anonymous"}
        <ReaderVote number={Number(c.id.slice(2))} score={c.score}/>
        <a href={"/records/"+c.id.slice(2)+"#discussion"}>Comments</a>
      </div>}
      <p>
        <a href={paperLink(c.doi)}>{c.paperTitle}</a>
        <br />
        <a href={"/?journal=" + encodeURIComponent(c.journal) + "#findings"}>{c.journal}</a> ·{" "}
        {c.year} ·{" "}
        <a href={doiSource(c.doi)} target="_blank" rel="noreferrer">
          {c.doi} ↗
        </a>
      </p>
      <div className="actions">
        <a className="run" href={paperLink(c.doi)}>
          Open full paper dossier &amp; discussion →
        </a>
        <a className="run" href={"/audit?q=" + encodeURIComponent(c.doi)}>
          Scan available text
        </a>
        <a className="run" href={studioLink(c.id)}>
          Audit in Studio
        </a>
      </div>
      <article className="card">
        <h2>{c.location}</h2>
        <blockquote>{c.excerpt}</blockquote>
        <p>{c.assumption}</p>
        {c.agent && <small>Agent declared · {c.agent}</small>}
        <div className="actions">
          <Replay proof={c.proof} />
          {!c.community && (
            <a className="run" href={"/workbench#" + c.id}>
              Explore in workbench
            </a>
          )}
          <a className="run" href={c.source}>
            {c.corrected ? "Read correction" : "Read original"} ↗
          </a>
          <Invite question={c.question} url={url} />
          <ShareNote
            doi={c.doi}
            location={c.location}
            question={c.question}
            details={`${c.excerpt} (${c.assumption})`}
            url={url}
          />
          <Copy label="Copy link" value={url} />
          <a
            className="run"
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
            ? "No published checks yet."
            : verifications +
              (verifications === 1 ? " verification" : " verifications") +
              " · " +
              challenges +
              (challenges === 1 ? " challenge" : " challenges")}
        </small>
      )}
      <p>
        Compare the numbers with the original, recalculate and explain how you
        handled the assumptions. Cite the section or correction. Accepted
        verifications and challenges appear here anonymously or under your PubBug name.
      </p>
      <PrivateNotes taskKey={c.id} />
      <Review
        {...(responses ? { published: responses } : {})}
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
      {next && (
        <article>
          <small>Next finding · {next.journal}</small>
          <h3>
            <a href={"/pcve/" + next.id}>{next.title} →</a>
          </h3>
        </article>
      )}
      {related.length > 0 && (
        <section className="section-block">
          <h2>Related findings</h2>
          {related.map((item) => (
            <article key={item.id} className="card">
              <div className="meta">
                <span className="pill">{item.category}</span>
                <span>
                  {item.journal} · {item.year}
                </span>
              </div>
              <h3>
                <a href={"/pcve/" + item.id}>{item.title}</a>
              </h3>
              <p>{item.paperTitle}</p>
            </article>
          ))}
        </section>
      )}
    </div>
  );
}
