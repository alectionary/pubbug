"use client";
import { useEffect, useState } from "react";
import { count, progress } from "@/lib/participation";
import type { Proof } from "@/lib/proof";
import { paperLink } from "@/lib/community";
import { Replay } from "./Replay";
import styles from "./PaperRecord.module.css";

export type Finding = {
  title: string; lead: string; path: string; paper: string; doi: string;
  journal: string; year: number; location: string; source: string;
  proof?: Proof | undefined; status: string; id: string; response?: string | undefined;
};

export function FindingView() {
  useEffect(() => { progress("finding"); }, []);
  return null;
}

export function Feedback() {
  const [sent, setSent] = useState(false);
  const reasons = { reading_only: "Just reading", source_hard: "I can’t access the source", unclear: "I don’t understand the check", too_much: "Too much work" } as const;
  return sent ? <p role="status">Thanks for the feedback.</p> : (
    <details className={styles.feedback}>
      <summary>What’s stopping you from checking this?</summary>
      <p>One anonymous tap. No account needed.</p>
      {Object.entries(reasons).map(([key,label]) => <button className="run" key={key} onClick={() => {
        count(key as keyof typeof reasons);
        setSent(true);
      }}>{label}</button>)}
    </details>
  );
}

export function Findings({items, live}: {items: Finding[]; live: boolean}) {
  const [expanded, setExpanded] = useState<string[]>([]);
  const [limit, setLimit] = useState(10);
  const [math, setMath] = useState(false);
  const list = math ? items.filter(item => item.proof) : items;
  useEffect(() => { count("feed"); }, []);
  return <section className={styles.stream} aria-label="Findings">
    <div className={styles.bar}>
      <h2>Findings</h2>
      <div className={styles.filters}>
        {["All", "Try the math"].map((name,i) => <button key={name} aria-pressed={math === Boolean(i)} onClick={() => {setMath(Boolean(i)); setLimit(10);}}>{name}</button>)}
      </div>
    </div>
    {!live && <p role="status">Community reviews are unavailable. Showing saved findings only.</p>}
    {list.slice(0,limit).map(item => <article key={item.path} className={styles.story}>
      <div className={styles.byline}>{[item.journal,item.year || null].filter(Boolean).join(" · ")}<span>{item.status}</span></div>
      <h3><a href={item.path}>{item.title}</a></h3>
      {item.lead && item.lead !== item.title && <p>{item.lead}</p>}
      {item.response && <p><b>Author response</b> {item.response}</p>}
      <details onToggle={event => {
        if (event.currentTarget.open) {
          progress("finding");
          if (item.proof) { setExpanded(prev => prev.includes(item.path) ? prev : [...prev,item.path]); count("math_run"); }
        }
      }}>
        <summary>{item.proof ? "Check the math" : "See the evidence"}</summary>
        <div className={styles.working}>
          {item.proof && expanded.includes(item.path) && <Replay proof={item.proof} defaultOpen />}
          <p>Look at <strong>{item.location}</strong> in <a target="_blank" rel="noreferrer" href={item.source}>the original source ↗</a>.</p>
          <div className={styles.caseFoot}>
            <a className="cta" href={item.path + "#verify"}>Share your result</a>
            <a href={item.path}>Read the full finding</a>
          </div>
          <Feedback/>
        </div>
      </details>
      <a className={styles.citation} href={paperLink(item.doi)}>{item.paper}</a>
    </article>)}
    {list.length > limit && <button className="run" onClick={() => setLimit(limit + 10)}>Show more findings</button>}
    <div className={styles.shortcuts}><a href="/cases">Filter all cases</a><a href="/checks">Find a question to investigate</a></div>
  </section>;
}
