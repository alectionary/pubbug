"use client";
import { describe } from "@/lib/positions";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { commentDraftKeys } from "@/lib/domain/comment-drafts";
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  CornerDownRight,
  ExternalLink,
  HelpCircle,
  ImagePlus,
  MessageSquare,
  Search,
  ZoomIn,
} from "lucide-react";
import { AuthorNotify } from "./AuthorNotify";
import { FigureAnnotator } from "./FigureAnnotator";
import { InlineProofAttacher } from "./InlineProofAttacher";
import {
  hasEmbeddedProof,
  parseCommentBlocks,
  tokenizeInline,
  type VerifiedEmbeddedProof,
} from "@/lib/domain/comment-format";
import { QuestionShare } from "./QuestionShare";
import { QuestionWatch } from "./QuestionWatch";
import { Authorship } from "./Authorship";
import { passageKey, readPassage } from "@/lib/domain/question-share";
import { conversationKind } from "@/lib/domain/conversations";
import { ReplyCheck, isReplyCheckUrl } from "./ReplyCheck";
import type { ReplyCheckSpec } from "@/lib/domain/reply-check";
import { useRouter } from "next/navigation";
import { ReaderVote } from "./ReaderVote";
import { Account, api } from "./Account";
import { Copy } from "./CopyButton";
import { Assessment } from "./Assessment";
import { byline, contributionLabels, commentKinds, type CommentAttachment, type CommentKind } from "@/lib/community-meta";
import { readWatches, samePaper, storeWatches, watchKey } from "@/lib/watchlist";
import "./discussion.css";

import { discussionTree, isAuthor, sourceHost, type DiscussionFilter, type PublishedComment } from "@/lib/domain/discussion";
import { DiscussionBridge, QuoteSelection, type IncomingDraft } from "./DiscussionBridge";
type Thread = {
  introduction?: React.ReactNode;
  scope?: { caseId: string; claimRevisionHash: string | undefined };
  doi: string;
  recordNumber?: number;
  replyingToPost?: boolean;
  recordCheckUrl?: string | undefined;
  check?: ReplyCheckSpec | null | undefined;
  startAt?: string | undefined;
  category?: CommentKind | undefined;
  initialComments: PublishedComment[];
};

const QUICK_COMMENT_KINDS: readonly { id: CommentKind; label: string; placeholder: string }[] = [
  { id: "general", label: "Question", placeholder: "Table, figure or page" },
  { id: "statistical", label: "Statistical", placeholder: "e.g. Table 2, row 3" },
  { id: "figure", label: "Figure / image", placeholder: "e.g. Figure 3B, panels 2 and 4" },
  { id: "methodology", label: "Methodology", placeholder: "e.g. Methods, randomization section" },
  { id: "data", label: "Data / code", placeholder: "e.g. Source Data Fig 4, column B" },
  { id: "correction", label: "Correction", placeholder: "e.g. Corrigendum or erratum" },
];

function InlineTokens({ text }: { text: string }) {
  const tokens = tokenizeInline(text);
  return (
    <>
      {tokens.map((token) => {
        if (token.kind === "code") {
          return <code key={token.id} className="thread-inline-code">{token.value}</code>;
        }
        if (token.kind === "link") {
          return (
            <a key={token.id} className="thread-inline-link" href={token.href}>
              {token.label}
            </a>
          );
        }
        return <span key={token.id}>{token.value}</span>;
      })}
    </>
  );
}

function EmbeddedProofCard({ check }: { check: VerifiedEmbeddedProof }) {
  const state = check.result.inconclusive
    ? "boundary"
    : check.result.mismatch
      ? "mismatch"
      : "match";
  return (
    <div className="thread-proof-card" data-state={state}>
      <div className="thread-proof-head">
        {state === "boundary" ? (
          <HelpCircle size={15} aria-hidden="true" />
        ) : state === "mismatch" ? (
          <AlertTriangle size={15} aria-hidden="true" />
        ) : (
          <CheckCircle2 size={15} aria-hidden="true" />
        )}
        <strong>
          {check.label} ·{" "}
          {state === "boundary"
            ? "Boundary / rounding edge"
            : state === "mismatch"
              ? "Discrepancy beyond rounding"
              : "Matches printed value"}
        </strong>
      </div>
      <div className="thread-proof-math">
        {check.result.formula} → <code>{check.result.result}</code> (reported{" "}
        <code>
          {check.proof.operator} {check.proof.reported}
        </code>
        )
      </div>
      <a className="thread-proof-replay" href={check.workbenchHref}>
        Open &amp; test in calculator →
      </a>
    </div>
  );
}

function CommentFigure({
  attachment,
  doi,
}: {
  attachment: CommentAttachment;
  doi: string;
}) {
  const [zoomed, setZoomed] = useState(false);
  useEffect(() => {
    if (!zoomed) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setZoomed(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [zoomed]);
  return (
    <figure className="thread-figure">
      <button
        type="button"
        className="thread-figure-zoom"
        onClick={() => setZoomed(true)}
        aria-label="Inspect annotated figure full size"
      >
        <img
          src={attachment.url}
          width={attachment.width}
          height={attachment.height}
          alt={attachment.caption || "Annotated figure evidence"}
          loading="lazy"
        />
        <span className="thread-figure-zoom-hint">
          <ZoomIn size={13} aria-hidden="true" /> Zoom
        </span>
      </button>
      <figcaption className="thread-figure-cap">
        {attachment.caption && <p>{attachment.caption}</p>}
        <div className="thread-figure-meta">
          {attachment.transforms && <span>{attachment.transforms}</span>}
          {attachment.boxes ? (
            <span>
              {attachment.boxes} {attachment.boxes === 1 ? "highlight box" : "highlight boxes"}
            </span>
          ) : null}
          <span>SHA-256 {attachment.sha256.slice(0, 12)}</span>
          <a href={"/lab?q=" + encodeURIComponent(doi)}>Inspect in Forensic Lab →</a>
        </div>
      </figcaption>
      {zoomed && (
        <dialog
          open
          className="thread-lightbox"
          aria-label="Full-size annotated figure"
        >
          <div className="thread-lightbox-inner">
            <button
              type="button"
              className="thread-lightbox-close"
              onClick={() => setZoomed(false)}
            >
              Close ×
            </button>
            <img
              src={attachment.url}
              alt={attachment.caption || "Annotated figure evidence"}
            />
            {attachment.caption && <p>{attachment.caption}</p>}
          </div>
        </dialog>
      )}
    </figure>
  );
}

function CommentBody({ text }: { text: string }) {
  const blocks = parseCommentBlocks(text);
  if (blocks.length === 1 && blocks[0]?.kind === "paragraph") {
    return (
      <p className="thread-text">
        <InlineTokens text={blocks[0].text} />
      </p>
    );
  }
  return (
    <div className="thread-text thread-rich">
      {blocks.map((block) => {
        if (block.kind === "proof") {
          return <EmbeddedProofCard key={block.id} check={block.check} />;
        }
        if (block.kind === "quote") {
          return (
            <blockquote key={block.id}>
              {block.lines.map((line, lineIdx) => (
                <span key={line.id}>
                  {lineIdx > 0 && <br />}
                  <InlineTokens text={line.text} />
                </span>
              ))}
            </blockquote>
          );
        }
        if (block.kind === "list") {
          return (
            <ul key={block.id} className="thread-list">
              {block.items.map((item) => (
                <li key={item.id}>
                  <InlineTokens text={item.text} />
                </li>
              ))}
            </ul>
          );
        }
        return (
          <p key={block.id}>
            <InlineTokens text={block.text} />
          </p>
        );
      })}
    </div>
  );
}

function Composer({ thread, parent, cancel, posted, incoming, consumed }: {
  thread: Thread;
  incoming: IncomingDraft | undefined;
  consumed: () => void;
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
  const empty: {
    contribution: keyof typeof contributionLabels | "";
    body: string;
    location: string;
    excerpt: string;
    evidenceUrl: string;
    attachment?: CommentAttachment | undefined;
    agent: string;
    kind: CommentKind;
  } = { contribution: "", body: "", location: start, excerpt: "", evidenceUrl: "", attachment: undefined, agent: "", kind: thread.category || "general" };
  const [draft, setDraft] = useState(empty);
  const [busy, setBusy] = useState(false);
  const [details, expand] = useState(false);
  const [mathOpen, setMathOpen] = useState(false);
  const [figureOpen, setFigureOpen] = useState(false);
  const [preview, showPreview] = useState(false);
  const [notice, notify] = useState("");
  const [ready, setReady] = useState(false);
  const [discarding, confirmDiscard] = useState(false);
  const [conflict, setConflict] = useState<IncomingDraft>();
  const input = useRef<HTMLTextAreaElement>(null);
  const { contribution, body, location, excerpt, evidenceUrl, attachment, agent, kind } = draft;

  useEffect(() => {
    function focusEditor() {
      if (target !== recordNumber || window.location.hash === "#compose-comment") input.current?.focus({preventScroll: target === recordNumber});
    }
    focusEditor();
    if (!parent) window.addEventListener("hashchange", focusEditor);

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
          evidenceUrl: saved.evidenceUrl || "",
          attachment: saved.attachment && typeof saved.attachment.id === "string" && typeof saved.attachment.url === "string" ? saved.attachment : undefined,
          agent: saved.agent || "",
          kind: saved.authorDeclared ? "author-response" : Object.hasOwn(commentKinds, saved.kind) ? saved.kind : "general"
        };
        setDraft(restored);
        notify("Draft restored in this tab");
        expand(Boolean(restored.contribution || restored.excerpt || restored.evidenceUrl || restored.agent || restored.location !== start || restored.kind === "author-response"));
        if (storage !== key) {
          sessionStorage.setItem(key, JSON.stringify(restored));
          sessionStorage.removeItem(storage);
        }
        break;
      }
    } catch {}
    setReady(true);
    }, 0);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("hashchange", focusEditor);
    };
  }, [keys, key, doi, parent, target, recordNumber, start, scope?.caseId, scope?.claimRevisionHash]);

  function edit(patch: Partial<typeof empty>) {
    const next = { ...draft, ...patch };
    setDraft(next);
    try {
      const clear = !next.contribution && !next.body && !next.excerpt && !next.agent && !next.evidenceUrl && !next.attachment && next.location === start && next.kind === empty.kind;
      notify(clear ? "" : "Draft saved in this tab");
      if (clear) sessionStorage.removeItem(key);
      else sessionStorage.setItem(key, JSON.stringify(next));
    } catch { notify("Draft storage offline. Copy your text before leaving."); }
  }

  const importDraft = useEffectEvent((value: IncomingDraft) => {
    if ((value.body && body) || (value.excerpt && excerpt) || (value.source && evidenceUrl) || busy) setConflict(value);
    else edit({body: value.body || body, excerpt: value.excerpt || excerpt, evidenceUrl: value.source || evidenceUrl});
    showPreview(false);
    if (value.excerpt) expand(true);
    consumed();
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.scrollIntoView({ block: "center" });
    });
  });
  useEffect(() => {
    if (!ready || !incoming) return;
    const frame = requestAnimationFrame(() => importDraft(incoming));
    return () => cancelAnimationFrame(frame);
  }, [ready, incoming]);

  const choose = useEffectEvent((mode: string) => {
    if (busy) return;
    edit({kind:mode === "Author response" ? "author-response" : "general",
      contribution:mode === "Explain" ? "explanation" : "",
      body:mode === "Appeal" && !body.startsWith("Appeal request") ? "Appeal request: " + body : body});
    showPreview(false);
    expand(true);
    requestAnimationFrame(() => input.current?.focus());
  });
  const applyAuditDraft = useEffectEvent(
    (detail: { body?: string; excerpt?: string; kind?: CommentKind } | null) => {
      if (!detail?.body) return;
      if (detail.kind && Object.hasOwn(commentKinds, detail.kind)) {
        edit({ kind: detail.kind });
      }
      importDraft({ body: detail.body, excerpt: detail.excerpt || "" });
    },
  );
  useEffect(()=>{
    if(parent) return;
    function select(event:Event) {
      const mode=(event as CustomEvent).detail;
      if(!["Explain","Appeal","Author response"].includes(mode)) return;
      choose(mode);
    }
    function draftFromAudit(event: Event) {
      applyAuditDraft(
        (event as CustomEvent<{ body?: string; excerpt?: string; kind?: CommentKind }>).detail,
      );
    }
    window.addEventListener("pubbug-review",select);
    window.addEventListener("pubbug-draft-comment", draftFromAudit);
    return ()=>{
      window.removeEventListener("pubbug-review",select);
      window.removeEventListener("pubbug-draft-comment", draftFromAudit);
    };
  },[parent]);

  const comment = {
    ...scope,
    ...(contribution ? {contribution} : {}),
    doi, kind, body: body.trim(), location: location.trim() || start || "Paper",
    excerpt: excerpt.trim(), agent: agent.trim(),
    ...(target ? {replyTo: target} : {}),
    ...(evidenceUrl.trim() ? {evidenceUrl: evidenceUrl.trim()} : {}),
    ...(attachment ? {attachment} : {}),
    ...(kind === "author-response" ? {authorDeclared: true} : {})
  };
  const replying = Boolean(parent || thread.replyingToPost);
  const label = replying ? "Post reply" : "Comment";
  const invalid = comment.location.length < 2 ? "Location needs 2+ characters, or leave it blank." :
    comment.evidenceUrl && !sourceHost(comment.evidenceUrl) ? "Use an https:// or http:// link." :
    (contribution === "cites" || contribution === "depends") && !comment.evidenceUrl ? "Add a link to the later paper." :
    (contribution === "supports" || contribution === "against") && !comment.evidenceUrl && !comment.excerpt ? "Add a source link or quote." : "";
  return (
    <div className="thread-editor" id={parent ? "reply-" + parent.number : "compose-comment"}>
      {parent && <div className="thread-reply-to">Reply to {byline(parent.anonymous ? "" : parent.handle)} · #{parent.number}</div>}
      {conflict && <div role="status" className="thread-conflict">
        <strong>You already have a draft here.</strong>
        <p>{conflict.excerpt}</p><p>{conflict.body}</p>
        {conflict.source && <p>Use this source instead? {conflict.source}</p>}
        <button type="button" disabled={busy} onClick={()=>{
          edit({body:conflict.body || body, excerpt:conflict.excerpt || excerpt, evidenceUrl:conflict.source || evidenceUrl});
          setConflict(undefined);
        }}>Use incoming {conflict.body ? "draft" : "quote"}</button>
        <button type="button" onClick={()=>setConflict(undefined)}>Keep mine</button>
      </div>}
      {thread.check && <ReplyCheck check={thread.check} disabled={busy || !ready}
        parentUrl={parent ? parent.comment.evidenceUrl : thread.recordCheckUrl} reply={Boolean(parent)}
        onAttach={replyAttachment=>{
          if (busy || !ready) return;
          showPreview(false);
          if (body.includes(replyAttachment.body) && evidenceUrl === replyAttachment.evidenceUrl) {
            notify("This check is already in your draft.");
            return;
          }
          const combined = [body.trimEnd(), replyAttachment.body].filter(Boolean).join("\n\n");
          if (combined.length > 2000) {
            notify("Shorten your draft to fit this check.");
            return;
          }
          if (evidenceUrl.trim() && evidenceUrl.trim() !== replyAttachment.evidenceUrl) {
            setConflict({body:combined, source:replyAttachment.evidenceUrl, excerpt:""});
          } else {
            edit({body:combined, location:location && location !== start ? location : replyAttachment.location, evidenceUrl:replyAttachment.evidenceUrl});
          }
          expand(true);
          requestAnimationFrame(() => input.current?.focus());
        }}/>}
      {preview ? <div className="thread-preview">
        <small>Preview · {commentKinds[kind]}</small>
        {comment.location !== "Paper" && <div>{comment.location}</div>}
        {comment.excerpt && <blockquote>{comment.excerpt}</blockquote>}
        <CommentBody text={comment.body} />
        {comment.attachment && <CommentFigure attachment={comment.attachment} doi={doi} />}
        {comment.evidenceUrl && sourceHost(comment.evidenceUrl) && <a target="_blank" rel="noreferrer" href={comment.evidenceUrl}>{sourceHost(comment.evidenceUrl)} ↗</a>}
        {agent && <small>Tool used · {agent}</small>}
      </div> : <>
      {!parent && (
        <div className="thread-kind-bar" role="group" aria-label="Comment topic">
          {QUICK_COMMENT_KINDS.map((item) => (
            <button
              key={item.id}
              type="button"
              disabled={busy}
              aria-pressed={kind === item.id}
              onClick={() => {
                edit({ kind: item.id });
                if (item.id !== "general") expand(true);
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
      {(scope || (recordNumber && !thread.replyingToPost)) && (!parent || parent.comment.contribution === "explanation") && kind !== "author-response" && (
        <label>Contribution
          <select disabled={busy} aria-label="Contribution" value={contribution} onChange={event => {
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
      <textarea ref={input} rows={body || parent ? 4 : 2} disabled={busy} maxLength={2000}
        aria-label={parent ? "Reply to " + byline(parent.anonymous ? "" : parent.handle) : "Add a comment"}
        placeholder={replying ? "Write a reply…" : "Ask a question or share what you found…"}
        value={body} onChange={event => edit({ body: event.target.value })} />
      {mathOpen && (
        <InlineProofAttacher
          disabled={busy}
          onClose={() => setMathOpen(false)}
          onInsert={(snippet) => {
            const combined = [body.trimEnd(), snippet].filter(Boolean).join("\n\n");
            if (combined.length > 2000) {
              notify("Shorten your draft to fit this calculation.");
              return;
            }
            edit({
              body: combined,
              kind: kind === "general" ? "statistical" : kind,
            });
            requestAnimationFrame(() => input.current?.focus());
          }}
        />
      )}
      {figureOpen && (
        <FigureAnnotator
          disabled={busy}
          existing={attachment}
          onClose={() => setFigureOpen(false)}
          onRemove={() => edit({ attachment: undefined })}
          onAttach={(att) => {
            edit({
              attachment: att,
              kind: kind === "general" ? "figure" : kind,
            });
            requestAnimationFrame(() => input.current?.focus());
          }}
        />
      )}
      {attachment && !figureOpen && (
        <div className="thread-attached-thumb">
          <img src={attachment.url} alt={attachment.caption || "Attached figure preview"} />
          <div>
            <strong>Annotated figure attached</strong>
            <small>
              {[attachment.transforms, attachment.boxes ? `${attachment.boxes} boxes` : "", `SHA-256 ${attachment.sha256.slice(0, 12)}`]
                .filter(Boolean)
                .join(" · ")}
            </small>
          </div>
          <button type="button" disabled={busy} onClick={() => edit({ attachment: undefined })}>
            Remove
          </button>
        </div>
      )}
      </>}
      <div className="thread-options">
        {comment.body && <button type="button" disabled={busy} onClick={()=>showPreview(!preview)}>{preview ? "Edit draft" : "Preview"}</button>}
        {!preview && <>
        <button type="button" disabled={busy} aria-expanded={mathOpen} onClick={() => { setMathOpen(!mathOpen); setFigureOpen(false); }}>
          <Calculator size={14} aria-hidden="true" /> {mathOpen ? "Hide math check" : "Verify math"}
        </button>
        <button type="button" disabled={busy} aria-expanded={figureOpen} onClick={() => { setFigureOpen(!figureOpen); setMathOpen(false); }}>
          <ImagePlus size={14} aria-hidden="true" /> {figureOpen ? "Hide figure" : attachment ? "Edit figure" : "Attach figure"}
        </button>
        {kind !== "author-response" && <button type="button" disabled={busy} onClick={()=>{edit({kind:"author-response",contribution:""});expand(true);input.current?.focus();}}>Respond as an author</button>}
        <button type="button" disabled={busy} aria-expanded={details} onClick={() => expand(!details)}>{details ? "Hide details" : "Add source or details"}</button>
        </>}
        {(body || excerpt || evidenceUrl || attachment || agent || location !== start) && !discarding && <button type="button" disabled={busy} onClick={()=>confirmDiscard(true)}>Discard draft</button>}
        {discarding && <>
          <button type="button" disabled={busy} onClick={()=>{
            try { sessionStorage.removeItem(key); } catch {}
            setDraft(empty);
            confirmDiscard(false);
            showPreview(false);
            expand(false);
            notify("Draft discarded");
            requestAnimationFrame(()=>input.current?.focus());
          }}>Confirm discard</button>
          <button type="button" onClick={()=>confirmDiscard(false)}>Keep writing</button>
        </>}
        {cancel && <button type="button" disabled={busy} onClick={cancel}>Cancel</button>}
        {notice && <small role="status">{notice}</small>}
        {body.length > 1600 && <small>{2000 - body.length} left</small>}
      </div>
      {details && !preview && <fieldset disabled={busy}>
        <label>Paper location<input maxLength={120} placeholder={QUICK_COMMENT_KINDS.find((k) => k.id === kind)?.placeholder || "Table, figure or page"} value={location} onChange={e => edit({ location: e.target.value })}/></label>
        <label>Source link<input type="url" maxLength={300} placeholder="https://" value={evidenceUrl} onChange={e => edit({ evidenceUrl: e.target.value })}/></label>
        <label>Quote or figure note<textarea rows={2} maxLength={500} value={excerpt} onChange={e => edit({ excerpt: e.target.value })}/></label>
        <label>Comment type<select value={kind} onChange={e => edit({ kind: e.target.value as CommentKind, ...(e.target.value === "author-response" ? {contribution:"" as const} : {}) })}>
          {Object.entries(commentKinds).map(([id,name]) => <option key={id} value={id}>{name}</option>)}
        </select></label>
        <label>Tool used, if any<input maxLength={60} value={agent} onChange={e => edit({agent:e.target.value})}/></label>
      </fieldset>}
      {scope && !parent && <p className="thread-private">For editors only? <a href="#respond">Send evidence privately</a></p>}
      {comment.body && /[\w.+-]+@[\w.-]+\.[a-z]{2,}/i.test(body + " " + excerpt) && <p role="status">This draft looks like it includes an email address. Remove it unless you want it public.</p>}
      {kind === "author-response" && <p>Posting as a self-declared author. Add your ORCID link in a named reply to confirm authorship. Keep confidential data private.</p>}
      {comment.body && <QuestionShare note={comment}/>}
      {comment.body && (invalid ? <p role="alert">{invalid} {(!details || preview) && <button type="button" onClick={()=>{showPreview(false);expand(true);}}>Edit details</button>}</p> :
        <Account body={{comment}} quick={{ label, pending: setBusy, posted: (number, handle) => {
          try { sessionStorage.removeItem(key); } catch {}
          setDraft(empty);
          showPreview(false);
          notify("");
          expand(false);
          posted({number, handle, comment, created: Date.now(), status: "published", score: 0, reviewLabel: "Open · Unverified"});
        }}} />)}
    </div>
  );
}

function leaveTarget() {
  if (location.hash.startsWith("#comment-")) location.hash = "discussion";
}

export function PaperThread(thread: Thread) {
  const router = useRouter();
  const [added, setAdded] = useState<PublishedComment[]>([]);
  const [reply, setReply] = useState<number>();
  const [order, sort] = useState("Newest");
  const [folded, fold] = useState<number[]>([]);
  const [filter, setFilter] = useState<DiscussionFilter>("all");
  const [query, search] = useState("");
  const [incoming, receive] = useState<IncomingDraft>();
  const [issue, warn] = useState("");
  const [watching, setWatching] = useState(false);
  const [watchHandle, setWatchHandle] = useState("");
  const [watchBusy, setWatchBusy] = useState(false);
  const [watchError, setWatchError] = useState("");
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
  async function toggleWatch() {
    if (!thread.doi || watchBusy) return;
    const title = watchTitle || thread.doi;
    setWatchBusy(true);
    setWatchError("");
    try {
      if (watchHandle) await api({ op: watching ? "unwatch" : "watch", as: watchHandle, doi: thread.doi, title });
      const others = readWatches().filter(x => !samePaper(x.doi, thread.doi));
      storeWatches(watching ? others : [{ doi: thread.doi, title, created: Date.now() }, ...others]);
    } catch {
      setWatchError("Could not update watchlist. Check My papers and retry.");
    } finally {
      setWatchBusy(false);
    }
  }
  const {roots, children, hits, descendants, ids} = discussionTree(comments, filter, query, order);
  const filtering = filter !== "all" || Boolean(query.trim());
  const authorCount = comments.filter(isAuthor).length;
  const sourceCount = comments.filter(item=>sourceHost(item.comment.evidenceUrl)).length;
  const mathCount = comments.filter(item => hasEmbeddedProof(item.comment.body)).length;
  const statCount = comments.filter(item => item.comment.kind === "statistical").length;
  const figureCount = comments.filter(item => item.comment.kind === "figure" || Boolean(item.comment.attachment)).length;
  const methodCount = comments.filter(item => item.comment.kind === "methodology").length;
  const dataCount = comments.filter(item => item.comment.kind === "data").length;
  const correctionCount = comments.filter(item => item.comment.kind === "correction").length;
  const reset = useCallback(() => {
    search("");
    setFilter("all");
    fold([]);
  }, []);
  function openDraft(value: IncomingDraft) {
    if (value.replyTo && !ids.has(value.replyTo)) {
      warn("Original comment unavailable. Your reply stays on Bunsen.");
      receive(undefined);
      return;
    }
    reset();
    setReply(value.replyTo);
    receive(value);
    warn("");
  }
  useEffect(() => {
    function reveal() {
      if (!/^#comment-\d+$/.test(location.hash)) return;
      reset();
      requestAnimationFrame(()=>document.getElementById(location.hash.slice(1))?.focus());
    }
    window.addEventListener("hashchange", reveal);
    return ()=>window.removeEventListener("hashchange", reveal);
  }, [reset]);
  useEffect(()=>{
    if (thread.scope || thread.recordNumber || new URLSearchParams(location.search).get("ask") !== "source") return;
    const timer = setTimeout(() => {
      try {
        const raw = sessionStorage.getItem(passageKey);
        if (!raw) return;
        const passage = readPassage(raw,thread.doi,Date.now());
        sessionStorage.removeItem(passageKey);
        if (passage) receive(passage);
        else warn("Quote expired or belongs to another paper. Select it again in the library.");
      } catch { warn("Could not load the quote. Paste it under source details."); }
    }, 0);
    return () => clearTimeout(timer);
  },[thread.scope,thread.recordNumber,thread.doi]);
  function posted(item: PublishedComment) {
    if (thread.doi) {
      const title = item.comment.meta?.paperTitle || thread.doi;
      setWatchTitle(title);
      setWatchHandle(item.handle);
    }
    setAdded(prev => [...prev,item]);
    setReply(undefined);
    reset();
    router.refresh();
    requestAnimationFrame(() => document.getElementById("comment-" + item.number)?.focus());
  }
  function render(item: PublishedComment, depth = 0): React.ReactNode {
    const {comment, number} = item;
    const replies = children.get(number) || [];
    const hidden = folded.includes(number);
    const handle = item.anonymous ? "" : item.handle;
    const source = sourceHost(comment.evidenceUrl);
    const parent = comment.replyTo;
    const origin = conversationKind(item);
    const count = descendants.get(number) ?? 0;
    return <div key={number} className={depth === 0 ? "thread-root" : depth <= 3 ? "thread-child" : "thread-flat"}>
      <article id={"comment-" + number} tabIndex={-1} className="thread-post">
        <div className="thread-meta">
          {handle ? <a href={"/people/" + encodeURIComponent(handle)}>@{handle}</a> : <strong>Anonymous</strong>}
          {isAuthor(item) && <b>Author · self-declared</b>}
          {!isAuthor(item) && comment.kind !== "general" && commentKinds[comment.kind] && (
            <span className="thread-kind-tag">{commentKinds[comment.kind]}</span>
          )}
          {origin !== "reader" && <span>{origin === "agent" ? "Agent post" : origin === "assisted" ? "Tool disclosed" : "Assessment"}</span>}
          {filtering && !hits.has(number) && <span>Context</span>}
          <a href={"/records/" + number}>#{number} · <time dateTime={new Date(item.created).toISOString()}>{new Date(item.created).toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"})}</time></a>
          {!thread.scope && !thread.recordNumber && comment.caseId && <a href={"#" + comment.caseId}>View case</a>}
          {parent && <a href={ids.has(parent) ? "#comment-" + parent : "/records/" + parent}>In reply to #{parent}</a>}
        </div>
        {comment.contribution && <b>{comment.contribution === "explanation" ? "Proposed explanation" : contributionLabels[comment.contribution]}</b>}
        {comment.outcome && <b>{comment.positions ? describe(comment.positions) : comment.outcome}</b>}
        {comment.location !== "Paper" && comment.location !== thread.startAt && <small>{comment.location}</small>}
        {comment.excerpt && <blockquote>{comment.excerpt}</blockquote>}
        <CommentBody text={comment.body} />
        {comment.attachment && <CommentFigure attachment={comment.attachment} doi={thread.doi} />}
        {source && <a className="thread-source-link" href={comment.evidenceUrl} target="_blank" rel="noopener noreferrer">{isReplyCheckUrl(comment.evidenceUrl) ? "Open shared check" : source} <ExternalLink size={14}/></a>}
        {isAuthor(item) && handle && <Authorship number={number}/>}
        {comment.agent && <small>Tool used · {comment.agent}</small>}
        {(item.editorial || comment.outcome || item.moderation || (item.reviewLabel && item.reviewLabel !== "Open · Unverified")) && <Assessment entry={item}/>}
        <div className="thread-actions">
          <ReaderVote number={number} score={item.score}/>
          <button type="button" aria-expanded={reply === number} onClick={() => setReply(reply === number ? undefined : number)}><CornerDownRight size={15}/> Reply</button>
          <Copy label="Copy link" value={"https://pubbug.org/records/"+number}/>
          <a href={"/records/" + number + "/citation"}>Cite</a>
          {!isAuthor(item) && <AuthorNotify doi={thread.doi} recordNumber={number} location={comment.location} summary={comment.body} />}
          <QuestionWatch number={number}/>
          <QuestionShare note={comment} published={number}/>
          {replies.length > 0 && <button type="button" aria-expanded={!hidden} onClick={() => {
            leaveTarget();
            fold(hidden ? folded.filter(n => n !== number) : [...folded,number]);
          }}>{hidden ? "Show" : "Hide"} {count === 1 ? "reply" : count + " replies"}</button>}
        </div>
      </article>
      {reply === number && <Composer thread={thread} parent={item} incoming={incoming?.replyTo === number ? incoming : undefined} consumed={()=>receive(undefined)} cancel={() => setReply(undefined)} posted={posted}/>}
      {!hidden && replies.map(child => render(child,depth + 1))}
    </div>;
  }
  return <section id="discussion" className="paper-thread">
    {thread.scope?.claimRevisionHash && <DiscussionBridge caseId={thread.scope.caseId} claimRevisionHash={thread.scope.claimRevisionHash} receive={openDraft}/>}
    <QuoteSelection quote={excerpt=>{
      location.hash = "compose-comment";
      openDraft({body:"", excerpt});
    }}/>
    <div className="thread-heading">
      <h2>Discussion</h2>
      <a href="/discussions">Browse discussions</a>
      <a href="#compose-comment" onClick={()=>requestAnimationFrame(()=>document.querySelector<HTMLTextAreaElement>("#compose-comment textarea")?.focus())}><MessageSquare size={16}/> Add a comment</a>
    </div>
    <div className="thread-heading">
      <h3>{comments.length ? comments.length + (comments.length === 1 ? " comment" : " comments") : "Start the conversation"}</h3>
      {comments.length > 1 && <select aria-label="Sort comments" value={order} onChange={e=>sort(e.target.value)}>
        <option value="Newest">Latest activity</option><option>Oldest</option><option>Top</option>
      </select>}
    </div>
    {issue && <p role="alert">{issue}</p>}
    <Composer thread={thread} incoming={incoming?.replyTo ? undefined : incoming} consumed={()=>receive(undefined)} posted={posted}/>
    {thread.introduction}
    {comments.length > 1 && <div className="thread-tools">
      <label><Search size={16}/><input aria-label="Search comments" type="search" placeholder="Search comments, figures or names" value={query} onChange={e=>{
        leaveTarget(); fold([]); search(e.target.value);
      }}/></label>
      {(
        [
          ["authors", "Author replies", authorCount],
          ["sources", "With sources", sourceCount],
          ["math", "Verified math", mathCount],
          ["statistical", "Statistical", statCount],
          ["figure", "Figure / image", figureCount],
          ["methodology", "Methodology", methodCount],
          ["data", "Data / code", dataCount],
          ["correction", "Corrections", correctionCount],
        ] as const
      ).map(([mode, label, count]) =>
        count > 0 && (
          <button
            key={mode}
            type="button"
            aria-pressed={filter === mode}
            onClick={() => {
              leaveTarget();
              fold([]);
              setFilter(filter === mode ? "all" : mode);
            }}
          >
            {label} ({count})
          </button>
        ),
      )}
      {filtering && <div role="status">{hits.size ? hits.size + (hits.size === 1 ? " match" : " matches") : "No matching comments"} · <button type="button" onClick={reset}>Clear filters</button></div>}
    </div>}
    {added.length > 0 && (
      <div className="thread-options" role="status">
        <small>
          <a href={"#comment-" + added.at(-1)?.number}>Published #{added.at(-1)?.number}</a>
        </small>
        {thread.doi && (
          <button type="button" disabled={watchBusy} onClick={toggleWatch}>
            {watching ? "Watching for replies · Unwatch" : "Watch for replies"}
          </button>
        )}
        {watchError && <small>{watchError}</small>}
      </div>
    )}
    {roots.map(item=>render(item))}
  </section>;
}
