"use client";

import { Fragment, useRef, useState } from "react";
import { ChevronDown, TriangleAlert } from "lucide-react";
import { checkResults, sampleParagraph } from "@/lib/domain/home-check";
import styles from "./HomeChecker.module.css";

export function HomeChecker() {
  const [text, setText] = useState(sampleParagraph);
  const [previous, setPrevious] = useState<string>();
  const [active, setActive] = useState<number>();
  const input = useRef<HTMLTextAreaElement>(null);
  const mirror = useRef<HTMLDivElement>(null);
  const results = checkResults(text);
  const flagged = results.filter(result => result.state === "flag");
  const checked = results.filter(result => result.state !== "empty").length;
  const example = text === sampleParagraph;
  function edit(value: string, undo?: string) {
    setText(value);
    setPrevious(undo);
    setActive(undefined);
  }
  function replace(value: string, undo?: string) {
    edit(value, undo);
    input.current?.focus();
  }
  return <div className={styles.checker} data-home-checker="">
    <div className={styles.source}>
      <div className={styles.toolbar}>
        <label htmlFor="reported-result">Paste a paragraph</label>
        {previous !== undefined && <button type="button" onClick={() => replace(previous)}>Undo change</button>}
        {text && <button type="button" onClick={() => replace("", text)}>Clear</button>}
        {!example && <button type="button" onClick={() => replace(sampleParagraph, text || previous)}>Reset</button>}
      </div>
      <div className={styles.editor}>
        <div aria-hidden="true" ref={mirror}>
          {flagged.map(({start,excerpt},i) => {
            const prior = flagged[i-1];
            return <Fragment key={start}>{text.slice(prior ? prior.start + prior.excerpt.length : 0,start)}<mark>{excerpt}</mark></Fragment>;
          })}
          {text.slice(flagged.reduce((end,row) => row.start + row.excerpt.length,0))}{"\u200b"}
        </div>
        <textarea id="reported-result" ref={input} spellCheck={false} autoComplete="off" autoCorrect="off" value={text}
          placeholder="Paste text from a paper or manuscript…"
          onScroll={event => {if (mirror.current) mirror.current.scrollTop = event.currentTarget.scrollTop;}}
          onPaste={event => {
            if (!example || event.currentTarget.selectionStart !== event.currentTarget.selectionEnd) return;
            event.preventDefault();
            edit(event.clipboardData.getData("text/plain"));
          }}
          onChange={event => edit(event.target.value)}/>
      </div>
      <div className={styles.cite}>{example ? <>
        <span>Adapted from <a href="https://doi.org/10.3389/fpsyg.2023.1261955">Wei (2023), §4.1</a></span>
        <a href="/cases/PB-002">PubBug analysis ↗</a>
      </> : "Checked locally in this browser"}</div>
    </div>
    <div className={styles.report}>
      <div role="status" className={styles.summary}>
        {checked} {checked === 1 ? "check" : "checks"}
        {checked > 0 && <span data-flag={flagged.length > 0}>{flagged.length} {flagged.length === 1 ? "discrepancy" : "discrepancies"}</span>}
      </div>
      {results[0]?.excerpt && <div className={styles.head}><span>Statistic</span><span>Reported</span><span>Recomputed</span></div>}
      {results.map(({state, message, detail, comparison, edit:change, start, excerpt}, index) => {
        if (!excerpt) return <p className={styles.note} key={start}>{message}</p>;
        const open = active === start;
        return <div className={styles.result} key={start}>
          <button type="button" className={styles.row} aria-expanded={open} aria-label={"Select result " + (index + 1) + " in paragraph: " + excerpt + ". " + message + " " + (comparison?.computed ?? "")} onClick={() => {
            setActive(open ? undefined : start);
            if (open) return;
            input.current?.focus();
            input.current?.setSelectionRange(start, start + excerpt.length);
          }}>
            <span>{comparison?.label ?? excerpt}</span>
            <span>{comparison?.reported ?? "—"}</span>
            <span data-flag={state === "flag"}>{state === "flag" && <TriangleAlert size={14} aria-hidden="true"/>}{comparison?.computed ?? "Unchecked"}</span>
            <ChevronDown size={14} aria-hidden="true"/>
          </button>
          {(open || change || !comparison) && <div className={styles.detail}>
            {(open || !comparison) && <span>{detail ?? message}</span>}
            {change && <button type="button" onClick={() => replace(change.corrected,text)}>Use {change.suggestion}</button>}
          </div>}
        </div>;
      })}
      {example && <p className={styles.note}>The time and interaction effects still meet the 0.05 threshold. Neither meets the reported 0.001 threshold.</p>}
    </div>
  </div>;
}
