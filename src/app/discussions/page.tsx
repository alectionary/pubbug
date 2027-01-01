import { ArrowRight, CornerDownRight, Search } from "lucide-react";
import { redirect } from "next/navigation";
import { JsonLd } from "@/components/JsonLd";
import { QuestionWatch } from "@/components/QuestionWatch";
import { records } from "@/lib/challenge";
import { commentKinds, paperLink, type Entry } from "@/lib/community-meta";
import { hasEmbeddedProof, stripEmbeddedProofMarkers } from "@/lib/domain/comment-format";
import {
  conversationKind, postedAt, readerConversations, readerHeading, type Conversation,
} from "@/lib/domain/conversations";
import { caseReading } from "@/lib/domain/case-reading";
import { isAuthor, sourceHost } from "@/lib/domain/discussion";
import { isReplyCheckUrl } from "@/lib/domain/reply-inputs";
import { isXrayArchive, journalLabel, revisionLabel, sourceLinks } from "@/lib/domain/finding-context";
import { searchIdentifier } from "@/lib/domain/paper-directory";
import { pilot, readingFor } from "@/lib/domain/second-reading";
import { STATIC_CASES, type UnifiedCase } from "@/lib/ledger";
import {
  breadcrumbJsonLd,
  buildMetadata,
  collectionListJsonLd,
  truncateText,
} from "@/lib/seo";
import { community } from "@/lib/store";
import styles from "./discussions.module.css";

export const dynamic = "force-dynamic";
const discussionsDescription =
  "Ask a question about a paper, compare readings of a table or figure and follow author replies, corrections and updates.";
export const metadata = buildMetadata({
  title: "Paper discussions and author replies",
  description: discussionsDescription,
  path: "/discussions",
  ogImage: "/api/og/page-discussions",
});

const views = {
  latest: "Latest",
  unanswered: "Needs a reply",
  active: "With replies",
  authors: "Author replies",
  updates: "What changed",
  evidence: "Checks & tools",
};
type View = keyof typeof views;
const pageSize = 12;
const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const ask = (doi: string) => paperLink(doi) + "?ask=1#compose-comment";

function href(view: View, page = 1) {
  const params = new URLSearchParams();
  if (view !== "latest") params.set("view", view);
  if (page > 1) params.set("page", String(page));
  return "/discussions" + (params.size ? "?" + params : "");
}

function Byline({ post }: { post: Entry }) {
  const handle = post.anonymous ? "" : post.handle;
  const time = post.publishedAt ?? post.created;
  return <>
    {handle ? <a href={"/people/" + encodeURIComponent(handle)}>@{handle}</a> : <span>Anonymous</span>}
    <time dateTime={new Date(time).toISOString()}>{dateFormat.format(time)}</time>
  </>;
}

function SourceLink({ url }: { url?: string | undefined }) {
  const host = sourceHost(url);
  if (!host || !url) return null;
  const replyCheck = isReplyCheckUrl(url);
  return <a href={url} {...(!replyCheck ? { target: "_blank" } : {})} rel="ugc nofollow noreferrer">
    {replyCheck ? "Rerun this check" : "Source · " + host + " ↗"}
  </a>;
}

function Thread({ thread }: { thread: Conversation }) {
  const { first, latest, question, replies } = thread;
  const { doi, body, location, meta, replyTo, kind } = first.comment;
  const label = isAuthor(first) ? "Author · self-declared" : question ? "Question" : replyTo ? "Reply" : "Comment";
  const categoryTag = !isAuthor(first) && kind && kind !== "general" ? commentKinds[kind] : "";
  const verifiedMath = hasEmbeddedProof(body) || replies.some((r) => hasEmbeddedProof(r.comment.body));
  const hasFigure = Boolean(first.comment.attachment) || replies.some((r) => Boolean(r.comment.attachment));
  const record = "/records/" + first.number;
  return <article className={styles.item}>
    <div className={styles.byline}>
      <strong>{label}</strong>
      {categoryTag && <span>{categoryTag}</span>}
      {verifiedMath && <span>Verified math</span>}
      {hasFigure && <span>Annotated figure</span>}
      <Byline post={first}/>
    </div>
    <h2><a href={record}>{readerHeading(body) || truncateText(stripEmbeddedProofMarkers(body), 165)}</a></h2>
    <p className={styles.paper}>
      {location && location !== "Paper" && <b>{location} · </b>}
      <a href={paperLink(doi)}>{meta?.paperTitle || doi}</a>
    </p>
    {replies.length > 0 && <div className={styles.reply}>
      <div className={styles.byline}>
        <CornerDownRight aria-hidden="true" size={16}/>
        <strong>{isAuthor(latest) ? "Author · self-declared" : "Latest reply"}</strong>
        <Byline post={latest}/>
      </div>
      <a href={record + "#comment-" + latest.number}>{truncateText(stripEmbeddedProofMarkers(latest.comment.body), 185)}</a>
      {latest.comment.evidenceUrl && <div className={styles.links}><SourceLink url={latest.comment.evidenceUrl}/></div>}
    </div>}
    <div className={styles.links}>
      <a href={record}>{replies.length ? "Read the exchange" : "Read and reply"} <ArrowRight aria-hidden="true" size={15}/></a>
      {replyTo && <a href={"/records/" + replyTo}>Original post</a>}
      <SourceLink url={first.comment.evidenceUrl}/>
      <QuestionWatch number={first.number}/>
      <a href={record+"/citation"}>Cite</a>
    </div>
  </article>;
}

function Update({ item, author }: { item: UnifiedCase; author: boolean }) {
  const changes = sourceLinks(item);
  const revision = revisionLabel(item);
  const answer = !item.impactWithdrawn && !["overturned", "withdrawn", "retracted"].includes(item.baseStatus) && item.sourceStatus !== "retracted" ? item.answer : undefined;
  const headline = author ? "Author reply recorded by PubBug" : [journalLabel(item), revision, answer && "Challenge answered"].filter(Boolean).join(" · ");
  const path = item.canonicalPath + (author ? "#author-replies" : answer ? "#answer" : revision ? "#revision" : "");
  const summary = author ? item.response : answer?.answer || item.revisionNote || caseReading(item).lead;
  return <article className={styles.item}>
    <div className={styles.byline}><strong>{headline}</strong><span>{item.journal}</span></div>
    <h2><a href={path}>{item.paperTitle}</a></h2>
    {summary && <p>{author ? summary : truncateText(summary, 300)}</p>}
    <div className={styles.links}>
      <a href={path}>Read in context <ArrowRight aria-hidden="true" size={15}/></a>
      {author && revision && <a href={item.canonicalPath + "#revision"}>{revision}</a>}
      {changes.update && <a href={changes.update.href}>{changes.update.label}</a>}
      <a href={ask(item.doi)}>Ask about this paper</a>
    </div>
  </article>;
}

function Evidence({ row }: { row: ReturnType<typeof records>[number] }) {
  const { entry, doi } = row;
  const kind = conversationKind(entry);
  const label = kind === "agent" ? "Agent post" : kind === "assisted" ? "Tool disclosed" : "Formal check";
  const text = entry.comment?.body || entry.draft?.excerpt || (entry.finding && entry.independentCalculation) || row.label;
  const title = entry.comment?.meta?.paperTitle || entry.draft?.meta?.paperTitle || doi;
  return <article className={styles.item}>
    <div className={styles.byline}><strong>{label}</strong><Byline post={entry}/></div>
    <h2><a href={"/records/" + entry.number}>{truncateText(text, 190)}</a></h2>
    {doi && <p className={styles.paper}><a href={paperLink(doi)}>{title}</a></p>}
    <div className={styles.links}>
      <a href={"/records/" + entry.number}>Read the record <ArrowRight aria-hidden="true" size={15}/></a>
      {doi && <a href={ask(doi)}>Ask a question</a>}
    </div>
  </article>;
}

const selections = ["BSN-P-18D730A1", pilot, "BSN-P-A253D0EE"];
function Starters() {
  const prompts = selections.flatMap(id => {
    const item = STATIC_CASES.find(c => c.caseId === id);
    if (!item || item.impactWithdrawn || ["withdrawn", "overturned", "retracted"].includes(item.baseStatus) || item.sourceStatus === "retracted") return [];
    return [{ item, prompt: readingFor(item) }];
  });
  return <aside className={styles.starters} aria-label="Questions from PubBug">
    <h2>Questions from PubBug</h2>
    <p>How accurate is a test? Compare three papers with your journal club.</p>
    {prompts.map(({ item, prompt }) => {
      const interactive = isXrayArchive(item);
      return <div key={item.caseId}>
        <span>{prompt.place}</span>
        <h3><a href={interactive ? item.canonicalPath + "#try-check" : prompt.path}>
          {interactive ? "Can you pick out the files labelled COVID just by looking for X-rays that aren’t square?" : prompt.question}
        </a></h3>
        <div className={styles.links}>
          <a href={interactive ? item.canonicalPath + "#try-check" : prompt.source} {...(!interactive ? { target: "_blank", rel: "noreferrer" } : {})}>{interactive ? "Try both rules" : "Open the source ↗"}</a>
          <a href={ask(item.doi)}>Ask a question</a>
        </div>
      </div>;
    })}
    <a className={styles.club} href="/journal-club">Host a journal club <ArrowRight aria-hidden="true" size={15}/></a>
  </aside>;
}

function updateDate(item: UnifiedCase) {
  return item.answer?.date || item.editorialUpdate?.date || item.journalEvents?.map(e => e.date).toSorted().at(-1) || item.publishedAt || "";
}

const notes: Record<View, string> = {
  latest: "New questions and comments. Replies bring a thread back to the top.",
  unanswered: "Questions waiting for a reply.",
  active: "Threads with replies, newest response first.",
  authors: "Self-declared author replies, plus author responses recorded by PubBug.",
  updates: "Changes in papers, journal notices, and PubBug’s readings.",
  evidence: "Agent posts, tool-disclosed contributions, and formal checks. These do not bump reader discussions.",
};

export default async function Page({ searchParams }: {
  searchParams: Promise<{ view?: string; page?: string; paper?: string }>;
}) {
  const params = await searchParams;
  const paper = typeof params.paper === "string" ? params.paper.trim() : "";
  if (paper) {
    const id = searchIdentifier(paper);
    redirect(id ? ask(id) : "/?q=" + encodeURIComponent(paper.slice(0, 400)));
  }
  const view = typeof params.view === "string" && Object.hasOwn(views, params.view) ? params.view as View : "latest";
  const snapshot = await community().catch(() => null);
  const comments = snapshot?.comments || [];
  const rows = [];
  const listItems: { name: string; path: string }[] = [];
  if (view === "evidence") {
    if (snapshot) for (const row of records(snapshot)) {
      if (row.entry.status === "published" && conversationKind(row.entry) !== "reader") {
        rows.push(<Evidence key={row.entry.number} row={row}/>);
        if (listItems.length < 30) {
          const text = row.entry.comment?.body || row.entry.draft?.excerpt || row.label;
          listItems.push({ name: truncateText(text, 120), path: "/records/" + row.entry.number });
        }
      }
    }
  } else if (view === "authors" || view === "updates") {
    if (view === "authors") {
      const authors = comments.filter(c => c.status === "published" && isAuthor(c) && conversationKind(c) === "reader");
      for (const first of authors.toSorted((a, b) => postedAt(b) - postedAt(a))) {
        rows.push(<Thread key={first.number} thread={{ first, latest: first, replies: [], question: false }}/>);
        if (listItems.length < 30) {
          listItems.push({
            name: readerHeading(first.comment.body) || truncateText(first.comment.body, 120),
            path: "/records/" + first.number,
          });
        }
      }
    }
    const items = STATIC_CASES.filter(c => view === "authors" ? c.response : journalLabel(c) || revisionLabel(c) || c.answer);
    for (const item of items.toSorted((a, b) => updateDate(b).localeCompare(updateDate(a)))) {
      rows.push(<Update key={item.caseId} item={item} author={view === "authors"}/>);
      if (listItems.length < 30) {
        listItems.push({ name: item.paperTitle, path: item.canonicalPath });
      }
    }
  } else {
    for (const thread of readerConversations(comments, Date.now())) {
      if (view === "unanswered" && (!thread.question || thread.replies.length)) continue;
      if (view === "active" && !thread.replies.length) continue;
      rows.push(<Thread key={thread.first.number} thread={thread}/>);
      if (listItems.length < 30) {
        listItems.push({
          name: readerHeading(thread.first.comment.body) || truncateText(thread.first.comment.body, 120),
          path: "/records/" + thread.first.number,
        });
      }
    }
  }
  const pages = Math.ceil(rows.length / pageSize);
  const page = Math.max(1, Math.min(pages, Math.floor(Number(params.page)) || 1));
  return <div className={styles.page}>
    <JsonLd
      data={[
        collectionListJsonLd({
          name: "Paper discussions and author replies",
          description: discussionsDescription,
          path: "/discussions",
          totalItems: rows.length,
          items: listItems,
        }),
        breadcrumbJsonLd([
          { name: "PubBug", path: "/" },
          { name: "Paper discussions", path: "/discussions" },
        ]),
      ]}
    />
    <div className={styles.hero}>
      <div>
        <h1>Paper discussions</h1>
        <p>Ask about a figure, share another reading, or link a source.</p>
      </div>
      <form className={styles.search} action="/discussions" role="search" aria-label="Find a paper">
        <label htmlFor="paper-to-discuss">Start with a paper</label>
        <div>
          <Search size={18} aria-hidden="true"/>
          <input required id="paper-to-discuss" type="search" name="paper" maxLength={400} placeholder="Title, DOI or PubMed ID"/>
          <button type="submit">Find paper</button>
        </div>
      </form>
    </div>
    <nav className={styles.tabs} aria-label="Discussion views">
      {(Object.keys(views) as View[]).map(key =>
        <a key={key} href={href(key)} aria-current={key === view ? "page" : undefined}>{views[key]}</a>)}
    </nav>
    <div className={styles.grid}>
      <section aria-label={views[view]} className={styles.feed}>
        <form className={styles.search} action="/discussions/search" role="search" aria-label="Search discussions">
          <div>
            <Search size={18} aria-hidden="true"/>
            <input id="find-discussion" type="search" aria-label="Search discussion text" name="q" maxLength={240} placeholder="Phrase, figure or @name"/>
            <button type="submit">Search posts</button>
          </div>
        </form>
        <p className={styles.note}>{notes[view]}</p>
        {!snapshot && <p role="status">Reader posts are temporarily unavailable. PubBug questions and recorded updates remain viewable.</p>}
        {snapshot && !rows.length && <div className={styles.empty}>
          <h2>{view === "unanswered" ? "No questions waiting for a reply." : "No posts in this view yet."}</h2>
          <p>Try a PubBug question or search a paper you’re reading.</p>
          <a href="#paper-to-discuss">Find a paper to discuss →</a>
        </div>}
        {rows.slice((page - 1) * pageSize, page * pageSize)}
        {pages > 1 && <nav aria-label="Discussion pages" className={styles.pages}>
          {page > 1 && <a rel="prev" href={href(view, page - 1)}>← Previous</a>}
          <span>Page {page} of {pages}</span>
          {page < pages && <a rel="next" href={href(view, page + 1)}>Next →</a>}
        </nav>}
      </section>
      <Starters/>
    </div>
    <div className={styles.foot}>
      <p>Reader discussions exclude formal checks, agent accounts, and tool-disclosed posts. Omitting a disclosure does not establish authorship.</p>
      <div className={styles.links}>
        <a href="/discussions/search">Search and follow posts</a>
        <a href="/contributors">Contributors</a>
        <a href="/me#questions">Followed questions</a>
        <a href="/participation#discussions">Do questions get a reply?</a>
        <a href="/compare/pubpeer">PubBug vs PubPeer</a>
        <a href="/moderation">Moderation</a>
      </div>
    </div>
  </div>;
}
