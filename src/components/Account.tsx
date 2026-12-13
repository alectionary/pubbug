"use client";
import { useEffect, useId, useState } from "react";
import {
  reasons,
  link,
  publicData,
  type Entry,
  type ReviewData,
} from "@/lib/community";
import type { Draft } from "@/lib/proof";

type AccountState = {
  qualified?: boolean;
  handle: string | null;
  entries: Entry[];
};

const RESUBMIT_DRAFT_KEY = "pubbug_resubmit_draft";
const RESUBMIT_REVIEW_KEY = "pubbug_resubmit_review";

export async function api(data?: object) {
  const response = await fetch(
    "/api/account",
    data
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        }
      : { cache: "no-store" },
  );
  const result = await response.json();
  if (!response.ok) throw Error(result.error || "Please try again.");
  return result;
}

export function Account({
  body,
  joined,
  submitted,
}: {
  joined?: (handle: string) => void;
  submitted?: () => void;
  body?: { draft: Draft } | ReviewData;
}) {
  const pwId = useId();
  const [user, set] = useState<AccountState>(),
    [error, warn] = useState(""),
    [busy, wait] = useState(false),
    [login, switchMode] = useState(!body),
    [showPassword, setShowPassword] = useState(false),
    [receipt, record] = useState<{ number: number; sent: string }>();

  async function refresh() {
    const result = await api();
    set(result);
    if (result.handle) joined?.(result.handle);
  }
  useEffect(() => {
    refresh().catch(() =>
      warn("Could not load your account. Reload to try again."),
    );
  }, []);
  async function perform(data: { op: string; [key: string]: unknown }) {
    wait(true);
    warn("");
    try {
      const result = await api(data);
      if (result.number) {
        record({ number: result.number, sent: JSON.stringify(data.body) });
        submitted?.();
      } else {
        await refresh();
      }
    } catch (e) {
      warn((e as Error).message);
    } finally {
      wait(false);
    }
  }
  function editAndResubmit(e: Entry) {
    try {
      if (e.draft) {
        sessionStorage.setItem(RESUBMIT_DRAFT_KEY, JSON.stringify(e.draft));
        location.href = "/contribute";
      } else {
        sessionStorage.setItem(
          RESUBMIT_REVIEW_KEY,
          JSON.stringify({
            finding: e.finding,
            action: e.action,
            independentCalculation: e.independentCalculation,
            evidence: e.evidence,
            agent: e.agent,
          }),
        );
        location.href = link(e.finding) + "#review";
      }
    } catch {
      location.href = e.draft ? "/contribute" : link(e.finding) + "#review";
    }
  }
  if (receipt && receipt.sent === JSON.stringify(body))
    return (
      <div className="output" role="status">
        <b>Received #{receipt.number} · Awaiting moderation</b>
        <p>
          Qualified community moderators can now check your submission. We hide
          your PubBug name until publication.
        </p>
        <a href="/me">Track my contributions →</a>
      </div>
    );
  const handle = user?.handle;
  const points = user
    ? publicData(user.entries.filter((e) => e.status === "published")).people[0]
        ?.points || 0
    : 0;
  return (
    <section className="account">
      {!user ? (
        !error && <p>Loading account…</p>
      ) : !handle ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            perform({
              op: login ? "login" : "register",
              handle: f.get("handle"),
              password: f.get("password"),
            });
          }}
        >
          <h3>{login ? "Sign in to PubBug" : "Choose a public name"}</h3>
          <p>
            {login
              ? "Use your PubBug name and password."
              : "A pseudonym is fine. No email or external account needed. Save your password in a password manager. There’s no email reset."}
          </p>
          <div className="credentials">
            <label>
              PubBug name
              <input
                required
                autoCapitalize="none"
                autoComplete="username"
                name="handle"
                pattern="[A-Za-z][A-Za-z0-9\-]{2,23}"
                title="Start with a letter, then use letters, numbers or hyphens."
                placeholder="e.g. datafinch"
                maxLength={24}
              />
            </label>
            <div>
              <label htmlFor={pwId}>Password</label>
              <div className="password-row">
                <input
                  id={pwId}
                  required
                  type={showPassword ? "text" : "password"}
                  name="password"
                  minLength={12}
                  maxLength={128}
                  placeholder="At least 12 characters"
                  autoComplete={login ? "current-password" : "new-password"}
                />
                <button
                  type="button"
                  className="run"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  onClick={() => setShowPassword(!showPassword)}
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
            </div>
          </div>
          <div className="actions">
            <button disabled={busy}>
              {login ? "Sign in" : "Create account"}
            </button>
            <button
              type="button"
              className="run"
              disabled={busy}
              onClick={() => {
                switchMode(!login);
                warn("");
              }}
            >
              {login ? "Create an account" : "Already joined? Sign in"}
            </button>
          </div>
          {body && (
            <small>
              Your draft stays saved here. You’ll confirm submission in the next
              step.
            </small>
          )}
        </form>
      ) : (
        <>
          <div className="actions">
            <b>@{handle}</b>
            <a href="/me">{points} points · My work</a>
            <button
              type="button"
              className="run"
              disabled={busy}
              onClick={() => perform({ op: "logout" })}
            >
              Sign out
            </button>
          </div>
          {body ? (
            <>
              <p>
                By submitting, you share this text with qualified community
                moderators. Accepted work becomes public under your name. Remove
                identifying details, private data and claims about intent.
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  perform({ op: "submit", consent: true, body, as: handle })
                }
              >
                {busy
                  ? "Sending…"
                  : "draft" in body
                    ? "Submit report"
                    : body.action === "Verify"
                      ? "Submit verification"
                      : "Submit challenge"}
              </button>
            </>
          ) : (
            <>
              <div className="actions">
                <a href="/contribute">Report a finding</a>
                <a href="/community">Verify or challenge findings</a>
                {points > 0 && <a href={"/people/" + handle}>Public profile</a>}
              </div>
              <a href="/review">
                {user.qualified
                  ? "Open moderation queue"
                  : "Qualify as a moderator"}{" "}
                →
              </a>
              <h2>Submission history</h2>
              {!user.entries.length && (
                <p>
                  Your reports, verifications and challenges will appear here.
                </p>
              )}
              {user.entries.map((e) => (
                <article key={e.number}>
                  <div className="meta">
                    #{e.number} · {new Date(e.created).toLocaleDateString()} ·{" "}
                    {e.status === "pending"
                      ? e.split
                        ? "Split decision · awaiting more moderators"
                        : (e.votes || 0) + " of 2 moderation votes"
                      : e.status === "published"
                        ? "Published"
                        : "Declined"}
                  </div>
                  {e.reasons?.map((r) => (
                    <p key={r}>{reasons[r as keyof typeof reasons]}</p>
                  ))}
                  <h3>
                    {e.draft
                      ? e.draft.meta?.paperTitle || e.draft.doi
                      : (e.action === "Verify" ? "Verification" : "Challenge") +
                        " · " +
                        e.finding}
                  </h3>
                  {e.draft ? (
                    <>
                      <p>
                        {e.draft.location} · {e.draft.excerpt}
                      </p>
                      <p>{e.draft.assumption}</p>
                      <code>
                        {e.draft.proof.method} (
                        {e.draft.proof.inputs.join(", ")}){" "}
                        {e.draft.proof.operator} {e.draft.proof.reported}
                      </code>
                    </>
                  ) : (
                    <>
                      <p>{e.independentCalculation}</p>
                      <p>{e.evidence}</p>
                    </>
                  )}
                  <div className="actions">
                    {(e.finding || e.status === "published") && (
                      <a href={link(e.finding || "C-" + e.number)}>
                        View finding →
                      </a>
                    )}
                    {e.status === "pending" && (
                      <button
                        type="button"
                        className="run"
                        disabled={busy}
                        onClick={() =>
                          perform({ op: "withdraw", as: handle, number: e.number })
                        }
                      >
                        Withdraw
                      </button>
                    )}
                    {e.status === "declined" && (
                      <button
                        type="button"
                        className="run"
                        disabled={busy}
                        onClick={() => editAndResubmit(e)}
                      >
                        Edit & resubmit
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
