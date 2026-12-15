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
import { findCase } from "@/lib/registry";
import type { Draft } from "@/lib/proof";
import { Replay } from "./Replay";

type Job = { number: number; parent?: Draft } & (
  | { draft: Draft; finding?: never; comment?: never }
  | (ReviewData & { draft?: never; comment?: never })
  | { comment: CommentData; draft?: never; finding?: never }
);
type State = {
  exercise?: { a: number; b: number; c: number };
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
    api()
      .then((r) => set(r.handle))
      .catch(() => warn("Could not load your account. Reload this page."));
  }, []);

  async function run(cmd: Record<string, unknown>, nextOffset = 0) {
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
        const result = await api({ ...cmd, as: user });
        say(
          result.qualified
            ? "Moderator check passed."
            : result.status === "pending"
              ? "Vote recorded. More votes are needed."
              : result.status === "published"
                ? "Vote recorded. The submission is now public."
                : "Vote recorded. The submission was returned to its author.",
        );
        load(undefined);
      }
      const next = await api({ op: "desk", as: user, offset: nextOffset });
      select(0);
      load(next);
    } catch (e) {
      warn((e as Error).message);
    } finally {
      wait(false);
    }
  }

  useEffect(() => {
    if (user) run({ op: "desk" }, 0);
  }, [user]);

  const test = data?.exercise;
  const item = data?.work?.[index];
  const original = item?.finding ? findCase(item.finding) : undefined;
  const draft = item?.draft || item?.parent || original;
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
        <Account joined={set} />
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
        <p role="alert">
          {error}{" "}
          <button className="run" onClick={() => location.reload()}>
            Reload
          </button>
        </p>
      )}
      {message && (
        <p className="output" role="status">
          {message}
        </p>
      )}
      {busy && <p>Loading…</p>}
      {test ? (
        <form
          className="panel"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            run({
              op: "qualify",
              answers: [
                Number(f.get("sum")),
                Number(f.get("percent")),
                f.get("interpret"),
              ],
            });
          }}
        >
          <h2>Practice check</h2>
          <p>
            These are fictional examples. Answer all three to unlock the
            moderation queue.
          </p>
          <label>
            Two separate groups have {test.a} and {test.b} participants. What is
            the combined count?
            <input required name="sum" type="number" />
          </label>
          <label>
            What percentage is {test.c} out of 20? Enter the number without a
            percent sign.
            <input required name="percent" type="number" />
          </label>
          <label>
            A paper reports a percentage that does not match the counts. What
            follows?
            <select name="interpret" required defaultValue="">
              <option disabled value="">
                Choose one
              </option>
              <option value="ignore">
                Accept the percentage because the paper passed peer review.
              </option>
              <option value="check">
                Check the denominator, weighting, rounding and corrections
                before drawing conclusions.
              </option>
              <option value="intent">
                A mismatch establishes deliberate manipulation.
              </option>
            </select>
          </label>
          <button disabled={busy}>Check answers</button>
        </form>
      ) : item && (draft || item.comment) ? (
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
              {item.comment.agent && <small>Agent · {item.comment.agent}</small>}
            </>
          ) : draft ? (
            <>
              <h2>
                {original?.title ||
                  ("meta" in draft && draft.meta?.paperTitle) ||
                  draft.doi}
              </h2>
              <p>{draft.location}</p>
              <blockquote>{draft.excerpt}</blockquote>
              <p>{draft.assumption}</p>
              {original?.question && (
                <p className="question">{original.question}</p>
              )}
              <div className="actions">
                <a
                  target="_blank"
                  rel="noreferrer"
                  href={
                    original?.source ||
                    ("meta" in draft && draft.meta?.source) ||
                    source(draft.doi)
                  }
                >
                  Read original ↗
                </a>
                <Replay key={item.number} proof={draft.proof} defaultOpen />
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
                  Agent · {item.draft ? item.draft.agent : item.agent}
                </small>
              )}
            </>
          ) : null}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              run({
                op: "decide",
                number: item.number,
                independent: true, reproduced:f.get("reproduced")==="on",
                reason: f.get("reason"),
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
          </form>
        </article>
      ) : data ? (
        <section className="panel">
          <h2>You’re caught up</h2>
          <p>
            No eligible submissions are waiting for moderation. You can still
            verify or challenge a published finding.
          </p>
          <a href="/community">Browse open findings →</a>
        </section>
      ) : null}
    </>
  );
}
