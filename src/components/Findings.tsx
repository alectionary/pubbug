"use client";
import { useEffect, useState } from "react";
import { count, progress } from "@/lib/participation";
import { paperLink } from "@/lib/community";
import styles from "./PaperRecord.module.css";

export type Finding = {
  title: string; lead: string; path: string; paper: string; doi: string;
  journal: string; year: number;
  status: string; id: string; response?: string | undefined;
};

export function FindingView() {
  useEffect(() => {
    progress("finding");
    const end = document.querySelector(".case-story > :last-child");
    if (!end || !("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        progress("story_end");
        observer.disconnect();
      }
    });
    observer.observe(end);
    return () => observer.disconnect();
  }, []);
  return null;
}

export function Feedback() {
  const [sent, setSent] = useState(false);
  const reasons = { clear: "Yes", unclear: "I need more context", source_hard: "I can’t access the source", too_much: "Too technical" } as const;
  return sent ? <p role="status">Thanks for the feedback.</p> : (
    <div className={styles.feedback}>
      <strong>Was this explanation clear?</strong>
      <p>Anonymous feedback about the writing.</p>
      {Object.entries(reasons).map(([key,label]) => <button className="run" key={key} onClick={() => {
        count(key as keyof typeof reasons);
        setSent(true);
      }}>{label}</button>)}
    </div>
  );
}

export function Findings({items, live}: {items: Finding[]; live: boolean}) {
  const [limit, setLimit] = useState(10);
  useEffect(() => { count("feed"); }, []);
  return <section className={styles.stream} aria-label="Findings">
    <div className={styles.bar}><h2>Findings</h2><a href="/cases">Browse cases</a></div>
    {!live && <p role="status">Community reviews are unavailable. Showing saved findings only.</p>}
    {items.slice(0,limit).map(item => <article key={item.path} className={styles.story}>
      <div className={styles.byline}>{[item.journal,item.year || null].filter(Boolean).join(" · ")}<span>{item.status}</span></div>
      <h3><a href={item.path}>{item.title}</a></h3>
      {item.lead && item.lead !== item.title && <p>{item.lead}</p>}
      {item.response && <p><b>Author response</b> {item.response}</p>}
      <a className={styles.read} href={item.path} aria-label={"Read the finding · " + item.title}>Read the finding →</a>
      <a className={styles.citation} href={paperLink(item.doi)}>{item.paper}</a>
    </article>)}
    {items.length > limit && <button className="run" onClick={() => setLimit(limit + 10)}>Show more findings</button>}
    <div className={styles.shortcuts}><a href="/start">Try a guided check</a><a href="/checks">Find a question to investigate</a></div>
  </section>;
}
