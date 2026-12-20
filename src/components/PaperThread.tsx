"use client";
import { describe } from "@/lib/positions";
import { useEffect, useMemo, useRef, useState } from "react";
import { commentDraftKeys } from "@/lib/domain/comment-drafts";
import { CornerDownRight } from "lucide-react";
import { useRouter } from "next/navigation";
import { ReaderVote } from "./ReaderVote";
import { Account, api } from "./Account";
import { Copy } from "./Submit";
import { Assessment } from "./Assessment";
import { byline, contributionLabels, commentKinds, type CommentKind, type publicData } from "@/lib/community";
import { readWatches, samePaper, storeWatches, watchKey } from "@/lib/watchlist";
import "./discussion.css";

type PublishedComment = ReturnType<typeof publicData>["comments"][number];
type Thread = {
  introduction?: React.ReactNode;
  scope?: { caseId: string; claimRevisionHash: string | undefined };
  doi: string;
  recordNumber?: number;
  startAt?: string | undefined;
  category?: CommentKind | undefined;
  initialComments: PublishedComment[];
};

function Composer({ thread, parent, cancel, posted }: {
  thread: Thread;
  parent?: PublishedComment;
  cancel?: () => void;
  posted: (item: PublishedComment) => void;
}) {
  const { doi, scope, recordNumber } = thread;
  const start = (parent?.comment.location || thread.startAt || "").slice(0,120);
  const target = parent?.number ?? recordNumber;
  const keys = useMemo(() => commentDraftKeys(doi,scope?.caseId,scope?.claimRevisionHash,recordNumber,parent?.number),
    [doi,scope?.caseId,scope?.claimRevisionHash,recordNumber,parent?.number]);
  const key = keys[0];
  const empty = { contribution: "" as keyof typeof contributionLabels | "", body: "", location: start, excerpt: "", evidenceUrl: "", agent: "", kind: thread.category || "general" as CommentKind };
  const [draft, setDraft] = useState(empty);
  const [busy, setBusy] = useState(false);
  const [details, expand] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const { contribution, body, location, excerpt, evidenceUrl, agent, kind } = draft;

  useEffect(() => {
    if (parent || window.location.hash === "#compose-comment") input.current?.focus();
    const timer = setTimeout(() => {
    try {
      for (const storage of keys) {
        const raw = sessionStorage.getItem(storage);
        if (!raw) continue;
        const saved = JSON.parse(raw);
        if (storage !== key && saved?.doi?.toLowerCase() !== doi.toLowerCase()) continue;
        if (storage !== key && (saved.caseId !== scope?.caseId || saved.claimRevisionHash !== scope?.claimRevisionHash)) continue;
        const restored = {
          contribution: Object.hasOwn(contributionLabels,saved.contribution) ? saved.contribution : "",
          body: saved.body || "", location: saved.location || start, excerpt: saved.excerpt || "",
          evidenceUrl: saved.evidenceUrl || "", agent: saved.agent || "",
          kind: saved.authorDeclared ? "author-response" : Object.hasOwn(commentKinds, saved.kind) ? saved.kind : "general"
        };
        setDraft(restored);
        expand(Boolean(restored.contribution || restored.excerpt || restored.evidenceUrl || restored.agent || restored.location !== start || restored.kind === "author-response"));
        if (storage !== key) {
          sessionStorage.setItem(key, JSON.stringify(restored));
          sessionStorage.removeItem(storage);
        }
        break;
      }
    } catch {}
    }, 0);
    return () => clearTimeout(timer);
  }, [keys, key, doi, parent, start, scope?.caseId, scope?.claimRevisionHash]);

  function edit(patch: Partial<typeof empty>) {
    const next = { ...draft, ...patch };
    setDraft(next);
    try {
      if (!next.contribution && !next.body && !next.excerpt && !next.agent && !next.evidenceUrl && next.location === start) sessionStorage.removeItem(key);
      else sessionStorage.setItem(key, JSON.stringify(next));
    } catch {}
  }

  useEffect(()=>{
    if(parent) return;
    function select(event:Event) {
      const mode=(event as CustomEvent).detail;
      if(!["Explain","Appeal","Author response"].includes(mode)) return;
      setDraft(old=>({...old,kind:mode==="Author response"?"author-response":"general",contribution:mode==="Explain"?"explanation":"",body:mode==="Appeal" && !old.body.startsWith("Appeal request") ? "Appeal request — "+old.body : old.body}));
      expand(true);
      input.current?.focus();
    }
    window.addEventListener("pubbug-review",select);
    return ()=>window.removeEventListener("pubbug-review",select);
  },[parent]);

  const comment = {
    ...scope,
    ...(contribution ? {contribution} : {}),
    doi, kind, body: body.trim(), location: location.trim() || start || "Paper",
    excerpt: excerpt.trim(), agent: agent.trim(),
    ...(target ? {replyTo: target} : {}),
    ...(evidenceUrl.trim() ? {evidenceUrl: evidenceUrl.trim()} : {}),
    ...(kind === "author-response" ? {authorDeclared: true} : {})
  };
  const label = parent ? "Post reply" : "Comment";
  return (
    <div className="thread-editor" id={parent ? "reply-" + parent.number : "compose-comment"}>
      {(scope || recordNumber) && (!parent || parent.comment.contribution === "explanation") && kind !== "author-response" && (
        <label>Contribution
          <select aria-label="Contribution" value={contribution} onChange={event => {
            const choice = event.target.value as typeof contribution;
            edit({contribution:choice});
            if (choice) expand(true);
          }}>
            <option value="">Comment</option>
            {Object.entries(contributionLabels).filter(([id]) => Boolean(parent) === (id === "supports" || id === "against"))
              .map(([id,caption]) => <option key={id} value={id}>{caption}</option>)}
          </select>
        </label>
      )}
      <textarea ref={input} rows={body || parent ? 3 : 1} disabled={busy} maxLength={2000}
        aria-label={parent ? "Reply to " + byline(parent.handle) : "Add a comment"}
        placeholder={parent ? "Write a reply…" : "Add a comment…"}
        value={body} onChange={event => edit({ body: event.target.value })} />
      <div className="thread-options">
        {!parent && kind !== "author-response" && <button type="button" onClick={()=>{edit({kind:"author-response",contribution:""});expand(true);input.current?.focus();}}>Respond as an author</button>}
        <button type="button" aria-expanded={details} onClick={() => expand(!details)}>{details ? "Hide details" : "Add source or details"}</button>
        {cancel && <button type="button" disabled={busy} onClick={cancel}>Cancel</button>}
        {body.length > 1800 && <small>{2000 - body.length} left</small>}
      </div>
      {details && <fieldset disabled={busy}>
        <label>Paper location<input maxLength={120} placeholder="Table, figure or page" value={location} onChange={e => edit({ location: e.target.value })}/></label>
        <label>Source link<input type="url" maxLength={300} placeholder="https://" value={evidenceUrl} onChange={e => edit({ evidenceUrl: e.target.value })}/></label>
        <label>Quote or figure note<textarea rows={2} maxLength={500} value={excerpt} onChange={e => edit({ excerpt: e.target.value })}/></label>
        <label>Comment type<select value={kind} onChange={e => edit({ kind: e.target.value as CommentKind, ...(e.target.value === "author-response" ? {contribution:"" as const} : {}) })}>
          {Object.entries(commentKinds).map(([id,name]) => <option key={id} value={id}>{name}</option>)}
        </select></label>
        <label>Tool used, if any<input maxLength={60} value={agent} onChange={e => edit({agent:e.target.value})}/></label>
      </fieldset>}
      {kind === "author-response" && <p>You’re posting as a self-declared author. Identify the disputed result, explain what changes and link to a public correction or replacement file. Keep confidential data private.</p>}
      {comment.body && (comment.location.length < 2 ? <p role="alert">Use at least two characters for the location or clear it.</p> :
        <Account body={{comment}} quick={{ label, pending: setBusy, posted: (number, handle) => {
          try { sessionStorage.removeItem(key); } catch {}
          setDraft(empty);
          expand(false);
          posted({number, handle, comment, created: Date.now(), status: "published", score: 0, reviewLabel: "Open · Unverified"});
        }}} />)}
    </div>
  );
}

export function PaperThread(thread: Thread) {
  const router = useRouter();
  const [added, setAdded] = useState<PublishedComment[]>([]);
  const [reply, setReply] = useState<number>();
  const [order, sort] = useState("Newest");
  const [folded, fold] = useState<number[]>([]);
  const [authors, showAuthors] = useState(false);
  const [watching, setWatching] = useState(false);
  const [watchHandle, setWatchHandle] = useState("");
  const [watchTitle, setWatchTitle] = useState("");
  const saved = new Set(thread.initialComments.map(c => c.number));
  const comments = [...thread.initialComments, ...added.filter(c => !saved.has(c.number))];
  useEffect(() => {
    if (!thread.doi) return;
    const sync = () => setWatching(readWatches().some(x => samePaper(x.doi, thread.doi)));
    sync();
    window.addEventListener("storage", sync);
    window.addEventListener(watchKey, sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener(watchKey, sync);
    };
  }, [thread.doi]);
  function toggleWatch() {
    if (!thread.doi) return;
    const title = watchTitle || thread.doi;
    if (watching) {
      try {
        storeWatches(readWatches().filter(x => !samePaper(x.doi, thread.doi)));
      } catch {}
      setWatching(false);
      if (watchHandle) {
        void api({ op: "unwatch", as: watchHandle, doi: thread.doi }).catch(() => {});
      }
    } else {
      try {
        const list = readWatches();
        if (!list.some(x => samePaper(x.doi, thread.doi))) {
          storeWatches([{ doi: thread.doi, title, created: Date.now() }, ...list]);
        }
      } catch {}
      setWatching(true);
      if (watchHandle) {
        void api({ op: "watch", as: watchHandle, doi: thread.doi, title }).catch(() => {});
      }
    }
  }
  const author = (c: PublishedComment) => c.comment.kind === "author-response" || c.comment.authorDeclared;
  const visible = authors ? comments.filter(author) : comments;
  const ids = new Set(visible.map(c => c.number));
  const children = new Map<number, PublishedComment[]>();
  const roots: PublishedComment[] = [];
  for (const item of visible.toSorted((a,b) => a.number - b.number)) {
    const parent = item.comment.replyTo;
    if (parent && parent < item.number && ids.has(parent)) {
      const list = children.get(parent) ?? [];
      list.push(item);
      children.set(parent,list);
    } else roots.push(item);
  }
  function posted(item: PublishedComment) {
    if (thread.doi) {
      const title = item.comment.meta?.paperTitle || thread.doi;
      try {
        const list = readWatches();
        if (!list.some(x => samePaper(x.doi, thread.doi))) {
          storeWatches([{ doi: thread.doi, title, created: Date.now() }, ...list]);
        }
        setWatching(true);
      } catch {}
      setWatchTitle(title);
      if (item.handle) {
        setWatchHandle(item.handle);
        void api({ op: "watch", as: item.handle, doi: thread.doi, title }).catch(() => {});
      }
    }
    setAdded(prev => [...prev,item]);
    setReply(undefined);
    showAuthors(false);
    router.refresh();
    requestAnimationFrame(() => document.getElementById("comment-" + item.number)?.focus());
  }
  function render(item: PublishedComment, depth = 0) {
    const {comment, number} = item;
    const replies = children.get(number) || [];
    const hidden = folded.includes(number);
    return <div key={number} className={depth > 0 && depth < 5 ? "thread-child" : "thread-root"}>
      <article id={"comment-" + number} tabIndex={-1} className="thread-post">
        <div className="thread-meta">
          {item.handle ? <a href={"/people/" + item.handle}>@{item.handle}</a> : <strong>Anonymous</strong>}
          {author(item) && <b>Author · self-declared</b>}
          <a href={"/records/" + number}><time dateTime={new Date(item.created).toISOString()}>{new Date(item.created).toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"})}</time></a>
          {!thread.scope && !thread.recordNumber && comment.caseId && <a href={"#" + comment.caseId}>View case</a>}
          {depth >= 5 && <a href={"#comment-" + comment.replyTo}>Parent</a>}
        </div>
        {comment.location !== "Paper" && comment.location !== thread.startAt && <small>{comment.location}</small>}
        {comment.excerpt && <blockquote>{comment.excerpt}</blockquote>}
        {comment.contribution && <b>{comment.contribution === "explanation" ? "Proposed explanation" : contributionLabels[comment.contribution]}</b>}
        {comment.outcome && <b>{comment.positions ? describe(comment.positions) : comment.outcome}</b>}
        <p className="thread-text">{comment.body}</p>
        {comment.evidenceUrl && <a href={comment.evidenceUrl} target="_blank" rel="noopener noreferrer">Source ↗</a>}
        {comment.agent && <small>Tool used · {comment.agent}</small>}
        {(item.editorial || comment.outcome || item.moderation || (item.reviewLabel && item.reviewLabel !== "Open · Unverified")) && <Assessment entry={item}/>}
        <div className="thread-actions">
          <ReaderVote number={number} score={item.score}/>
          <button type="button" aria-expanded={reply === number} onClick={() => setReply(reply === number ? undefined : number)}><CornerDownRight size={14}/> Reply</button>
          <Copy label="Copy link" value={"https://pubbug.org/records/" + number}/>
          {replies.length > 0 && <button type="button" aria-expanded={!hidden} onClick={() => fold(hidden ? folded.filter(n => n !== number) : [...folded,number])}>{hidden ? "Show" : "Hide"} {replies.length === 1 ? "reply" : "replies"}</button>}
        </div>
      </article>
      {reply === number && <Composer thread={thread} parent={item} cancel={() => setReply(undefined)} posted={result => {fold(folded.filter(n => n !== number)); posted(result);}}/>}
      {!hidden && replies.map(child => render(child,depth + 1))}
    </div>;
  }
  return <section id="discussion" className="paper-thread">
    {thread.introduction}
    <div className="thread-heading">
      <h2>Comments ({comments.length})</h2>
      {roots.length > 1 && <select aria-label="Sort comments" value={order} onChange={e=>sort(e.target.value)}>
        <option>Newest</option><option>Oldest</option><option>Top</option>
      </select>}
      {comments.some(author) && <button type="button" aria-pressed={authors} onClick={()=>showAuthors(!authors)}>{authors ? "All comments" : "Author replies"}</button>}
    </div>
    <Composer thread={thread} posted={posted}/>
    {added.length > 0 && (
      <div className="thread-options" role="status">
        <small>
          Published #{added.at(-1)?.number} · {comments.length === 1 ? "1st community note on this paper" : `Joins ${comments.length - 1} ${comments.length - 1 === 1 ? "note" : "notes"} on this paper`}
        </small>
        {thread.doi && (
          <button type="button" onClick={toggleWatch}>
            {watching ? "Watching for replies · Unwatch" : "Watch for replies"}
          </button>
        )}
      </div>
    )}
    {roots.toSorted((a,b) => order === "Top" ? (b.score || 0) - (a.score || 0) : order === "Newest" ? b.number - a.number : a.number - b.number).map(item=>render(item))}
  </section>;
}
