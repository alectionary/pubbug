"use client";
import { useEffect, useState } from "react";
import { count, progress, recordEvent } from "@/lib/participation";
import { paperLink } from "@/lib/community";
import styles from "./PaperRecord.module.css";

export type Finding = {
  title: string; lead: string; path: string; paper: string; doi: string;
  journal: string; year: number;
  status: string; id: string; response?: string | undefined;
};

export function PaperView() {
  useEffect(() => { progress("paper_open"); }, []);
  return null;
}

export function FindingView() {
  useEffect(() => {
    progress("finding");
    function trackLink(event: MouseEvent) {
      if (!(event.target instanceof Element)) return;
      const link = event.target.closest("a");
      if (link?.hash === "#verify") progress("review_open");
      else if (link?.closest(".case-primary-actions") && link.hash !== "#discussion") progress("evidence_open");
    }
    document.addEventListener("click", trackLink);
    return () => document.removeEventListener("click", trackLink);
  }, []);
  useEffect(() => {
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
  const [error, showError] = useState(false);
  const [busy, setBusy] = useState(false);
  const reasons = { clear: "Yes", unclear: "I need more context", source_hard: "I can’t access the source", too_much: "Too technical" } as const;
  return sent ? <p role="status">Thanks for the feedback.</p> : (
    <div className={styles.feedback}>
      <strong>Was this explanation clear?</strong>
      <p>Anonymous feedback about the writing.</p>
      {error && <p role="status">Feedback wasn’t recorded. Reporting requires tab storage and respects Do Not Track.</p>}
      {Object.entries(reasons).map(([key,label]) => <button className="run" key={key} disabled={busy} onClick={async () => {
        setBusy(true);
        const ok = await recordEvent(key as keyof typeof reasons);
        setSent(ok);
        showError(!ok);
        setBusy(false);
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
