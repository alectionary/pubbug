"use client";
import { useState } from "react";
import { parseMapDraft, type AgentDraft } from "@/lib/map-draft";
import { count } from "@/lib/participation";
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
  return <details>
    <summary>Paste an agent draft</summary>
    <label>
      Draft from the research map
      <textarea rows={4} value={text} placeholder="Paste the block your agent returned" onChange={event => {
        setText(event.target.value);
        setChoice(undefined);
      }}/>
    </label>
    {result && ("error" in result ? <p role="alert">{result.error}</p> : <>
      <p><strong>Source</strong> {result.draft.evidence}</p>
      <p><strong>Reasoning</strong> {result.draft.reasoning}</p>
      <p>{result.draft.agent}</p>
      <label>
        What did you find when you checked the source?
        <select value={choice || ""} onChange={event => setChoice(event.target.value as Stance)}>
          <option value="" disabled>Choose your conclusion</option>
          <option value="Verify">I got the same result</option>
          <option value="Challenge">I found a different result or explanation</option>
          {allowUnsure && <option value="Unsure">Still unclear</option>}
        </select>
      </label>
      <button type="button" className="run" disabled={!choice} onClick={() => {
        if (!choice) return;
        apply(result.draft, choice);
        count("map_import");
        setText("");
        setChoice(undefined);
      }}>Fill my draft</button>
      <p>You can edit the evidence and reasoning before publishing. The AI tool stays credited.</p>
    </>)}
  </details>;
}
