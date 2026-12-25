"use client";
import { useState } from "react";
import { parseMapDraft, type AgentDraft } from "@/lib/map-draft";
import { count } from "@/lib/participation";
import s from "./map-draft.module.css";
import type { Stance } from "@/lib/positions";

export function MapDraft({ reference, occupied, allowUnsure, apply }: {
  reference: string;
  occupied: boolean;
  allowUnsure?: boolean;
  apply: (draft: AgentDraft, observation: Stance) => void;
}) {
  const [text, setText] = useState("");
  const [choice, setChoice] = useState<Stance>();
  const result = text.trim() ? parseMapDraft(text, reference) : null;
  if (occupied) return null;
  return <details className={s.importer}>
    <summary>Paste an agent draft</summary>
    {(!result || "error" in result) && <label>
      Draft from the research map
      <textarea rows={4} value={text} placeholder="Paste the block your agent returned" onChange={event => {
        setText(event.target.value);
        setChoice(undefined);
      }}/>
    </label>}
    {result && ("error" in result ? <p role="alert">{result.error}</p> : <>
      <div className={s.preview} aria-live="polite">
        <p><strong>Source</strong>{result.draft.evidence}</p>
        <p><strong>Reasoning</strong>{result.draft.reasoning}</p>
        <span>{result.draft.agent}</span>
        <button type="button" className="run" onClick={()=>{setText("");setChoice(undefined);}}>Replace draft</button>
      </div>
      <label>
        What did you find when you checked the source?
        <select value={choice || ""} onChange={event => setChoice(event.target.value as Stance)}>
          <option value="" disabled>Choose your conclusion</option>
          <option value="Verify">I got the same result</option>
          <option value="Challenge">Different result or reasoning</option>
          {allowUnsure && <option value="Unsure">Still unclear</option>}
        </select>
      </label>
      <button type="button" className="cta" disabled={!choice} onClick={() => {
        if (!choice) return;
        apply(result.draft, choice);
        count("map_import");
        setText("");
        setChoice(undefined);
      }}>Fill my draft</button>
      <p>Review and edit before publishing. The AI credit stays with the draft.</p>
    </>)}
  </details>;
}
