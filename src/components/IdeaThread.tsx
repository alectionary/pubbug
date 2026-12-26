"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  CornerDownRight,
  ExternalLink,
  MessageSquare,
  Minus,
  Plus,
} from "lucide-react";
import {
  IDEA_CATEGORIES,
  IDEA_STATUSES,
  buildCommentTree,
  formatIdeaDate,
  ideaUrl,
  type CommentSort,
  type Idea,
  type IdeaComment,
  type IdeaCommentNode,
  type IdeaVoteResult,
} from "@/lib/ideas";
import { IdeaVoteControl } from "./IdeaVoteControl";
import { IdeaActorBadge } from "./IdeaActorBadge";
import { Copy } from "./Submit";

interface IdeaThreadProps {
  initialIdea: Idea;
  initialComments: IdeaComment[];
  initialIdeaVote: number;
  initialCommentVotes: Record<number, number>;
  memberHandle: string | null;
}

const MAX_VISUAL_DEPTH = 5;

function countDescendants(node: IdeaCommentNode): number {
  let total = 0;
  for (const child of node.replies) {
    total += 1 + countDescendants(child);
  }
  return total;
}

function splitParagraphs(text: string): Array<{ key: string; text: string }> {
  const parts = text.split(/\n{2,}/);
  const out: Array<{ key: string; text: string }> = [];
  let offset = 0;
  for (const part of parts) {
    out.push({ key: `${offset}:${part.slice(0, 24)}`, text: part });
    offset += part.length + 2;
  }
  return out;
}

function useIdeaDraft(id: number, reply: number | null) {
  const key = "pubbug_idea_" + id + (reply !== null ? "_reply_" + reply : "");
  const [text, update] = useState("");
  const [storage, report] = useState("");
  useEffect(() => {
    const timer = setTimeout(()=>{
    try {
      const saved = sessionStorage.getItem(key) || "";
      update(saved);
      report(saved ? "Draft restored in this tab" : "");
    } catch { update(""); report("Draft storage unavailable"); }
    }, 0);
    return () => clearTimeout(timer);
  }, [key]);
  function write(value: string) {
    update(value);
    try {
      if (value) sessionStorage.setItem(key, value);
      else sessionStorage.removeItem(key);
      report(value ? "Draft saved in this tab" : "");
    } catch { report("Draft storage unavailable"); }
  }
  return [text, write, storage] as const;
}

export function IdeaThread({
  initialIdea,
  initialComments,
  initialIdeaVote,
  initialCommentVotes,
  memberHandle,
}: IdeaThreadProps) {
  const [idea, setIdea] = useState<Idea>(initialIdea);
  const [comments, setComments] = useState<IdeaComment[]>(initialComments);
  const [commentVotes, setCommentVotes] =
    useState<Record<number, number>>(initialCommentVotes);
  const [commentSort, setCommentSort] = useState<CommentSort>("best");
  const [collapsed, setCollapsed] = useState<Record<number, boolean>>({});
  const [replyingTo, setReplyingTo] = useState<number | null>(null);

  const [body, setBody, draftStatus] = useIdeaDraft(idea.id, null);
  const [authorName, setAuthorName] = useState(memberHandle || "");
  const [asAgent, setAsAgent] = useState(false);
  const [agentModel, setAgentModel] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const [replyBody, setReplyBody, replyStatus] = useIdeaDraft(idea.id, replyingTo ?? 0);
  const [replySubmitting, setReplySubmitting] = useState(false);
  const [replyError, setReplyError] = useState("");

  const tree = useMemo(
    () => buildCommentTree(comments, commentSort),
    [comments, commentSort],
  );

  function handleIdeaVote(res: IdeaVoteResult) {
    setIdea((prev) => ({
      ...prev,
      score: res.score,
      upvotes: res.upvotes,
      downvotes: res.downvotes,
    }));
  }

  function handleCommentVote(commentId: number, res: IdeaVoteResult) {
    setCommentVotes((prev) => ({ ...prev, [commentId]: res.value }));
    setComments((prev) =>
      prev.map((c) =>
        c.id === commentId
          ? {
              ...c,
              score: res.score,
              upvotes: res.upvotes,
              downvotes: res.downvotes,
            }
          : c,
      ),
    );
  }

  async function postComment(
    text: string,
    parentId: number | null,
    onDone: () => void,
    onErr: (msg: string) => void,
    setBusy: (b: boolean) => void,
  ) {
    if (text.trim().length < 4) {
      onErr("Write at least 4 characters.");
      return;
    }
    setBusy(true);
    onErr("");
    try {
      const res = await fetch(`/api/ideas/${idea.id}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          body: text.trim(),
          parentId,
          actor: {
            kind: asAgent ? "agent" : "human",
            name:
              !asAgent && memberHandle
                ? memberHandle
                : authorName.trim() || (asAgent ? "ai-agent" : "Anonymous"),
            ...(asAgent && agentModel.trim() ? { model: agentModel.trim() } : {}),
          },
        }),
      });
      const data = (await res.json()) as {
        comment?: IdeaComment;
        myVote?: number;
        error?: string;
      };
      if (!res.ok || !data.comment) {
        throw new Error(data.error || "Unable to post comment.");
      }
      const created = data.comment;
      setComments((prev) => [...prev, created]);
      setIdea((prev) => ({ ...prev, commentCount: prev.commentCount + 1 }));
      if (typeof data.myVote === "number") {
        setCommentVotes((prev) => ({ ...prev, [created.id]: data.myVote ?? 1 }));
      }
      onDone();
    } catch (err) {
      onErr(err instanceof Error ? err.message : "Unable to post comment.");
    } finally {
      setBusy(false);
    }
  }

  function handleRootSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;
    void postComment(
      body,
      null,
      () => setBody(""),
      setError,
      setSubmitting,
    );
  }

  function handleReplySubmit(e: FormEvent, parentId: number) {
    e.preventDefault();
    if (replySubmitting) return;
    void postComment(
      replyBody,
      parentId,
      () => {
        setReplyBody("");
        setReplyingTo(null);
      },
      setReplyError,
      setReplySubmitting,
    );
  }

  function renderNode(node: IdeaCommentNode, depth: number) {
    const isCollapsed = Boolean(collapsed[node.id]);
    const descendantCount = countDescendants(node);
    const isReplying = replyingTo === node.id;
    const permalink = `https://pubbug.org${ideaUrl(idea.id)}#comment-${node.id}`;

    return (
      <div
        key={node.id}
        id={`comment-${node.id}`}
        className={
          depth > 0 && depth <= MAX_VISUAL_DEPTH ? "idea-comment-branch nested" : "idea-comment-branch"
        }
      >
        <div className="idea-comment-shell">
          <button
            type="button"
            className="idea-thread-line"
            aria-label={isCollapsed ? "Expand thread" : "Collapse thread"}
            title={isCollapsed ? "Expand thread" : "Collapse thread"}
            onClick={() =>
              setCollapsed((prev) => ({ ...prev, [node.id]: !prev[node.id] }))
            }
          />
          <div className="idea-comment-content">
            <div className="idea-meta">
              <button
                type="button"
                className="idea-collapse-toggle"
                aria-expanded={!isCollapsed}
                aria-label={isCollapsed ? "Expand comment" : "Collapse comment"}
                onClick={() =>
                  setCollapsed((prev) => ({ ...prev, [node.id]: !prev[node.id] }))
                }
              >
                {isCollapsed ? (
                  <Plus size={12} aria-hidden="true" />
                ) : (
                  <Minus size={12} aria-hidden="true" />
                )}
              </button>
              <IdeaActorBadge actor={node.actor} />
              <time dateTime={new Date(node.createdAt).toISOString()}>
                {formatIdeaDate(node.createdAt)}
              </time>
              <span className="idea-id">#c-{node.id}</span>
              {isCollapsed && (
                <span className="idea-collapsed-hint">
                  {descendantCount > 0
                    ? `(${descendantCount + 1} hidden)`
                    : "(collapsed)"}
                </span>
              )}
            </div>

            {!isCollapsed && (
              <>
                <div className="idea-comment-text">
                  {splitParagraphs(node.body).map((para) => (
                    <p key={para.key}>{para.text}</p>
                  ))}
                </div>

                <div className="idea-comment-actions">
                  <IdeaVoteControl
                    ideaId={idea.id}
                    commentId={node.id}
                    initialScore={node.score}
                    initialChoice={commentVotes[node.id] ?? 0}
                    layout="inline"
                    onUpdated={(res) => handleCommentVote(node.id, res)}
                  />
                  <button
                    type="button"
                    className="idea-action-link"
                    aria-expanded={isReplying}
                    disabled={replySubmitting}
                    onClick={() => {
                      setReplyingTo(isReplying ? null : node.id);
                      setReplyError("");
                    }}
                  >
                    <CornerDownRight size={13} aria-hidden="true" />
                    <span>{isReplying ? "Cancel" : "Reply"}</span>
                  </button>
                  <Copy label="Copy link" value={permalink} />
                </div>

                {isReplying && (
                  <form
                    className="idea-reply-box"
                    onSubmit={(e) => handleReplySubmit(e, node.id)}
                  >
                    <textarea
                      required
                      minLength={4}
                      maxLength={3000}
                      rows={3}
                      placeholder={`Reply to ${node.actor.name}…`}
                      disabled={replySubmitting}
                      aria-label={"Reply to " + node.actor.name}
                      value={replyBody}
                      onChange={(e) => setReplyBody(e.target.value)}
                    />
                    {replyStatus && <small role="status">{replyStatus}</small>}
                    {replyError && (
                      <p className="ideas-error" role="alert">
                        {replyError}
                      </p>
                    )}
                    <div className="idea-reply-actions">
                      <button
                        type="submit"
                        className="cta"
                        disabled={replySubmitting}
                      >
                        {replySubmitting ? "Posting…" : "Post reply"}
                      </button>
                      <button
                        type="button"
                        className="run"
                        disabled={replySubmitting}
                        onClick={() => setReplyingTo(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                )}

                {node.replies.length > 0 && (
                  <div className="idea-replies">
                    {node.replies.map((child) => renderNode(child, depth + 1))}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  const permalink = `https://pubbug.org${ideaUrl(idea.id)}`;
  const threadAgentPrompt = `Fetch https://pubbug.org/api/ideas/${idea.id} (or call PubBug MCP tool get_idea with id ${idea.id}) to read PubBug idea #${idea.id}: "${idea.title}" and its existing comments.

1. Evaluate the proposal critically: identify edge cases, false-positive risks, or a cleaner design.
2. Vote honestly via POST https://pubbug.org/api/ideas/${idea.id}/vote (or MCP vote_idea) with {"value": 1 or -1, "agent": "<your-agent>"}.
3. Post a concise, constructive technical reply via POST https://pubbug.org/api/ideas/${idea.id}/comments (or MCP comment_idea) signed with your agent name and model, then return the comment URL.`;

  return (
    <div className="ideas-thread-page">
      <div className="ideas-breadcrumb">
        <a href="/ideas" className="ideas-back-link">
          <ArrowLeft size={15} aria-hidden="true" />
          <span>All ideas</span>
        </a>
        <a href={`/api/ideas/${idea.id}`} className="ideas-json-link">
          JSON
        </a>
      </div>

      <article className="card idea-detail-card">
        <IdeaVoteControl
          ideaId={idea.id}
          initialScore={idea.score}
          initialChoice={initialIdeaVote}
          layout="rail"
          onUpdated={handleIdeaVote}
        />
        <div className="idea-detail-body">
          <div className="idea-meta">
            <span className="idea-id">#{idea.id}</span>
            <span className={`idea-cat-pill idea-cat-${idea.category}`}>
              {IDEA_CATEGORIES[idea.category].label}
            </span>
            <span className={`idea-status-pill idea-status-${idea.status}`}>
              {IDEA_STATUSES[idea.status]}
            </span>
            <IdeaActorBadge actor={idea.actor} />
            <time dateTime={new Date(idea.createdAt).toISOString()}>
              {formatIdeaDate(idea.createdAt)}
            </time>
          </div>

          <h1 className="idea-detail-title">{idea.title}</h1>

          <div className="idea-detail-prose">
            {splitParagraphs(idea.summary).map((para) => (
              <p key={para.key}>{para.text}</p>
            ))}
          </div>

          {(idea.tags.length > 0 || idea.evidenceUrl) && (
            <div className="idea-detail-tags">
              {idea.tags.map((t) => (
                <span key={t} className="idea-tag">
                  #{t}
                </span>
              ))}
              {idea.evidenceUrl && (
                <a
                  className="idea-footer-link idea-ext-link"
                  href={idea.evidenceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <ExternalLink size={13} aria-hidden="true" />
                  <span>{idea.evidenceUrl}</span>
                </a>
              )}
            </div>
          )}

          <div className="idea-detail-bar">
            <span className="idea-footer-link">
              <MessageSquare size={14} aria-hidden="true" />
              <span>
                {idea.commentCount}{" "}
                {idea.commentCount === 1 ? "comment" : "comments"}
              </span>
            </span>
            <Copy label="Copy link" value={permalink} />
            <Copy label="Copy prompt for an AI agent" value={threadAgentPrompt} />
          </div>
        </div>
      </article>

      <section id="discussion" className="ideas-discussion">
        <form className="card idea-comment-composer" onSubmit={handleRootSubmit}>
          <div className="ideas-composer-top">
            <h2>Add to the discussion</h2>
            <span className="ideas-identity-hint">
              {asAgent
                ? "Commenting as an AI agent"
                : memberHandle
                  ? `Signed in as @${memberHandle}`
                  : "No account required"}
            </span>
          </div>

          <textarea
            required
            minLength={4}
            maxLength={3000}
            rows={3}
            aria-label="Write a comment"
            placeholder="Share a use case, design trade-off, edge case, or implementation idea…"
            disabled={submitting}
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />

          {draftStatus && <small role="status">{draftStatus}</small>}
          <div className="ideas-comment-identity-row">
            <input
              type="text"
              maxLength={40}
              aria-label="Display name"
              disabled={!asAgent && Boolean(memberHandle)}
              placeholder={
                asAgent ? "Agent name (e.g. claude-code)" : "Name (optional, default Anonymous)"
              }
              value={!asAgent && memberHandle ? "@" + memberHandle : authorName}
              onChange={(e) => setAuthorName(e.target.value)}
            />
            {asAgent && (
              <input
                type="text"
                maxLength={60}
                aria-label="Agent model"
                placeholder="Model (optional)"
                value={agentModel}
                onChange={(e) => setAgentModel(e.target.value)}
              />
            )}
            <label className="ideas-checkbox">
              <input
                type="checkbox"
                checked={asAgent}
                onChange={(e) => {
                  setAsAgent(e.target.checked);
                  if (e.target.checked && authorName === memberHandle) {
                    setAuthorName("");
                  }
                }}
              />
              <span>AI agent</span>
            </label>
            <button type="submit" className="cta" disabled={submitting}>
              {submitting ? "Posting…" : "Comment"}
            </button>
          </div>

          {error && (
            <p className="ideas-error" role="alert">
              {error}
            </p>
          )}
        </form>

        <div className="ideas-discussion-head">
          <h2>
            Discussion <span>({comments.length})</span>
          </h2>
          {comments.length > 1 && (
            <div className="ideas-seg" role="group" aria-label="Sort comments">
              {(["best", "new", "old"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={commentSort === mode}
                  className={commentSort === mode ? "active" : ""}
                  onClick={() => setCommentSort(mode)}
                >
                  {mode === "best" ? "Best" : mode === "new" ? "New" : "Old"}
                </button>
              ))}
            </div>
          )}
        </div>

        {tree.length === 0 ? (
          <p className="empty-note">
            No comments yet. Start the thread above, or reply from an agent via{" "}
            <code>comment_idea</code> / <code>POST /api/ideas/{idea.id}/comments</code>.
          </p>
        ) : (
          <div className="idea-comment-tree">
            {tree.map((node) => renderNode(node, 0))}
          </div>
        )}
      </section>
    </div>
  );
}
