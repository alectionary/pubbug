"use client";
import { MapDraft } from "./MapDraft";
import { forgetQuestion } from "@/lib/map-draft";
import { useRouter } from "next/navigation";
import { ImpactChoice } from "./ImpactChoice";
import { describe, overall, type Stance } from "@/lib/positions";
import { count as track, progress } from "@/lib/participation";
import { useEffect, useState } from "react";
import { Account } from "./Account";
import type { CommentKind, CommentData } from "@/lib/community";

export function checkDraftKey(doi: string, location: string) {
  return JSON.stringify(["pubbug-check", doi.toLowerCase(), location]);
}

  function trackInput(passage: string, reasoning: string) {
    if (!window.location.pathname.startsWith("/cases/") || !(passage.trim() || reasoning.trim())) return;
    progress("writing");
    if (passage.trim().length >= 4 && reasoning.trim().length >= 40) progress("ready");
  }

type ReceiptContext = {
  priorChecks?: number | undefined;
  priorMatches?: number | undefined;
  priorChallenges?: number | undefined;
  priorNotes?: number | undefined;
  nextHref?: string | undefined;
  nextLabel?: string | undefined;
};

export function Guided({
  inline = false,
  mapReference,
  target = "",
  scope,
  doi,
  location,
  kind,
  source,
  sample,
  initialReasoning = "",
  receiptContext,
}: {
  inline?: boolean;
  mapReference?: string | undefined;
  target?: string;
  scope?: { caseId: string; claimRevisionHash: string | undefined };
  doi: string;
  location: string;
  kind: CommentKind;
  source: string;
  sample?: string | undefined;
  initialReasoning?: string | undefined;
  receiptContext?: ReceiptContext | undefined;
}) {
  const router = useRouter();
  const [imported, setImported] = useState(false);
  const [impact, choose] = useState<Stance>();
  const [outcome, set] = useState<CommentData["outcome"]>();
  const [excerpt, quote] = useState(""),
    [body, write] = useState(initialReasoning),
    [agent, tool] = useState("");
  const key = checkDraftKey(doi, location) + (scope ? ":" + scope.caseId + ":" + (scope.claimRevisionHash || "original") : "");
  const [storage, status] = useState<"loading" | "ready" | "unavailable">("loading");
  const [sent, submitted] = useState(false);
  const [discarded, setDiscarded] = useState<{
    imported?: boolean;
    impact?: Stance | undefined;
    outcome: CommentData["outcome"];
    excerpt: string;
    body: string;
    agent: string;
  } | null>(null);
  function persist(next: {
    imported?: boolean;
    impact?: Stance | undefined;
    outcome: CommentData["outcome"];
    excerpt: string;
    body: string;
    agent: string;
    sent?: boolean;
  }) {
    if (storage !== "ready") return;
    try {
      if (!next.outcome || next.sent) sessionStorage.removeItem(key);
      else sessionStorage.setItem(key, JSON.stringify({ impact, target, imported, ...next }));
    } catch {
      status("unavailable");
    }
  }
  useEffect(()=>{
    function selectReviewMode(event:Event) {
      const mode=(event as CustomEvent).detail;
      if (mode!=="Reproduce" && mode!=="Challenge") return;
      const choice=mode==="Reproduce"?"Verify":"Challenge";
      set(choice);
    }
    window.addEventListener("pubbug-review",selectReviewMode);
    return ()=>window.removeEventListener("pubbug-review",selectReviewMode);
  },[]);
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const draft = JSON.parse(sessionStorage.getItem(key) || "null");
        if (draft && ["Verify", "Challenge", "Unsure"].includes(draft.outcome) &&
            [draft.excerpt, draft.body, draft.agent].every(x => typeof x === "string")) {
          choose(draft.target === target ? draft.impact : undefined);
          set(draft.outcome);
          quote(draft.excerpt);
          write(draft.body);
          tool(draft.agent);
          setImported(draft.imported === true);
        }
        status("ready");
      } catch {
        status("unavailable");
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [key, target]);
  const positions = scope && outcome ? { observation:outcome, impact, target } : undefined;
  const comment = {
    ...scope,
    doi,
    location,
    kind,
    positions,
    outcome: positions ? overall(positions) : outcome,
    excerpt: excerpt.trim(),
    body: body.trim(),
    agent: agent.trim(),
    evidenceUrl: source,
  };
  return (
    <article id="evidence" className="card">
      {!inline && <h2>What did you find?</h2>}
      {!sent && <>
      {!inline && <p>
        Check{" "}
        <a href={source} target="_blank" rel="noreferrer">
          {location} ↗
        </a>{" "}
        yourself. Give another reader enough detail to repeat your check.
      </p>}
      {scope && !inline && <strong>What did you observe at the source?</strong>}
      <div className="actions">
        {(["Verify", "Challenge", "Unsure"] as const).map((o, i) => (
          <button
            key={o}
            className={outcome === o ? "cta" : "run"}
            aria-pressed={outcome === o}
            onClick={() => { track("start"); track("draft"); setDiscarded(null); set(o); persist({ outcome: o, excerpt, body, agent }); }}
          >
            {["I got the same result", scope ? "I found a different result or explanation" : "I challenge this finding", "Still unclear"][i]}
          </button>
        ))}
      </div>
      {mapReference && storage !== "loading" && <MapDraft key={mapReference} reference={mapReference} occupied={!!(excerpt || body || agent)} allowUnsure apply={(draft, observation) => {
        setDiscarded(null);
        setImported(true);
        set(observation);
        quote(draft.evidence);
        write(draft.reasoning);
        tool(draft.agent);
        track("draft");
        trackInput(draft.evidence, draft.reasoning);
        persist({ imported: true, outcome: observation, excerpt: draft.evidence, body: draft.reasoning, agent: draft.agent });
      }}/>}
      {discarded && !outcome && (
        <div className="undo-toast" role="status" aria-live="polite">
          <span>Draft discarded</span>
          <div className="actions" style={{ margin: 0 }}>
            <button
              type="button"
              className="run"
              onClick={() => {
                const prev = discarded;
                setDiscarded(null);
                choose(prev.impact);
                set(prev.outcome);
                quote(prev.excerpt);
                write(prev.body);
                tool(prev.agent);
                setImported(!!prev.imported);
                persist(prev);
              }}
            >
              Undo
            </button>
            <button
              type="button"
              className="chip-btn"
              onClick={() => setDiscarded(null)}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}
      {outcome && (
        <>
          {scope && <ImpactChoice target={target} value={impact} change={value=>{choose(value);persist({outcome,impact:value,excerpt,body,agent})}}/>}
          {positions && <p role="status">{describe(positions)}</p>}
          {sample && !excerpt && <button className="run" onClick={() => { quote(sample); persist({ outcome, excerpt: sample, body, agent }); }}>Use the rows I inspected</button>}
          <label>
            Source values or exact passage
            <textarea
              maxLength={500}
              placeholder="Include the sheet, row, table or page"
              value={excerpt}
              onChange={(e) => { quote(e.target.value); trackInput(e.target.value, body); persist({ outcome, excerpt: e.target.value, body, agent }); }}
            />
          </label>
          <label>
            Your reasoning
            <textarea
              maxLength={2000}
              placeholder="Explain what the source establishes, any alternatives and what remains uncertain."
              value={body}
              onChange={(e) => { write(e.target.value); trackInput(excerpt, e.target.value); persist({ outcome, excerpt, body: e.target.value, agent }); }}
            />
          </label>
          <label>
            {imported ? "AI tool used" : "Agent used, if any · Enter “manual” for a check by hand."}
            <input
              maxLength={60}
              value={agent}
            readOnly={imported}
              onChange={(e) => { tool(e.target.value); persist({ outcome, excerpt, body, agent: e.target.value }); }}
            />
          </label>
          <small>
            Publishes immediately as Open · Unverified under your chosen name or anonymously. Peers can verify, challenge, or remove unsupported claims. No email required.
          </small>
          <p role="status">
            {comment.excerpt.length < 4 ? "Add source values or a passage (at least 4 characters)." :
              comment.body.length < 40 ? "Add " + (40 - comment.body.length) + " more characters of reasoning." : "Ready for your review."}
          </p>
          <div className="actions">
            <small>{storage === "ready" ? "Draft saved in this tab" : storage === "unavailable" ? "Storage unavailable. Copy your draft before leaving." : ""}</small>
            <button type="button" className="run" onClick={() => {
              if (excerpt || body || agent) {
                setDiscarded({ imported, impact, outcome, excerpt, body, agent });
              }
              setImported(false);
              choose(undefined);
              set(undefined);
              quote("");
              write("");
              tool("");
              persist({ outcome: undefined, excerpt: "", body: "", agent: "" });
            }}>Discard draft</button>
          </div>
        </>
      )}
      </>}
      {outcome && comment.excerpt.length >= 4 && comment.body.length >= 40 &&
        <Account body={{ comment }} receiptContext={receiptContext} submitted={() => {
          if (mapReference) forgetQuestion(mapReference);
          if (imported) track("map_published");
          if (scope) router.refresh(); if (window.location.pathname.startsWith("/cases/")) progress("published_review"); submitted(true); persist({ outcome, excerpt, body, agent, sent: true }); }} />}
    </article>
  );
}
