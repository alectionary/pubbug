"use client";
import { ReaderVote } from "@/components/ReaderVote";
import { Assessment } from "./Assessment";
import { useEffect, useState } from "react";
import { MessageSquare, CornerDownRight } from "lucide-react";
import { Account } from "./Account";
import { Copy } from "./Submit";
import {
  commentKinds,
  paperLink,
  type CommentKind,
  type publicData,
} from "@/lib/community";

type PublishedComment = ReturnType<typeof publicData>["comments"][number];

const RESUBMIT_COMMENT_KEY = "pubbug_resubmit_comment";
const PREFILL_COMMENT_KEY = "pubbug_prefill_comment";

export function PaperThread({
  scope,
  doi,
  initialComments,
  recordNumber,
  startAt = "",
  category = "statistical",
}: {
  scope?: { caseId: string; claimRevisionHash: string | undefined };
  doi: string;
  recordNumber?: number;
  startAt?: string | undefined;
  category?: CommentKind | undefined;
  initialComments: PublishedComment[];
}) {
  const suffix = scope ? "_" + scope.caseId + "_" + (scope.claimRevisionHash || "original") :
    recordNumber ? "_" + recordNumber : startAt ? "_location_" + startAt : "";
  const storageKey = "pubbug_comment_" + doi.toLowerCase() + suffix;
  const [filter, setFilter] = useState<"all" | "concerns" | "author">("all");
  const [open, setOpen] = useState(!!startAt || !!recordNumber);
  const [kind, setKind] = useState<CommentKind>(category);
  const [location, setLocation] = useState(startAt);
  const [excerpt, setExcerpt] = useState("");
  const [body, setBody] = useState("");
  const [evidenceUrl, setEvidenceUrl] = useState("");
  const [replyTo, setReplyTo] = useState<number | undefined>(undefined);
  const [authorDeclared, setAuthorDeclared] = useState(false);
  const [agent, setAgent] = useState("");
  const [prefilled, setPrefilled] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        if (window.location.hash === "#compose-comment") setOpen(true);
        const labPrefill = sessionStorage.getItem(PREFILL_COMMENT_KEY);
        if (labPrefill) {
          const parsed = JSON.parse(labPrefill);
          if (parsed?.doi?.toLowerCase() === doi.toLowerCase()) {
            sessionStorage.removeItem(PREFILL_COMMENT_KEY);
            if (parsed.kind && parsed.kind in commentKinds) setKind(parsed.kind);
            setLocation(parsed.location || "");
            setExcerpt(parsed.excerpt || "");
            setBody(parsed.body || "");
            setEvidenceUrl(parsed.evidenceUrl || "");
            setAuthorDeclared(false);
            setAgent(parsed.agent || "");
            setOpen(true);
            setPrefilled(true);
            return;
          }
        }
        const resubmit = sessionStorage.getItem(RESUBMIT_COMMENT_KEY);
        if (resubmit) {
          const parsed = JSON.parse(resubmit);
          if (parsed?.doi?.toLowerCase() === doi.toLowerCase()) {
            sessionStorage.removeItem(RESUBMIT_COMMENT_KEY);
            if (parsed.kind && parsed.kind in commentKinds) setKind(parsed.kind);
            setLocation(parsed.location || "");
            setExcerpt(parsed.excerpt || "");
            setBody(parsed.body || "");
            setEvidenceUrl(parsed.evidenceUrl || "");
            setAuthorDeclared(Boolean(parsed.authorDeclared));
            setAgent(parsed.agent || "");
            setOpen(true);
            return;
          }
        }
        const saved = sessionStorage.getItem(storageKey);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (parsed.body || parsed.location || parsed.excerpt) {
            setOpen(true);
            if (parsed.kind && parsed.kind in commentKinds) setKind(parsed.kind);
            setLocation(parsed.location || "");
            setExcerpt(parsed.excerpt || "");
            setBody(parsed.body || "");
            setEvidenceUrl(parsed.evidenceUrl || "");
            setAuthorDeclared(Boolean(parsed.authorDeclared));
            setAgent(parsed.agent || "");
          }
        }
      } catch {}
    }, 0);
    return () => clearTimeout(timer);
  }, [doi, storageKey]);

  useEffect(() => {
    if (!body && (!location || location === startAt) && !excerpt) return;
    try {
      sessionStorage.setItem(
        storageKey,
        JSON.stringify({
          kind,
          location,
          excerpt,
          body,
          evidenceUrl,
          authorDeclared,
          agent,
        }),
      );
    } catch {}
  }, [kind, location, excerpt, body, evidenceUrl, authorDeclared, agent, storageKey, startAt]);

  const filtered = initialComments.filter((c) => {
    const isAuthor =
      c.comment.kind === "author-response" || c.comment.authorDeclared;
    if (filter === "author") return isAuthor;
    if (filter === "concerns") return !isAuthor;
    return true;
  });

  const chronological = filtered.toSorted((a, b) => a.created - b.created);
  const byParent = new Map<number, PublishedComment[]>();
  const roots: PublishedComment[] = [];
  const visibleIds = new Set(chronological.map((c) => c.number));

  for (const item of chronological) {
    const parentId = item.comment.replyTo;
    if (parentId && visibleIds.has(parentId)) {
      const list = byParent.get(parentId) || [];
      list.push(item);
      byParent.set(parentId, list);
    } else {
      roots.push(item);
    }
  }

  const authorCount = initialComments.filter(
    (c) => c.comment.kind === "author-response" || c.comment.authorDeclared,
  ).length;

  const ready = location.trim().length >= 2 && body.trim().length >= 12;
  const payload = {
    comment: {
    ...scope,
      doi,
      kind: authorDeclared ? ("author-response" as const) : kind,
      location: location.trim(),
      excerpt: excerpt.trim(),
      body: body.trim(),
      ...(evidenceUrl.trim() ? { evidenceUrl: evidenceUrl.trim() } : {}),
      replyTo: replyTo ?? recordNumber,
      ...(authorDeclared ? { authorDeclared: true } : {}),
      agent: agent.trim(),
    },
  };

  function startReply(item: PublishedComment) {
    setReplyTo(item.number);
    setLocation((prev) => prev || item.comment.location);
    setOpen(true);
    requestAnimationFrame(() =>
      document.querySelector("#compose-comment")?.scrollIntoView({
        behavior: "smooth",
      }),
    );
  }

  function renderComment(item: PublishedComment, depth = 0) {
    const isAuthor =
      item.comment.kind === "author-response" || item.comment.authorDeclared;
    const permalink =
      "https://pubbug.org" + paperLink(doi) + "#comment-" + item.number;
    const children = byParent.get(item.number) || [];
    return (
      <div
        key={item.number}
        className={depth > 0 ? "comment-reply" : "comment-node"}
      >
        <article
          id={"comment-" + item.number}
          className={
            isAuthor ? "card comment-card author-card" : "card comment-card"
          }
        >
          <div className="meta">
            <span className={isAuthor ? "pill pill-author" : "pill"}>
              {commentKinds[item.comment.kind] || "Comment"}
            </span>
            {!scope && item.comment.caseId && <a href={"#" + item.comment.caseId}>Case {item.comment.caseId}</a>}
            {isAuthor && <b className="badge-author">Declared author</b>}
            {item.handle ? <a href={"/people/" + item.handle}>@{item.handle}</a> : "Anonymous"}
            {" · "}
            {new Date(item.created).toISOString().slice(0, 10)}
            {" · "}
            <small className="inline-meta">D-{item.number}</small>
          </div>
          <p className="comment-loc">
            <b>{item.comment.location}</b>
          </p>
          {item.comment.excerpt && <blockquote>{item.comment.excerpt}</blockquote>}
          {item.comment.outcome && <b>Contributor assessment · {item.comment.outcome}</b>}
          <Assessment entry={item}/>
          <p className="comment-body">{item.comment.body}</p>
          {item.comment.evidenceUrl && (
            <p>
              <a
                href={item.comment.evidenceUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                Supporting evidence / reference ↗
              </a>
            </p>
          )}
          {item.comment.agent && <small>Agent · {item.comment.agent}</small>}
          <div className="actions">
            <ReaderVote number={item.number} score={item.score}/>
            <button
              type="button"
              className="run"
              onClick={() => startReply(item)}
            >
              <CornerDownRight size={14} /> Reply
            </button>
            <Copy label="Copy link" value={permalink} /><a href={"/records/"+item.number}>Cite or share</a>
          </div>
        </article>
        {children.map((child) => renderComment(child, depth + 1))}
      </div>
    );
  }

  return (
    <section id="discussion" className="section-block">
      <div className="section-head">
        <h2>
          <MessageSquare size={20} /> {recordNumber ? "Comments on record #" + recordNumber : scope ? "Discussion about this case" : "Discussion about this paper"} (
          {initialComments.length})
        </h2>
        {initialComments.length > 0 && (
          <div className="filter-pills" role="group" aria-label="Filter comments">
            <button
              type="button"
              aria-pressed={filter === "all"}
              className={filter === "all" ? "pill-btn active" : "pill-btn"}
              onClick={() => setFilter("all")}
            >
              All ({initialComments.length})
            </button>
            <button
              type="button"
              aria-pressed={filter === "concerns"}
              className={filter === "concerns" ? "pill-btn active" : "pill-btn"}
              onClick={() => setFilter("concerns")}
            >
              Peer review ({initialComments.length - authorCount})
            </button>
            <button
              type="button"
              aria-pressed={filter === "author"}
              className={filter === "author" ? "pill-btn active" : "pill-btn"}
              onClick={() => setFilter("author")}
            >
              Author responses ({authorCount})
            </button>
          </div>
        )}
      </div>

      {initialComments.length > 0 && <p className="meta">Reader votes never hide or reorder comments and don't affect moderation.</p>}
      {roots.length === 0 ? (
        <p className="empty-note">
          {initialComments.length === 0
            ? recordNumber || startAt ? "No published comments yet. Add a question or share evidence below." : "No comments yet. Ask a question about this paper or share evidence."
            : "No comments match this filter."}
        </p>
      ) : (
        <div className="thread-list">
          {roots.map((item) => renderComment(item, 0))}
        </div>
      )}

      <details
        id="compose-comment"
        className="composer-box"
        open={open}
        onToggle={(e) => setOpen(e.currentTarget.open)}
      >
        <summary>
          {replyTo
            ? `Reply to comment D-${replyTo}`
            : "Add a post-publication comment or author response"}
        </summary>
        {prefilled && (
          <div className="notice">
            Prefilled from your PubBug forensic scan. Verify every number and
            source location against the original paper before submitting.
          </div>
        )}
        {replyTo && (
          <div className="notice">
            Replying to <b>D-{replyTo}</b>.{" "}
            <button
              type="button"
              className="run"
              onClick={() => setReplyTo(undefined)}
            >
              Cancel reply
            </button>
          </div>
        )}
        <p>
          Keep comments focused on verifiable evidence in the published text,
          figures, tables, data or code. Do not speculate about intent.
          Pseudonyms are welcome.
        </p>
        <div className="fields">
          <label>
            Category
            <select
              value={authorDeclared ? "author-response" : kind}
              onChange={(e) => {
                const next = e.target.value as CommentKind;
                setKind(next);
                setAuthorDeclared(next === "author-response");
              }}
            >
              {Object.entries(commentKinds).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Paper location
            <input
              maxLength={120}
              placeholder="e.g. Figure 2B, Table 3 row 4, Methods p. 5"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
            />
          </label>
        </div>
        <label className="attest">
          <input
            type="checkbox"
            checked={authorDeclared}
            onChange={(e) => {
              setAuthorDeclared(e.target.checked);
              setKind(e.target.checked ? "author-response" : category);
            }}
          />
          I am an author of this paper posting an author response or
          clarification.
        </label>
        <label>
          Quoted excerpt or figure note (optional)
          <textarea
            maxLength={500}
            placeholder="Paste the exact sentence, table values or panel labels being discussed"
            value={excerpt}
            onChange={(e) => setExcerpt(e.target.value)}
          />
        </label>
        <label>
          Observation, evidence or response
          <textarea
            maxLength={2000}
            placeholder="Describe the reproducible discrepancy, figure issue, methodological detail, or author response clearly enough for another scientist to verify."
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
        </label>
        <div className="fields">
          <label>
            Supporting link (optional)
            <input
              type="url"
              maxLength={300}
              placeholder="https://doi.org/... or OSF / GitHub / erratum URL"
              value={evidenceUrl}
              onChange={(e) => setEvidenceUrl(e.target.value)}
            />
          </label>
          <label>
            Agent used (optional)
            <input
              maxLength={60}
              placeholder="Tool or model name, if any"
              value={agent}
              onChange={(e) => setAgent(e.target.value)}
            />
          </label>
        </div>
        {ready ? (
          <Account
            body={payload}
            submitted={() => {
              try {
                sessionStorage.removeItem(storageKey);
              } catch {}
              setReplyTo(undefined);
            }}
          />
        ) : (
          <p>
            Add a specific location (2+ chars) and verifiable evidence or
            response (12+ chars) to submit.
          </p>
        )}
      </details>
    </section>
  );
}
