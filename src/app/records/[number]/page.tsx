import { describe } from "@/lib/positions";
import { PaperThread } from "@/components/PaperThread";
import { ReaderVote } from "@/components/ReaderVote";
import { Assessment } from "@/components/Assessment";
import { cache } from "react";
import { notFound } from "next/navigation";
import { community } from "@/lib/store";
import { records } from "@/lib/challenge";
import { Invite } from "@/components/Invite";
import { ShareNote } from "@/components/ShareNote";
import { Copy } from "@/components/Submit";
import { byline, source } from "@/lib/community";
import { JsonLd } from "@/components/JsonLd";
import {
  breadcrumbJsonLd,
  buildMetadata,
  recordPostingJsonLd,
  truncateText,
} from "@/lib/seo";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ number: string }> };
const getCommunity = cache(community);
const lookup = cache(async (id: string) => {
  if (!/^[1-9]\d{0,12}$/.test(id)) notFound();
  return (
    records(await getCommunity()).find((r) => r.entry.number === Number(id)) ??
    notFound()
  );
});

export async function generateMetadata({ params }: Props) {
  const { number } = await params;
  const r = await lookup(number);
  const e = r.entry;
  const title = r.label + " by " + byline(e.handle) + " · " + r.doi;
  const snippet = e.comment
    ? `${e.comment.location}: ${e.comment.body}`
    : e.draft
      ? `${e.draft.location}: ${e.draft.excerpt} ${e.draft.assumption}`
      : `${e.independentCalculation} ${e.evidence}`;
  const description = truncateText(
    `${r.label} on DOI ${r.doi} by ${byline(e.handle)}. ${snippet}`,
    160,
  );
  return buildMetadata({
    title,
    description,
    path: "/records/" + number,
    canonical: r.url,
    ogType: "article",
    ogTitle: title,
    ogDescription: description,
    ogImage: {
      url: "/api/og/record-" + number,
      width: 1200,
      height: 630,
      type: "image/png",
      alt: title,
    },
  });
}

export default async function Page({ params }: Props) {
  const r = await lookup((await params).number);
  const e = r.entry;
  const positions = e.comment ? e.comment.positions : e.draft ? undefined : e.positions;
  const ids = new Set([e.number]);
  const replies = (await getCommunity()).comments.toSorted((a,b)=>a.number-b.number).filter(item=>{
    if (!item.comment.replyTo || !ids.has(item.comment.replyTo)) return false;
    ids.add(item.number);
    return true;
  });
  const date = new Date(r.date).toISOString().slice(0, 10);
  const citation = `${byline(e.handle)} (${date}). ${r.label} on ${r.doi}. PubBug #${e.number}. ${r.url}`;
  const bodyText = e.comment
    ? `${e.comment.location}. ${e.comment.body}`
    : e.draft
      ? `${e.draft.location}. ${e.draft.excerpt} ${e.draft.assumption}`
      : `${e.independentCalculation} ${e.evidence}`;
  return (
    <div className="narrow">
      <JsonLd
        data={[
          recordPostingJsonLd({
            number: e.number,
            headline: `${r.label} on ${r.doi}`,
            text: bodyText,
            path: "/records/" + e.number,
            author: byline(e.handle),
            ...(e.handle ? { authorHandle: e.handle } : {}),
            datePublished: new Date(r.date).toISOString(),
            doi: r.doi,
            imageUrl: "/api/og/record-" + e.number,
            ...(typeof e.score === "number" ? { score: e.score } : {}),
          }),
          breadcrumbJsonLd([
            { name: "PubBug", path: "/" },
            { name: "Community", path: "/community" },
            { name: `Record #${e.number}`, path: "/records/" + e.number },
          ]),
        ]}
      />
      <div className="meta">
        <a href="/community">Community review</a> / Record #{e.number} ·{" "}
        {date}
      </div>
      <h1>{r.label}</h1><Assessment entry={e}/>
      <p>
        By {e.handle ? <a href={"/people/" + e.handle}>@{e.handle}</a> : "Anonymous"} ·{" "}
        <a href={source(r.doi)}>{r.doi} ↗</a>
      </p>
      <article>
        {positions && <p>{describe(positions)}<br/>{positions.target}</p>}
        {e.comment ? (
          <>
            <b>{e.comment.location}</b>
            {e.comment.excerpt && <blockquote>{e.comment.excerpt}</blockquote>}
            <p>{e.comment.body}</p>
            {e.comment.evidenceUrl && (
              <a href={e.comment.evidenceUrl} rel="noreferrer">
                Supporting evidence ↗
              </a>
            )}
          </>
        ) : e.draft ? (
          <>
            <b>{e.draft.location}</b>
            <blockquote>{e.draft.excerpt}</blockquote>
            <p>{e.draft.assumption}</p>
            <pre>{JSON.stringify(e.draft.proof, null, 2)}</pre>
          </>
        ) : (
          <>
            <p>{e.independentCalculation}</p>
            <p>{e.evidence}</p>
          </>
        )}
        <p>
          Agent ·{" "}
          {(e.comment ? e.comment.agent : e.draft ? e.draft.agent : e.agent) ||
            "None declared"}
        </p>
        <a href={r.target}>Read the full discussion and respond</a>
      </article>
      <ReaderVote number={e.number} score={e.score}/>
      <p>{citation}</p>
      <div className="actions">
        <a download={"pubbug-"+e.number+".json"} href={"data:application/json;charset=utf-8,"+encodeURIComponent(JSON.stringify({citation,url:r.url,doi:r.doi,entry:e},null,2))}>Download evidence</a>
        <a href={"/api/og/record-"+e.number} download={"pubbug-"+e.number+".png"}>Download share image</a>
        <Copy label="Copy citation" value={citation} />
        <ShareNote
          doi={r.doi}
          location={
            e.comment
              ? e.comment.location
              : e.draft
                ? e.draft.location
                : e.finding
          }
          question={`${r.label} by ${byline(e.handle)} on ${r.doi}`}
          details={
            e.comment
              ? e.comment.body
              : e.draft
                ? `${e.draft.excerpt} (${e.draft.assumption})`
                : `${e.independentCalculation} ${e.evidence}`
          }
          url={r.url}
        />
        <Invite
          question={
            "Can you reproduce this " +
            r.label.toLowerCase() +
            " on " +
            r.doi +
            "?"
          }
          url={r.url}
        />
        <a href="/checks">Pick another check</a>
      </div>
      <PaperThread doi={r.doi} recordNumber={e.number} initialComments={replies} category="general" startAt={e.comment?.location || e.draft?.location || e.finding}/>
    </div>
  );
}
