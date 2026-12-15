"use client";
import { count as track } from "@/lib/participation";
import { useEffect, useState } from "react";
import { Account } from "./Account";
import type { CommentKind, CommentData } from "@/lib/community";

export function checkDraftKey(doi: string, location: string) {
  return JSON.stringify(["pubbug-check", doi.toLowerCase(), location]);
}

export function Guided({
  doi,
  location,
  kind,
  source,
  sample,
  initialReasoning = "",
}: {
  doi: string;
  location: string;
  kind: CommentKind;
  source: string;
  sample?: string;
  initialReasoning?: string;
}) {
  const [outcome, set] = useState<CommentData["outcome"]>();
  const [excerpt, quote] = useState(""),
    [body, write] = useState(initialReasoning),
    [agent, tool] = useState("");
  const key = checkDraftKey(doi, location);
  const [storage, status] = useState<"loading" | "ready" | "unavailable">("loading");
  const [sent, submitted] = useState(false);
  useEffect(() => {
    try {
      const draft = JSON.parse(sessionStorage.getItem(key) || "null");
      if (draft && ["Verify", "Challenge", "Unsure"].includes(draft.outcome) &&
          [draft.excerpt, draft.body, draft.agent].every(x => typeof x === "string")) {
        set(draft.outcome);
        quote(draft.excerpt);
        write(draft.body);
        tool(draft.agent);
      }
      status("ready");
    } catch {
      status("unavailable");
    }
  }, [key]);
  useEffect(() => {
    if (storage !== "ready") return;
    try {
      if (!outcome || sent) sessionStorage.removeItem(key);
      else sessionStorage.setItem(key, JSON.stringify({ outcome, excerpt, body, agent }));
    } catch {
      status("unavailable");
    }
  }, [key, storage, outcome, excerpt, body, agent, sent]);
  const comment = {
    doi,
    location,
    kind,
    outcome,
    excerpt: excerpt.trim(),
    body: body.trim(),
    agent: agent.trim(),
    evidenceUrl: source,
  };
  return (
    <article id="evidence" className="card">
      <h2>{sample ? "3. Share your check" : "What did you find?"}</h2>
      {!sent && <>
      <p>
        Check{" "}
        <a href={source} target="_blank" rel="noreferrer">
          {location} ↗
        </a>{" "}
        yourself. Give another reader enough detail to repeat your check.
      </p>
      <div className="actions">
        {(["Verify", "Challenge", "Unsure"] as const).map((o, i) => (
          <button
            key={o}
            className={outcome === o ? "cta" : "run"}
            aria-pressed={outcome === o}
            onClick={() => { track("draft"); set(o); }}
          >
            {["I reproduced it", "I found a problem", "Still unclear"][i]}
          </button>
        ))}
      </div>
      {outcome && (
        <>
          {sample && !excerpt && <button className="run" onClick={() => quote(sample)}>Use the rows I inspected</button>}
          <label>
            Source values or exact passage
            <textarea
              maxLength={500}
              placeholder="Include the sheet, row, table or page"
              value={excerpt}
              onChange={(e) => quote(e.target.value)}
            />
          </label>
          <label>
            Your reasoning
            <textarea
              maxLength={2000}
              placeholder="Show your calculation, assumptions and what could change the result."
              value={body}
              onChange={(e) => write(e.target.value)}
            />
          </label>
          <label>
            Agent used, if any
            <input
              maxLength={60}
              value={agent}
              onChange={(e) => tool(e.target.value)}
            />
          </label>
          <small>
            Two moderator approvals publish this under your chosen name. You can use a pseudonym. No email required.
          </small>
          <p role="status">
            {comment.excerpt.length < 4 ? "Add source values or a passage (at least 4 characters)." :
              comment.body.length < 40 ? "Add " + (40 - comment.body.length) + " more characters of reasoning." : "Ready for your review."}
          </p>
          <div className="actions">
            <small>{storage === "ready" ? "Draft saved in this tab" : storage === "unavailable" ? "Storage unavailable. Copy your draft before leaving." : ""}</small>
            <button type="button" className="run" onClick={() => {
              if ((excerpt || body || agent) && !window.confirm("Discard your draft for this question?")) return;
              set(undefined);
              quote("");
              write("");
              tool("");
            }}>Discard draft</button>
          </div>
        </>
      )}
      </>}
      {outcome && comment.excerpt.length >= 4 && comment.body.length >= 40 &&
        <Account body={{ comment }} submitted={() => submitted(true)} />}
    </article>
  );
}
