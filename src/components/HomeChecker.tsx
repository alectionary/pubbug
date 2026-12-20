"use client";

import { Fragment, useRef, useState } from "react";
import { Check, ChevronDown, CircleCheck, TriangleAlert } from "lucide-react";
import { checkResults, sampleParagraph } from "@/lib/domain/home-check";
import { count } from "@/lib/participation";
import styles from "./HomeChecker.module.css";

const examples = [
  {
    id: "wei-2023",
    label: "F-test p-value",
    text: sampleParagraph,
    source: "Wei (2023), Table 2 and accompanying text",
    doiUrl: "https://doi.org/10.3389/fpsyg.2023.1261955",
    casePath: "/cases/PB-002",
    note: "The group difference still meets the 0.05 threshold. The printed test gives p ≈ 0.00134, above the reported cutoff of 0.001.",
  },
  {
    id: "pb-001",
    label: "10× dose math",
    text: "The reference dose for a 60 kg adult was calculated as 7000 × 60 = 42000 ng/day.",
    source: "Liu et al. (2024)",
    doiUrl: "https://doi.org/10.1016/j.chemosphere.2024.143319",
    casePath: "/cases/PB-001",
    note: "The paper addressed this 10× unit conversion error in a published corrigendum.",
  },
  {
    id: "pb-004",
    label: "Table total",
    text: "In Table 1, the two part-time worker groups were summed as 234 + 168 = 302.",
    source: "Khubchandani et al. (2021), Table 1",
    doiUrl: "https://doi.org/10.1007/s10900-020-00958-x",
    casePath: "/cases/PB-004",
    note: "The sum alone cannot tell which cell is wrong. Check the table totals and percentages together.",
  },
] as const;

export function HomeChecker() {
  const [text, setText] = useState(sampleParagraph);
  const [previous, setPrevious] = useState<string>();
  const [active, setActive] = useState<number>();
  const [copied, setCopied] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const mirror = useRef<HTMLDivElement>(null);
  const results = checkResults(text);
  const flagged = results.filter(result => result.state === "flag");
  const lastFlag = flagged.at(-1);
  const checked = results.filter(result => result.state !== "empty").length;
  const passed = checked > 0 && results.every(result => result.state === "match");
  const unchecked = results.filter(result => result.state === "empty" && result.excerpt).length;
  const matchedExample = examples.find(item => item.text === text);
  const example = Boolean(matchedExample);
  function edit(value: string, undo?: string) {
    setText(value);
    setPrevious(undo);
    setActive(undefined);
    setCopied(false);
  }
  function replace(value: string, undo?: string) {
    edit(value, undo);
    input.current?.focus();
  }
  async function copySummary() {
    const lines = [
      `PubBug quick check: ${checked} ${checked === 1 ? "check" : "checks"}, ${flagged.length} ${flagged.length === 1 ? "discrepancy" : "discrepancies"}`,
      ...results
        .filter(item => item.excerpt)
        .map(item => `- ${item.comparison?.label ?? item.excerpt}: reported ${item.comparison?.reported ?? "—"}, computed ${item.comparison?.computed ?? "unchecked"} (${item.message})`),
    ];
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }
  return <div className={styles.checker} data-home-checker="">
    <div className={styles.source}>
      <div className={styles.toolbar}>
        <label htmlFor="reported-result">Paste a paragraph</label>
        {previous !== undefined && <button type="button" onClick={() => replace(previous)}>Undo change</button>}
        {text && <button type="button" onClick={() => replace("", text)}>Clear</button>}
        {text !== sampleParagraph && <button type="button" onClick={() => replace(sampleParagraph, text || previous)}>Reset</button>}
      </div>
      <div className={styles.chips} role="group" aria-label="Try a real example">
        <span>Try:</span>
        {examples.map(item => (
          <button
            key={item.id}
            type="button"
            className={styles.chip}
            aria-pressed={text === item.text}
            onClick={() => replace(item.text, text !== item.text ? text : previous)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div className={styles.editor}>
        <div aria-hidden="true" ref={mirror}>
          {flagged.map(({start,excerpt},i) => {
            const prior = flagged[i-1];
            return <Fragment key={start}>{text.slice(prior ? prior.start + prior.excerpt.length : 0,start)}<mark>{excerpt}</mark></Fragment>;
          })}
          {text.slice(lastFlag ? lastFlag.start + lastFlag.excerpt.length : 0)}{"\u200b"}
        </div>
        <textarea id="reported-result" ref={input} spellCheck={false} autoComplete="off" autoCorrect="off" value={text}
          placeholder="Paste text from a paper or manuscript…"
          onScroll={event => {if (mirror.current) mirror.current.scrollTop = event.currentTarget.scrollTop;}}
          onPaste={event => {
            count("home_checker_paste");
            if (!example || event.currentTarget.selectionStart !== event.currentTarget.selectionEnd) return;
            event.preventDefault();
            edit(event.clipboardData.getData("text/plain"));
          }}
          onChange={event => edit(event.target.value)}/>
      </div>
      <div className={styles.cite}>{matchedExample ? <>
        <span>Adapted from <a href={matchedExample.doiUrl}>{matchedExample.source}</a></span>
        <a href={matchedExample.casePath}>PubBug analysis ↗</a>
      </> : "Checked locally in this browser"}</div>
    </div>
    <div className={styles.report} data-outcome={passed ? "passed" : undefined}>
      <div role="status" className={styles.summary}>
        {passed ? <>
          <CircleCheck size={21} aria-hidden="true"/>
          {checked === 1 ? "1 check passed" : `All ${checked} checks passed`}
        </> : <>
          {checked} {checked === 1 ? "check" : "checks"}
          {flagged.length > 0 && <span data-flag="true">{flagged.length} {flagged.length === 1 ? "discrepancy" : "discrepancies"}</span>}
          {unchecked > 0 && <span>{unchecked} unchecked</span>}
        </>}
      </div>
      {results[0]?.excerpt && <div className={styles.head}><span>Statistic</span><span>Reported</span><span>Recomputed</span></div>}
      {results.map(({state, message, detail, comparison, edit:change, start, excerpt}, index) => {
        if (!excerpt) return <p className={styles.note} key={start}>{message}</p>;
        const open = active === start;
        return <div className={styles.result} key={start}>
          <button type="button" className={styles.row} aria-expanded={open} onClick={() => {
            setActive(open ? undefined : start);
            if (open) return;
            input.current?.focus();
            input.current?.setSelectionRange(start, start + excerpt.length);
          }}>
            <span><span className={styles.instruction}>Select result {index + 1} in paragraph. </span>{comparison?.label ?? excerpt}</span>
            <span>{comparison?.reported ?? "—"}</span>
            <span data-flag={state === "flag"}>
              {state === "match" && <Check size={16} strokeWidth={3} aria-hidden="true"/>}
              {state === "flag" && <TriangleAlert size={14} aria-hidden="true"/>}
              {comparison?.computed ?? "Unchecked"}
              <span className={styles.instruction}> {message}</span>
            </span>
            <ChevronDown size={14} aria-hidden="true"/>
          </button>
          {(open || change || !comparison) && <div className={styles.detail}>
            {(open || !comparison) && <span>{detail ?? message}</span>}
            {change && <button type="button" onClick={() => { if (!example) count("home_checker_fix"); replace(change.corrected,text); }}>Use {change.suggestion}</button>}
          </div>}
        </div>;
      })}
      {matchedExample && <>
        <p className={styles.note}>{matchedExample.note}</p>
        <div className={styles.nextRow}>
          <span>Paste your own paragraph above to check locally</span>
          <a href="/notebook">Private draft checker</a>
        </div>
      </>}
      {!example && checked > 0 && <div className={styles.nextRow}>
        <a href="/notebook">Continue in private draft checker</a>
        <button type="button" onClick={() => void copySummary()}>{copied ? "Copied" : "Copy check summary"}</button>
        <a href="/?papers=1">Look up a paper by DOI</a>
      </div>}
    </div>
  </div>;
}
