"use client";
import { useEffect, useState } from "react";
import { Account, api } from "./Account";
import { source, reasons, type ReviewData } from "@/lib/community";
import { findCase } from "@/lib/registry";
import type { Draft } from "@/lib/proof";
import { Replay } from "./Explorer";
type Job = { number: number; parent?: Draft } & (
  | { draft: Draft; finding?: never }
  | (ReviewData & { draft?: never })
);
type State = {
  exercise?: { a: number; b: number; c: number };
  available: number;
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
  async function run(cmd: Record<string, unknown>) {
    wait(true);
    warn("");
    say("");
    try {
      if (cmd.op !== "desk") {
        const result = await api({ ...cmd, as: user });
        say(
          result.qualified
            ? "Reviewer check passed."
            : result.status === "pending"
              ? "Vote recorded. More reviews are needed."
              : result.status === "published"
                ? "Vote recorded. The submission is now public."
                : "Vote recorded. The submission was returned to its author.",
        );
        load(undefined);
      }
      const next = await api({ op: "desk", as: user });
      select(0);
      load(next);
    } catch (e) {
      warn((e as Error).message);
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    if (user) run({ op: "desk" });
  }, [user]);
  const test = data?.exercise;
  const item = data?.work?.[index];
  const original = item?.finding ? findCase(item.finding) : undefined;
  const draft = item?.draft || item?.parent || original;
  return (
    <>
      {user === null ? (
        <Account joined={set} />
      ) : user ? (
        <p>
          Reviewing as <b>@{user}</b> · <a href="/me">My work</a>
        </p>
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
            These are fictional examples. Answer all three to unlock the queue.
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
      ) : item && draft ? (
        <article key={item.number}>
          <div className="meta">
            <span>
              {item.draft
                ? "Report"
                : item.action === "Verify"
                  ? "Verification"
                  : "Challenge"}
            </span>
            #{item.number} · {data?.available} available
          </div>
          <h2>{original?.title || draft.doi}</h2>
          <p>{draft.location}</p>
          <blockquote>{draft.excerpt}</blockquote>
          <p>{draft.assumption}</p>
          <div className="actions">
            <a
              target="_blank"
              rel="noreferrer"
              href={original?.source || source(draft.doi)}
            >
              Read original ↗
            </a>
            <Replay proof={draft.proof} />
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
            <small>Agent · {item.draft ? item.draft.agent : item.agent}</small>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              run({
                op: "decide",
                number: item.number,
                independent: true,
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
            <div className="actions">
              <button disabled={busy}>Record decision</button>
              {data && data.work.length > 1 ? (
                <button
                  type="button"
                  className="run"
                  onClick={() => select((index + 1) % data.work.length)}
                >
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
            No eligible submissions are waiting for you. You can still check a
            published finding.
          </p>
          <a href="/community">Browse open questions →</a>
        </section>
      ) : null}
    </>
  );
}
