"use client";

import { useRef, useState } from "react";
import { CircleAlert, CircleCheck, Calculator, Play, RotateCcw } from "lucide-react";
import { Example } from "@/app/ci/Example";
import { checkResults, examples, sampleParagraph } from "@/lib/domain/home-check";
import styles from "./HomeChecker.module.css";

export function HomeChecker() {
  const [text, setText] = useState(sampleParagraph);
  const [previous, setPrevious] = useState<string>();
  const [watch, setWatch] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const results = checkResults(text);
  const flagged = results.filter(result => result.state === "flag").length;
  const isExample = examples.some(([, value]) => value === text);
  function edit(value: string) {
    setText(value);
    setPrevious(undefined);
  }
  function replace(value: string) {
    edit(value);
    input.current?.focus();
  }
  return <div className={styles.checker} data-home-checker="">
    <div className={styles.top}>
      <strong>Check a paragraph</strong>
      <button type="button" aria-pressed={watch} onClick={() => setWatch(!watch)}>
        {watch ? "Back to my result" : <><Play size={14} aria-hidden="true"/>Watch example</>}
      </button>
    </div>
    {watch ? <Example/> : <>
      <div className={styles.editor}>
        <div className={styles.examples} role="group" aria-label="Try an example">
          {examples.map(([label, value]) => <button type="button" key={label} aria-pressed={text === value} onClick={() => {
            if (text && !isExample) setPrevious(text);
            setText(value);
            input.current?.focus();
          }}>{label}</button>)}
        </div>
        <label htmlFor="reported-result">Paste a paragraph or edit the example</label>
        <textarea id="reported-result" ref={input} rows={Math.min(6, Math.max(3, Math.ceil(text.length / 42), text.split("\n", 6).length))} spellCheck={false} autoComplete="off" autoCorrect="off" value={text}
          placeholder="3 of 8 (75.0%) responded." onPaste={event => {
            if (!isExample) return;
            event.preventDefault();
            edit(event.clipboardData.getData("text/plain"));
          }}
          onChange={e => edit(e.target.value)}/>
      </div>
      <div role="status" aria-atomic="true">
        {results.length > 1 && <div className={styles.summary}>{results.length} results found · {flagged} flagged for review</div>}
        {results.map(({state, message, detail, edit:change, start, excerpt}, index) => {
          const Icon = state === "empty" ? Calculator : state === "flag" ? CircleAlert : CircleCheck;
          return <div key={start} className={styles.result} data-state={state}>
            <div className={styles.status}><Icon size={20} aria-hidden="true"/>{message}</div>
            {excerpt && <button type="button" className={styles.excerpt} aria-label={"Select result " + (index + 1) + " in paragraph: " + excerpt} onClick={() => {
              input.current?.focus();
              input.current?.setSelectionRange(start, start + excerpt.length);
            }}>{excerpt}</button>}
            {detail && <div className={styles.math}>{detail}</div>}
            {change && <button type="button" onClick={() => {setPrevious(text); setText(change.corrected); input.current?.focus();}}>Use {change.suggestion}</button>}
          </div>;
        })}
      </div>
      <div className={styles.actions}>
        {previous !== undefined && <button type="button" onClick={() => replace(previous)}>Undo change</button>}
        {text && <button type="button" onClick={() => replace("")}>Clear</button>}
        <button type="button" onClick={() => replace(sampleParagraph)} disabled={text === sampleParagraph}><RotateCcw size={14} aria-hidden="true"/>Reset</button>
      </div>
    </>}
  </div>;
}
