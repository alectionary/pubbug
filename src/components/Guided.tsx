"use client";
import { useState } from "react";
import { Account } from "./Account";
import type { CommentKind, CommentData } from "@/lib/community";

export function Guided({
  doi,
  location,
  kind,
  source,
}: {
  doi: string;
  location: string;
  kind: CommentKind;
  source: string;
}) {
  const [outcome, set] = useState<CommentData["outcome"]>();
  const [excerpt, quote] = useState(""),
    [body, write] = useState(""),
    [agent, tool] = useState("");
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
      <h2>What did you find?</h2>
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
            onClick={() => set(o)}
          >
            {["I reproduced it", "I found a problem", "Still unclear"][i]}
          </button>
        ))}
      </div>
      {outcome && (
        <>
          <label>
            Source values or exact passage
            <input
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
            Two moderator approvals publish this under your chosen name. Authors
            can use the separate author response form below.
          </small>
          {comment.excerpt.length >= 4 && comment.body.length >= 40 ? (
            <Account body={{ comment }} />
          ) : (
            <p>Add a source excerpt and at least 40 characters of reasoning.</p>
          )}
        </>
      )}
    </article>
  );
}
