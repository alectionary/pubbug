"use client";
import { useEffect, useState } from "react";
import { Account, api } from "./Account";
import {
  source,
  reasons,
  commentKinds,
  paperLink,
  type ReviewData,
  type CommentData,
} from "@/lib/community";
import type { moderationTarget } from "@/lib/moderation-desk";
import type { Draft } from "@/lib/proof";
import { Replay } from "./Replay";

type Job = { number: number; parent?: Draft; original?: ReturnType<typeof moderationTarget> } & (
  | { draft: Draft; finding?: never; comment?: never }
  | (ReviewData & { draft?: never; comment?: never })
  | { comment: CommentData; draft?: never; finding?: never }
);
type State = {
  termsRequired?: boolean;
  available: number;
  offset?: number;
  work: Job[];
};

export function Desk() {
  const [user, set] = useState<string | null>(),
    [data, load] = useState<State>(),
    [busy, wait] = useState(false),
    [error, warn] = useState(""),
    [message, say] = useState(""),
    [index, select] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      let handle: string | null;
      try {
        const r = await api();
        if (cancelled) return;
        handle = r.handle;
        set(handle);
      } catch {
        if (!cancelled) warn("Could not load your account. Reload this page.");
        return;
      }
      if (!handle) return;
      wait(true);
      warn("");
      say("");
      try {
        const next = await api({ op: "desk", as: handle, offset: 0 });
        if (!cancelled) {
          select(0);
          load(next);
        }
      } catch (e) {
        if (!cancelled) warn(e instanceof Error ? e.message : String(e));
      } finally {
        if (!cancelled) wait(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function run(cmd: Record<string, unknown>, nextOffset = 0, asUser = user) {
    wait(true);
    warn("");
    say("");
    try {
      if (cmd.op === "logout") {
        await api({ op: "logout" });
        set(null);
        load(undefined);
        return;
      }
      if (cmd.op !== "desk") {
        const result = await api({ ...cmd, as: asUser });
        say(
          result.qualified
            ? "Reviewer responsibilities accepted."
            : result.status === "declined"
              ? "Vote recorded. The entry was removed and returned to its author."
              : result.reviewState === "verified"
                ? "Vote recorded. Promoted to verified peer consensus."
                : "Vote recorded. Entry remains live and open for more peer checks.",
        );
        load(undefined);
      }
      const next = await api({ op: "desk", as: asUser, offset: nextOffset });
      select(0);
      load(next);
    } catch (e) {
      warn((e as Error).message);
    } finally {
      wait(false);
    }
  }

  const item = data?.work?.[index];
  const original = item?.original;
  const draft = item?.draft || item?.parent || original;
  const unavailable = !!item && !draft && !item.comment;
  const currentOffset = data?.offset || 0;

  function skip() {
    if (!data) return;
    if (index + 1 < data.work.length) {
      select(index + 1);
    } else if (data.available > data.work.length) {
      const nextOffset =
        currentOffset + data.work.length < data.available
          ? currentOffset + data.work.length
          : 0;
      void run({ op: "desk" }, nextOffset);
    } else {
      select(0);
    }
  }

  return (
    <>
      {user === null ? (
        <Account joined={(handle) => { set(handle); void run({ op: "desk" }, 0, handle); }} />
      ) : user ? (
        <div className="actions">
          <span>
            Moderating as <b>@{user}</b>
          </span>
          <a href="/me">My work</a>
          <button
            type="button"
            className="run"
            disabled={busy}
            onClick={() => run({ op: "logout" })}
          >
            Sign out
          </button>
        </div>
      ) : null}
      {error && (
        <div role="alert" className="notice">
          <p>{error}</p>
          <div className="actions" style={{ marginTop: 8 }}>
            <button
              type="button"
              className="run"
              disabled={busy}
              onClick={async () => {
                warn("");
                if (user) {
                  await run({ op: "desk" }, currentOffset);
                  return;
                }
                try {
                  const r = await api();
                  set(r.handle);
                  if (r.handle) await run({ op: "desk" }, 0, r.handle);
                } catch {
                  warn("Could not load your account. Try again.");
                }
              }}
            >
              Try again
            </button>
          </div>
        </div>
      )}
      {message && (
        <p className="output" role="status">
          {message}
        </p>
      )}
      {busy && <p>Loading…</p>}
      {data?.termsRequired ? (
        <form className="panel" onSubmit={e=>{
          e.preventDefault();
          const fields=new FormData(e.currentTarget);
          void run({op:"qualify",confidentiality:fields.has("confidentiality"),scope:fields.has("scope")});
        }}>
          <h2>Before reviewing a report</h2>
          <p>Reviewers can see private submissions. Only review work you can assess independently. You can skip any submission.</p>
          <label className="attest"><input required type="checkbox" name="confidentiality"/>I will keep submissions private and won't paste them into external tools.</label>
          <label className="attest"><input required type="checkbox" name="scope"/>I will check primary sources, disclose conflicts by stepping aside and stay within my expertise.</label>
          <button disabled={busy}>Open moderation queue</button>
        </form>
      ) : item ? (
        <article key={item.number} className="card">
          <div className="meta">
            <span className="pill">
              {item.draft
                ? "Report"
                : item.comment
                  ? commentKinds[item.comment.kind] || "Comment"
                  : item.action === "Verify"
                    ? "Verification"
                    : "Challenge"}
            </span>
            #{item.number} · {currentOffset + index + 1} of {data?.available}{" "}
            available
          </div>
          {item.comment ? (
            <>
              <h2>{item.comment.meta?.paperTitle || item.comment.doi}</h2>
              <p>
                <b>{item.comment.location}</b> · {item.comment.doi}
              </p>
              {item.comment.authorDeclared && (
                <p className="notice">
                  Contributor declared they are an author of this paper.
                </p>
              )}
              {item.comment.excerpt && <blockquote>{item.comment.excerpt}</blockquote>}
              {item.comment.outcome && <p>Claim · {item.comment.outcome}. Check the source, reasoning and outcome before voting.</p>}
              <p>{item.comment.body}</p>
              {item.comment.evidenceUrl && (
                <p>
                  Evidence link:{" "}
                  <a
                    target="_blank"
                    rel="noreferrer"
                    href={item.comment.evidenceUrl}
                  >
                    {item.comment.evidenceUrl} ↗
                  </a>
                </p>
              )}
              <div className="actions">
                <a
                  target="_blank"
                  rel="noreferrer"
                  href={item.comment.meta?.source || source(item.comment.doi)}
                >
                  Read original ↗
                </a>
                <a target="_blank" rel="noreferrer" href={paperLink(item.comment.doi)}>
                  Paper dossier ↗
                </a>
              </div>
              {item.comment.agent && <small>Tool used · {item.comment.agent}</small>}
            </>
          ) : draft ? (
            <>
              <h2>
                {original?.title ||
                  (item.draft || item.parent)?.meta?.paperTitle ||
                  draft.doi}
              </h2>
              <p>{draft.location}</p>
              <blockquote>{draft.excerpt}</blockquote>
              <p>{draft.assumption}</p>
              {original?.revisionNote && <p>Revision · {original.revisionNote}</p>}
              {original?.question && (
                <p className="question">{original.question}</p>
              )}
              <div className="actions">
                <a
                  target="_blank"
                  rel="noreferrer"
                  href={
                    original?.source ||
                    (item.draft || item.parent)?.meta?.source ||
                    source(draft.doi)
                  }
                >
                  Read original ↗
                </a>
                {draft.proof && <Replay key={item.number} proof={draft.proof} defaultOpen />}
              </div>
              {item.finding && (
                <>
                  <h3>Submitted working</h3>
                  <p>{item.independentCalculation}</p>
                  <h3>Evidence and assumptions</h3>
                  <p>{item.evidence}</p>
                </>
              )}
              {(item.draft ? item.draft.agent : item.agent) && (
                <small>
                  Tool used · {item.draft ? item.draft.agent : item.agent}
                </small>
              )}
            </>
          ) : (
            <p role="status">The original version of {item.finding} is unavailable. Skip this submission until the source can be checked.</p>
          )}
          {unavailable ? <button type="button" disabled={busy || data?.available === 1} onClick={skip}>Skip</button> : <form
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              void run({
                op: "decide",
                number: item.number,
                independent: true, reproduced:f.get("reproduced")==="on",
                reason: f.get("reason"), basis:f.get("basis"),
              });
            }}
          >
            <label>
              Is this contribution supported by the source?
              <select required name="reason" defaultValue="">
                <option disabled value="">
                  Choose a decision
                </option>
                <option value="supported">
                  Approve · Source and working support this contribution
                </option>
                {Object.entries(reasons).map(([v, label]) => (
                  <option key={v} value={v}>
                    Decline · {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Source and reason for your decision
              <textarea name="basis" required minLength={12} maxLength={600} placeholder="Cite the table, passage or missing evidence and explain your decision."/>
            </label>
            <small>Saved privately with your vote. Leave out personal information.</small>
            <label className="attest">
              <input required type="checkbox" />I checked the evidence
              independently and have no conflict of interest.
            </label>
            <label className="attest"><input type="checkbox" name="reproduced"/>I also reproduced the numerical result from the source (optional, approvals only).</label>
            <div className="actions">
              <button disabled={busy}>Record decision</button>
              {data && data.available > 1 ? (
                <button type="button" className="run" onClick={skip}>
                  Skip
                </button>
              ) : (
                <a href="/community">Skip</a>
              )}
            </div>
          </form>}
        </article>
      ) : data ? (
        <section className="panel">
          <h2>You're caught up</h2>
          <p>
            No eligible submissions are waiting for moderation. You can still
            verify or challenge a published finding.
          </p>
          <a href="/community">Browse open findings</a>
        </section>
      ) : null}
    </>
  );
}
