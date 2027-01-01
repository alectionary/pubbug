import { journalLabel, revisionLabel, sourceLinks } from "@/lib/domain/finding-context";
import { hasAuthorReply } from "@/lib/domain/accountability";
import {
  ArrowUpRight,
  ArrowRight,
  BookOpen,
  Download,
  MessagesSquare,
} from "lucide-react";
import { findUnifiedCase } from "@/lib/ledger";
import { caseReading } from "@/lib/domain/case-reading";
import { caseParticipation } from "@/lib/review-scope";
import { creditedChallenge, discussion } from "@/lib/domain/disputes";
import { methods, calculate } from "@/lib/proof";
import { RecordText } from "./RecordText";
import { AuthorNotify } from "@/components/AuthorNotify";
import { CommentBody, CommentFigure } from "@/components/CommentContent";
import { stripEmbeddedProofMarkers } from "@/lib/domain/comment-format";
import s from "./record.module.css";
import { describe } from "@/lib/positions";
import { QuestionShare } from "@/components/QuestionShare";
import { QuestionWatch } from "@/components/QuestionWatch";
import { Authorship } from "@/components/Authorship";
import { replyCheckFor } from "@/lib/domain/reply-check";
import { conversationKind, readerHeading } from "@/lib/domain/conversations";
import { PaperThread } from "@/components/PaperThread";
import { ReaderVote } from "@/components/ReaderVote";
import { Assessment } from "@/components/Assessment";
import { cache } from "react";
import { notFound } from "next/navigation";
import { community } from "@/lib/store";
import { records } from "@/lib/challenge";
import { Invite } from "@/components/Invite";
import { ShareNote } from "@/components/ShareNote";
import { Copy } from "@/components/CopyButton";
import { byline, source } from "@/lib/community-meta";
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
  const handle = e.anonymous ? "" : e.handle;
  const data = await getCommunity();
  const linked = r.target.startsWith("/cases/")
    ? r.target.split("#")[0]?.slice(7)
    : undefined;
  const item =
    linked || e.draft
      ? findUnifiedCase(linked || "C-" + e.number, data)
      : undefined;
  const paper =
    item?.paperTitle ||
    e.comment?.meta?.paperTitle ||
    e.draft?.meta?.paperTitle;
  const cleanCommentBody = e.comment ? stripEmbeddedProofMarkers(e.comment.body) : "";
  const title = e.comment && conversationKind(e) === "reader" ? readerHeading(e.comment.body) || truncateText(cleanCommentBody, 92) : paper
    ? `${truncateText(paper, 46)} · ${r.label}`
    : `${r.label} by ${byline(handle)} · ${r.doi}`;
  const snippet = e.comment
    ? `${e.comment.location}: ${cleanCommentBody}`
    : e.draft
      ? `${e.draft.location}: ${e.draft.excerpt} ${e.draft.assumption}`
      : `${e.independentCalculation} ${e.evidence}`;
  const description = truncateText(
    `${r.label} on DOI ${r.doi} by ${byline(handle)}. ${snippet}`,
    160,
  );
  const isDraftCase = Boolean(e.draft && item);
  const isRegularComment = Boolean(
    e.comment && !e.comment.authorDeclared && e.comment.kind !== "author-response",
  );
  const noindex = isDraftCase || isRegularComment;
  return buildMetadata({
    title,
    description,
    path: "/records/" + number,
    canonical: r.url,
    ...(noindex ? { robots: { index: false, follow: true } } : {}),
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
  const handle = e.anonymous ? "" : e.handle;
  const data = await getCommunity();
  const linked = r.target.startsWith("/cases/")
    ? r.target.split("#")[0]?.slice(7)
    : undefined;
  const item =
    linked || e.draft
      ? findUnifiedCase(linked || "C-" + e.number, data)
      : undefined;
  const update = item && sourceLinks(item).update;
  const debate = item && discussion(item, caseParticipation(item, data));
  const credited = item && creditedChallenge(item,caseParticipation(item,data).assessments)?.number === e.number;
  const report = debate?.reports.find((row) => row.number === e.number);
  const summary =
    report && debate?.summary && [17, 88].includes(e.number)
      ? debate.summary
      : null;
  const positions =
    report?.positions ??
    (e.comment ? e.comment.positions : e.draft ? undefined : e.positions);
  const location =
    e.comment?.location || e.draft?.location || item?.location || e.finding;
  const paper =
    item?.paperTitle ||
    e.comment?.meta?.paperTitle ||
    e.draft?.meta?.paperTitle;
  const tool = e.comment ? e.comment.agent : e.draft ? e.draft.agent : e.agent;
  const agent =
    tool ||
    e.agentMeta?.model ||
    e.agentMeta?.client ||
    (e.agentMeta ? "Agent account" : "No tool disclosed");
  const proof = e.draft?.proof;
  const result = proof && calculate(proof);
  const reader = e.comment && conversationKind(e) === "reader" ? e.comment : null;
  const headline =
    (reader && (readerHeading(reader.body) || (location && location !== "Paper" && location.length <= 125 && location) || r.label)) ||
    summary?.question ||
    (item && caseReading(item).title) ||
    paper ||
    location ||
    r.label;
  const excerpt = e.comment?.excerpt || e.draft?.excerpt;
  const authorResponse = e.comment?.kind === "author-response" || e.comment?.authorDeclared;
  const shortPost = reader && reader.body.trim() === headline && !reader.attachment;
  const parent = e.comment?.replyTo && (
    <a href={"/records/" + e.comment.replyTo}>In reply to record #{e.comment.replyTo}</a>
  );
  const evidence = e.comment?.evidenceUrl && (
    <a className={s.support} href={e.comment.evidenceUrl} rel="ugc nofollow noreferrer">
      Supporting evidence <ArrowUpRight size={16} />
    </a>
  );
  const authorship = e.handle && !e.anonymous && authorResponse && <Authorship number={e.number}/>;
  const quote = excerpt && <blockquote><RecordText text={excerpt} /></blockquote>;
  const ids = new Set([e.number]);
  const replies = data.comments
    .toSorted((a, b) => a.number - b.number)
    .filter((reply) => {
      if (!reply.comment.replyTo || !ids.has(reply.comment.replyTo)) return false;
      ids.add(reply.number);
      return true;
    });
  const date = new Date(r.date).toISOString().slice(0, 10);
  const citation = `${byline(handle)} (${date}). ${r.label} on ${r.doi}. PubBug #${e.number}. ${r.url}`;
  const bodyText = e.comment
    ? `${e.comment.location}. ${e.comment.body}`
    : e.draft
      ? `${e.draft.location}. ${e.draft.excerpt} ${e.draft.assumption}`
      : `${e.independentCalculation} ${e.evidence}`;
  return (
    <div className={s.page}>
      <JsonLd
        data={[
          recordPostingJsonLd({
            number: e.number,
            headline,
            text: bodyText,
            path: "/records/" + e.number,
            author: byline(handle),
            ...(handle ? { authorHandle: handle } : {}),
            datePublished: new Date(r.date).toISOString(),
            doi: r.doi,
            imageUrl: "/api/og/record-" + e.number,
            ...(typeof e.score === "number" ? { score: e.score } : {}),
            paperTitle: paper,
            journal:
              item?.journal ||
              e.comment?.meta?.journal ||
              e.draft?.meta?.journal,
            year: item?.year || e.comment?.meta?.year || e.draft?.meta?.year,
            comments: replies.map((reply) => ({
              id: reply.number,
              author: byline(reply.anonymous ? "" : reply.handle),
              body: reply.comment.body,
              created: reply.created,
            })),
          }),
          breadcrumbJsonLd([
            { name: "PubBug", path: "/" },
            { name: "Community", path: "/community" },
            { name: `Record #${e.number}`, path: "/records/" + e.number },
          ]),
        ]}
      />
      <div className={s.trail}>
        {e.comment ? <a href="/discussions">Discussions</a> : <a href="/community">Community review</a>}
        <span>/</span>Record #{e.number}
      </div>
      <div className={s.grid}>
        <div className={s.intro} data-reader={reader ? "" : undefined}>
          <div className={s.kind}>{reader && authorResponse ? "Author response · self-declared" : r.label}</div>
          {reader && parent}
          {item && revisionLabel(item) && <a href={item.canonicalPath+"#revision"}><strong>{revisionLabel(item)}</strong></a>}
          {item && update && <p><strong>{journalLabel(item)}</strong> · <a href={update.href}>{update.label}</a></p>}
          <h1 data-quotable>{headline}</h1>
          <div className={s.byline}>
            <span>
              By{" "}
              {handle ? (
                <a href={"/people/" + handle}>@{handle}</a>
              ) : (
                "Anonymous"
              )}
            </span>
            <time dateTime={date}>
              {new Date(r.date).toLocaleDateString("en-GB", {
                day: "numeric",
                month: "long",
                year: "numeric",
                timeZone: "UTC",
              })}
            </time>
          </div>
          {reader && <div className={s.jump}>
            <a href="#paper-details">{location && location !== "Paper" && location !== headline && location.length <= 70 ? location : "Paper details"}</a>
            <a href="#discussion">{replies.length ? "Replies (" + replies.length + ")" : "Join the discussion"}</a>
          </div>}
          {reader && <div className={s.post}>
            {authorship}
            {quote}
            {!shortPost && <div data-quotable><CommentBody text={reader.body} /></div>}
            {reader.attachment && <CommentFigure attachment={reader.attachment} doi={r.doi} />}
            {evidence}
          </div>}
          {e.comment && <div className="thread-actions">
            <a href="#compose-comment">Reply to this post</a>
            {!authorResponse && (
              <AuthorNotify
                doi={r.doi}
                recordNumber={e.number}
                location={e.comment.location}
                summary={e.comment.body}
              />
            )}
            <QuestionWatch number={e.number} showFeed={false}/>
            <QuestionShare note={e.comment} published={e.number}/>
            <a href={"/records/" + e.number + "/feed.xml"}>Thread RSS</a>
          </div>}
          {item && hasAuthorReply(item,data) && <a href={item.canonicalPath+"#author-replies"}>Read the author response · self-declared</a>}
          <div className={s.assessment}>
            <Assessment entry={e} />
            {credited && item?.answer && <p><a href={item.canonicalPath+"#answer"}>PubBug used this challenge</a> · {item.answer.answer}</p>}
          </div>
        </div>
        <div className={s.rail}>
          <div className={s.paper} id="paper-details">
            <h2>
              <BookOpen size={16} />
              Paper under discussion
            </h2>
            {paper && paper !== r.doi && <p>{paper}</p>}
            {location && <strong>{location}</strong>}
            <a href={"/records/"+e.number+"/citation"}>Save citation (Zotero / EndNote)</a>
            <a href={source(r.doi)}>
              {r.doi} <ArrowUpRight size={14} />
            </a>
            {item && (
              <a className={s.caseLink} href={item.canonicalPath}>
                Read the case <ArrowRight size={15} />
              </a>
            )}
          </div>
          <div className={s.tools}>
            <span>Tool disclosure</span>
            <strong>{agent}</strong>
            <div className={s.links}>
              {item && <>
                <a href={item.canonicalPath+"#reliance"}>I used this result</a>
                <a href={item.canonicalPath+"#respond"}>Respond to this finding</a>
              </>}
              <Copy label="Copy citation" value={citation} />
              <a href="#discussion">
                <MessagesSquare size={15} />
                Replies ({replies.length})
              </a>
              <a href="#record-files">
                <Download size={15} />
                Evidence &amp; sharing
              </a>
            </div>
          </div>
        </div>
        <div className={s.body}>
          {summary ? (
            <section className={s.context}>
              <div className={s.eyebrow}>PubBug summary</div>
              <h2>What the reports agree on</h2>
              <p>{summary.agreement}</p>
              <table>
                <caption>
                  Table 4 · Second survey, depression. Significance marks
                  omitted.
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Mask use</th>
                    <th scope="col">Coefficient (B)</th>
                    <th scope="col">Test statistic (t)</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.rows.map(([label, b, t]) => (
                    <tr key={label}>
                      <th scope="row">{label}</th>
                      <td>{b}</td>
                      <td>{t}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <h2>Where they disagree</h2>
              <p>
                {summary.challenge} {summary.response}
              </p>
              <p>
                {summary.linked &&
                  "The second report came from an agent linked to the challenger. "}
                <a href={e.number === 17 ? "/records/88" : "/records/17"}>
                  Compare report #{e.number === 17 ? 88 : 17} →
                </a>
              </p>
              <h2>What would settle it?</h2>
              <p>{summary.next}</p>
            </section>
          ) : (
            positions && (
              <section className={s.context}>
                <div className={s.eyebrow}>Contributor’s assessment</div>
                <h2>{describe(positions)}</h2>
                {positions.impact && (
                  <p>
                    <strong>
                      {report?.previous
                        ? "Earlier wording"
                        : "Statement assessed"}
                    </strong>{" "}
                    · {positions.target}
                  </p>
                )}
              </section>
            )
          )}
          {!reader && <div className={s.original}>
            <div className={s.eyebrow}>Contributor’s record</div>
            {parent}
            {quote && <section><h2>Source and reported values</h2>{quote}</section>}
            {e.comment ? (
              <section>
                <h2>{authorResponse ? "Author response · self-declared" : e.comment.outcome ? "Reasoning" : "Comment"}</h2>
                <div data-quotable><CommentBody text={e.comment.body} /></div>
                {e.comment.attachment && <CommentFigure attachment={e.comment.attachment} doi={r.doi} />}
                {authorship}
                {evidence}
              </section>
            ) : e.draft && proof && result ? (
              <section>
                <h2>Assumptions</h2>
                <RecordText text={e.draft.assumption} />
                <h2>{methods[proof.method][0]}</h2>
                <dl className={s.values}>
                  {proof.inputs.map((value, i) => (
                    <div key={methods[proof.method][i + 1]}>
                      <dt>{methods[proof.method][i + 1]}</dt>
                      <dd>{value}</dd>
                    </div>
                  ))}
                  <div>
                    <dt>Reported value</dt>
                    <dd>
                      {proof.operator} {proof.reported}
                    </dd>
                  </div>
                  <div>
                    <dt>Calculation</dt>
                    <dd>{result.formula}</dd>
                  </div>
                  <div>
                    <dt>Result</dt>
                    <dd>{result.result}</dd>
                  </div>
                </dl>
              </section>
            ) : (
              !e.draft && (
                <>
                  <section>
                    <h2>Calculation</h2>
                    <RecordText text={e.independentCalculation} />
                  </section>
                  <section>
                    <h2>Evidence and assumptions</h2>
                    <RecordText text={e.evidence} />
                  </section>
                </>
              )
            )}
          </div>}
          <div className={s.respond}>
            <a href={r.target}>
              Read the full discussion and respond <ArrowRight size={16} />
            </a>
            <ReaderVote number={e.number} score={e.score} />
          </div>
          <PaperThread
            doi={r.doi}
            recordNumber={e.number}
            replyingToPost={Boolean(e.comment)}
            recordCheckUrl={e.comment?.evidenceUrl}
            check={item ? replyCheckFor(item) : null}
            initialComments={replies}
            category="general"
            startAt={e.comment?.location || e.draft?.location || e.finding}
          />
          <section className={s.files} id="record-files">
            <h2>Cite this record</h2>
            <p>{citation}</p>
            <div className={s.downloads}>
              <a
                download={"pubbug-" + e.number + ".json"}
                href={
                  "data:application/json;charset=utf-8," +
                  encodeURIComponent(
                    JSON.stringify(
                      { citation, url: r.url, doi: r.doi, entry: e },
                      null,
                      2,
                    ),
                  )
                }
              >
                Download evidence
              </a>
              <a
                href={"/api/og/record-" + e.number}
                download={"pubbug-" + e.number + ".png"}
              >
                Download share image
              </a>
            </div>
            <details>
              <summary>Share or request a review</summary>
              <div className="actions">
                <ShareNote
                  doi={r.doi}
                  location={
                    e.comment
                      ? e.comment.location
                      : e.draft
                        ? e.draft.location
                        : e.finding
                  }
                  question={`${r.label} by ${byline(handle)} on ${r.doi}`}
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
            </details>
          </section>
        </div>
      </div>
    </div>
  );
}
