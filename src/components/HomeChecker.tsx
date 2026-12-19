"use client";

import { useRef, useState } from "react";
import { CircleAlert, CircleCheck, Calculator, Play, RotateCcw } from "lucide-react";
import { Example } from "@/app/ci/Example";
import { checkResults, examples } from "@/lib/domain/home-check";
import { sampleResult } from "@/lib/domain/home-percentage";
import styles from "./HomeChecker.module.css";

export function HomeChecker() {
  const [text, setText] = useState(sampleResult);
  const [previous, setPrevious] = useState<string>();
  const [watch, setWatch] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const results = checkResults(text);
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
      <strong>Check a result</strong>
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
        <label htmlFor="reported-result">Edit the numbers or paste a result · one per line</label>
        <textarea id="reported-result" ref={input} rows={Math.min(6, Math.max(2, text.split("\n", 6).length))} spellCheck={false} autoComplete="off" autoCorrect="off" value={text}
          placeholder="3 of 8 (75.0%) responded." onPaste={event => {
            if (!isExample) return;
            event.preventDefault();
            edit(event.clipboardData.getData("text/plain"));
          }}
          onChange={e => edit(e.target.value)}/>
      </div>
      <div role="status" aria-atomic="true">
        {results.map(({state, message, detail, edit:change, line}) => {
          const Icon = state === "empty" ? Calculator : state === "flag" ? CircleAlert : CircleCheck;
          return <div key={line} className={styles.result} data-state={state}>
            <div className={styles.status}><Icon size={20} aria-hidden="true"/>{results.length > 1 ? "Line " + line + " · " : ""}{message}</div>
            {detail && <div className={styles.math}>{detail}</div>}
            {change && <button type="button" onClick={() => {setPrevious(text); setText(change.corrected); input.current?.focus();}}>Use {change.suggestion}</button>}
          </div>;
        })}
      </div>
      <div className={styles.actions}>
        {previous !== undefined && <button type="button" onClick={() => replace(previous)}>Undo change</button>}
        {text && <button type="button" onClick={() => replace("")}>Clear</button>}
        <button type="button" onClick={() => replace(sampleResult)} disabled={text === sampleResult}><RotateCcw size={14} aria-hidden="true"/>Reset</button>
      </div>
    </>}
  </div>;
}
