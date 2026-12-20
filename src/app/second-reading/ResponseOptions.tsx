"use client";
import { useState } from "react";
import type { Reading, Comparison } from "@/lib/domain/second-reading";
import type { CommentData } from "@/lib/community";
import { overall, describe, type Stance } from "@/lib/positions";
import { Account } from "@/components/Account";
import { ImpactChoice } from "@/components/ImpactChoice";
import { PrivateReply } from "@/components/ResearchSupport";
import s from "./reading.module.css";

type Props = {
  item: Reading;
  comparison: Comparison;
  note: string;
  evidence: string;
  alternative: string;
  response: string;
  save: () => void;
};

function PublicDraft({ item, comparison, note, evidence, response }: Props) {
  const [text, write] = useState(() => response || note);
  const [excerpt, quote] = useState(() => evidence);
  const [method, selectMethod] = useState("");
  const [toolName, tool] = useState("");
  const agent = method === "manual" ? "manual" : method === "ai" ? "AI: " + toolName.trim() : toolName.trim();
  const [exposure, seen] = useState("");
  const [interest, disclose] = useState("");
  const [stance, assess] = useState<Stance>();
  const [impact, choose] = useState<Stance>();
  const [preview, show] = useState<CommentData>();
  const [posted, finish] = useState(false);
  const assessment = interest === "No relevant ties" && comparison.canAssess;
  const positions = assessment && stance ? { observation: stance, impact, target: comparison.target } : undefined;
  const body = [text.trim(), exposure, interest].filter(Boolean).join("\n\n");
  const ready = text.trim().length >= 40 && body.length <= 2000 && excerpt.trim().length >= 4 &&
    method && (method === "manual" || toolName.trim()) && interest && exposure && (!assessment || positions);
  const comment: CommentData = {
    caseId: item.id,
    claimRevisionHash: item.revision === "original" ? undefined : item.revision,
    doi: item.doi,
    location: assessment ? comparison.location : item.place,
    kind: "methodology",
    excerpt: excerpt.trim(),
    body,
    agent: agent.trim(),
    ...(positions ? {positions, outcome: overall(positions)} : {}),
  };
  if (preview) return <div className={s.preview}>
    <h3>Public response</h3>
    <p>{item.paper} · {preview.location}</p>
    <strong>{preview.positions ? describe(preview.positions) : "Discussion only"}</strong>
    <blockquote>{preview.excerpt}</blockquote>
    <p>{preview.body}</p>
    <p>Tools · {preview.agent}</p>
    {!posted && <button className="run" onClick={() => show(undefined)}>Edit public draft</button>}
    <Account body={{comment:preview}} submitted={() => finish(true)} />
    {posted && comparison.nextReading && (
      <div className="actions">
        <a className="cta" href={comparison.nextReading.path}>Next blind reading →</a>
      </div>
    )}
  </div>;
  return <div className={s.fields}>
    <h3>Prepare a public response</h3>
    <p>Only the fields below go into the public record. Choose a pseudonym or publish anonymously with a PubBug account. Anyone can copy a public post. Leave out private details and claims about intent.</p>
    <label>Evidence from the paper
      <textarea rows={2} maxLength={500} value={excerpt} onChange={e => quote(e.target.value)}/>
    </label>
    {evidence && !excerpt && <button className="run" onClick={() => quote(evidence)}>Use my evidence and method</button>}
    <label>What you checked and why it matters
      <textarea rows={5} maxLength={1800} value={text} onChange={e => write(e.target.value)}/>
    </label>
    {(response && note && text !== response) || (note && text !== note) ? <div className="actions">
      {response && text !== response && <button className="run" onClick={() => write(response)}>Use my response</button>}
      {note && text !== note && <button className="run" onClick={() => write(note)}>Use my first reading</button>}
    </div> : null}
    <label>Tools or AI used
      <select value={method} onChange={e => {selectMethod(e.target.value);tool("");}}>
        <option value="">Choose one</option>
        <option value="manual">Checked by hand</option>
        <option value="software">Software without AI</option>
        <option value="ai">AI assisted my review</option>
      </select>
    </label>
    {method && method !== "manual" && <label>{method === "ai" ? "AI model and other tools" : "Software used"}
      <input maxLength={56} value={toolName} onChange={e => tool(e.target.value)}/>
    </label>}
    <label>Had you seen our finding before writing your first reading?
      <select value={exposure} onChange={e => seen(e.target.value)}>
        <option value="">Choose one</option>
        <option>I had not seen the finding</option>
        <option>I had seen the finding</option>
        <option>I’m unsure about prior exposure</option>
      </select>
    </label>
    <label>Any involvement in the paper or audit, collaborations or competing interests?
      <select value={interest} onChange={e => disclose(e.target.value)}>
        <option value="">Choose one</option>
        <option>No relevant ties</option>
        <option>I have relevant ties</option>
        <option>I’m unsure about competing interests</option>
      </select>
    </label>
    {assessment ? <>
      <label>Could you reproduce the observation?
        <select value={stance || ""} onChange={e => assess(e.target.value as Stance || undefined)}>
          <option value="">Choose one</option>
          <option value="Verify">Yes, I reproduced it</option>
          <option value="Challenge">My result differs</option>
          <option value="Unsure">I can’t tell</option>
        </select>
      </label>
      <ImpactChoice target={comparison.target} value={impact} change={choose}/>
    </> : interest && <p>This will be a discussion comment. It won’t count as a reproduction or challenge.</p>}
    <small>Include at least 4 characters of evidence and 40 of reasoning. Complete the disclosures before previewing. Publication alone cannot establish independence.</small>
    <button className="cta" disabled={!ready} onClick={() => show(comment)}>Preview public response</button>
  </div>;
}

export function ResponseOptions(props: Props) {
  const {item, note, evidence, alternative, response, save} = props;
  const [mode, select] = useState<"local" | "private" | "public">("local");
  const [receipt, record] = useState("");
  const [initial, prepare] = useState("");
  const [opened, start] = useState(false);
  return <div className={s.options}>
    <span className={s.kicker}>03 / Your choice</span>
    <h2>Keep it private or respond</h2>
    <p>You can finish here. A private reply goes only to PubBug’s operator. A public response appears on the case. Neither grants permission to use your name in publicity.</p>
    <div className="actions">
      <button className="run" onClick={save}>Download notes</button>
      {!receipt && <button className="run" aria-pressed={mode === "private"} onClick={() => {
        if (mode !== "private") prepare([item.place, note, evidence, alternative, response].filter(Boolean).join("\n\n"));
        select(mode === "private" ? "local" : "private");
      }}>Draft private reply</button>}
      <button className="run" aria-pressed={mode === "public"} onClick={() => { start(true); select(mode === "public" ? "local" : "public"); }}>Draft public response</button>
    </div>
    {receipt && <p role="status">Received privately · Nothing was published. Keep this reference for follow-up. <code>{receipt}</code></p>}
    <div hidden={mode !== "private" || !!receipt}>
      {initial && !receipt && <>
        <p>Review this copy of your notes. Only the message and optional email below will be sent. Mention relevant ties, previous exposure and tools if useful.</p>
        <PrivateReply item={{caseId:item.id,revision:item.revision}} initial={initial} onReceipt={record}/>
      </>}
    </div>
    {opened && <div hidden={mode !== "public"}><PublicDraft {...props}/></div>}
  </div>;
}
