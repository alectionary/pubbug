"use client";
import { useEffect, useState } from "react";
import { studioLink, type Assignment } from "@/lib/assignment";
import { PROVIDER_NAMES, type Review } from "@/lib/studio";
import { Invite } from "../Invite";

type Note = Pick<Review, "imported" | "provider" | "mode" | "summary" | "evidence" | "limitations">;
const storageKey = "pubbug-studio-return:";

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
  const anchor = task.kind === "checks" ? "#evidence" : "#review";
  function prepare() {
    try {
      const notes = reviews?.map(({ imported, provider, mode, summary, evidence, limitations }) =>
        ({ imported, provider, mode, summary, evidence, limitations }));
      sessionStorage.setItem(storageKey + task.key, JSON.stringify(notes));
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
      {" · "}<a href={target + anchor}>Check by hand</a>
      <p>{reviews
        ? "Check the source before deciding. Only the public question goes into an invitation."
        : "Load the paper or paste the relevant passage with its DOI. The question will be ready for your agent. Choose Companion setup to connect Codex, Claude Code, Gemini CLI, Grok Build, or Antigravity. Nothing runs automatically."}</p>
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

export function PrivateNotes({ taskKey }: { taskKey: string }) {
  const [notes, setNotes] = useState<Note[]>([]);
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const saved = sessionStorage.getItem(storageKey + taskKey);
        if (saved) setNotes(JSON.parse(saved));
      } catch {}
    }, 0);
    return () => clearTimeout(timer);
  }, [taskKey]);
  if (!notes.length) return <div id="studio-notes" />;
  return (
    <aside id="studio-notes" className="check-call studio-check">
      <strong>Private Studio notes · {notes.length}</strong>
      <p>Compare the accounts with the original. Write your own conclusion below and name any agents you used. These notes stay in this tab.</p>
      <div className="check-notes">
        {notes.map((n) => <article key={`${n.provider}|${n.mode}|${n.summary}|${n.evidence}|${n.limitations}`}>
          <small>{n.imported ? "Imported result" : PROVIDER_NAMES[n.provider]} · {n.mode}</small>
          <p><strong>{n.summary}</strong></p>
          <p>{n.evidence || "No evidence supplied."}</p>
          <p><b>Limits</b> · {n.limitations || "None stated"}</p>
        </article>)}
      </div>
      <button className="run" onClick={() => {
        sessionStorage.removeItem(storageKey + taskKey);
        setNotes([]);
      }}>Clear notes from this form</button>
    </aside>
  );
}
