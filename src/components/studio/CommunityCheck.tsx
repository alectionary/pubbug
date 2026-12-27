"use client";
import { useState } from "react";
import { studioLink, type Assignment } from "@/lib/assignment";
import type { Review } from "@/lib/studio";
import { Invite } from "../Invite";
import { PrivateNotes, STUDIO_RETURN_STORAGE_KEY } from "./PrivateNotes";

export { PrivateNotes };

export function CommunityCheck({ task, reviews, pair, pairLabel, focus, resume }: {
  task: Assignment;
  reviews?: Review[] | undefined;
  resume?: (() => void) | undefined;
  pair?: (() => void) | undefined;
  pairLabel?: string | undefined;
  focus?: (() => void) | undefined;
}) {
  const [error, setError] = useState(false);
  const target = "/cases/" + encodeURIComponent(task.key);
  function prepare() {
    try {
      const notes = reviews?.map(({ imported, provider, mode, summary, evidence, limitations }) =>
        ({ imported, provider, mode, summary, evidence, limitations }));
      sessionStorage.setItem(STUDIO_RETURN_STORAGE_KEY + task.key, JSON.stringify(notes));
      location.assign(target + "#studio-notes");
    } catch {
      setError(true);
    }
  }
  return (
    <aside className="check-call studio-check">
      <small>Community check · {task.location}</small>
      <h2>{task.question}</h2>
      <a href={"https://doi.org/" + task.doi} target="_blank" rel="noreferrer">Original paper ↗</a>
      {task.workbook && <> · <a href={task.workbook}>Source workbook</a></>}
      {" · "}<a href={target + "#verify"}>Check by hand</a>
      <p>{reviews
        ? "Verify against the source before deciding. Invitations share the public question only."
        : "Load the paper or paste the passage with its DOI to queue this question. Use Companion setup to connect Codex, Claude Code, Gemini CLI, Grok Build, or Antigravity. Nothing runs automatically."}</p>
      <div className="actions">
        {resume && <button className="cta" onClick={resume}>Resume saved check</button>}
        {reviews?.length ? <button className="cta" onClick={prepare}>Review with notes ({reviews.length})</button> : null}
        {pair && <button className="run" onClick={pair}>Run check with {pairLabel || "Codex + Claude"}</button>}
        {focus && <button className="run" onClick={focus}>Use check question</button>}
        <Invite question={task.question} url={"https://pubbug.org" + studioLink(task.key)} />
        <a href="/checks">Pick another check</a>
      </div>
      {error && <p role="alert">This tab could not save notes. Copy your evidence before opening the check.</p>}
    </aside>
  );
}
