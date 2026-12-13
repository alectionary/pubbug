"use client";
import { useEffect, useState } from "react";
import {
  reasons,
  link,
  publicData,
  type Entry,
  type ReviewData,
} from "@/lib/community";
import type { Draft } from "@/lib/proof";
type Account = { qualified?: boolean; handle: string | null; entries: Entry[] };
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
}: {
  joined?: (handle: string) => void;
  body?: { draft: Draft } | ReviewData;
}) {
  const [user, set] = useState<Account>(),
    [error, warn] = useState(""),
    [busy, wait] = useState(false),
    [login, switchMode] = useState(!body),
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
      if (result.number)
        record({ number: result.number, sent: JSON.stringify(data.body) });
      else await refresh();
    } catch (e) {
      warn((e as Error).message);
    } finally {
      wait(false);
    }
  }
  if (receipt && receipt.sent === JSON.stringify(body))
    return (
      <div className="output" role="status">
        <b>Received #{receipt.number} · Awaiting review</b>
        <p>
          Qualified community reviewers can now check your submission. We hide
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
            <label>
              Password
              <input
                required
                type="password"
                name="password"
                minLength={12}
                maxLength={128}
                placeholder="At least 12 characters"
                autoComplete={login ? "current-password" : "new-password"}
              />
            </label>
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
              Your draft stays here. You’ll send it in a separate step.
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
                reviewers. Accepted work becomes public under your name. Remove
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
                <a href="/community">Review a finding</a>
                {points > 0 && <a href={"/people/" + handle}>Public profile</a>}
              </div>
              <a href="/review">
                {user.qualified ? "Open reviewer queue" : "Become a reviewer"} →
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
                        ? "Split decision · awaiting more reviewers"
                        : (e.votes || 0) + " of 2 reviews"
                      : e.status === "published"
                        ? "Published"
                        : "Declined"}
                  </div>
                  {e.reasons?.map((r) => (
                    <p key={r}>{reasons[r as keyof typeof reasons]}</p>
                  ))}
                  <h3>
                    {e.draft
                      ? e.draft.doi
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
                  {(e.finding || e.status === "published") && (
                    <p>
                      <a href={link(e.finding || "C-" + e.number)}>
                        View finding →
                      </a>
                    </p>
                  )}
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
