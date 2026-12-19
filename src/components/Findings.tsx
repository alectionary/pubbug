"use client";
import { Evidence, SizeComparison, useDiscovery } from "./Discovery";
import { Follow, ShareFinding } from "./Investigation";
import type { Proof } from "@/lib/proof";
import { Fragment, useEffect, useState } from "react";
import { count, progress, recordEvent } from "@/lib/participation";
import { paperLink } from "@/lib/community";
import styles from "./PaperRecord.module.css";

export type Finding = {
  change?: string; authorReply?: boolean;
  boundary?: string | undefined; invitation?: string;
  aspect?:string | undefined; walkthrough?:boolean; caption?: string | undefined; assumption?: string; film?: string | undefined; title: string; lead: string; path: string; paper: string; doi: string;
  journal: string; year: number;
  eligible:boolean; impact:string; caseId:string; hash?:string | undefined; community:boolean; group:string; open:boolean; proof?:Proof | undefined; slug:string; target:string;
  location:string; question:string; source:string; version:string;
  revision?:string | undefined; reviews:number; challenges:number; comments:number;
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
      else if (link?.closest(".case-primary-actions, .result-check") && !["#discussion","#investigation"].includes(link.hash)) progress("evidence_open");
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

export function Findings({items, live, weekly}: {weekly:{slug:string;question:string}|null; items: Finding[]; live: boolean}) {
  const {view,controls,visible,limit,setLimit} = useDiscovery(items);
  useEffect(() => { count("feed"); }, []);
  const [expanded,expand] = useState<string[]>([]);
  return <section className={styles.stream} aria-label="Findings">
    <div className={styles.feedHead}>
      <h2>Findings</h2>
      <a href="/?following=1">Following</a>
    </div>
    {controls}
    {!live && <p role="status">Community reviews are unavailable. Showing saved findings only.</p>}
    {!visible.length && <p>No findings in this view right now.</p>}
    {visible.slice(0,limit).map((item,index) => <Fragment key={item.path}>
    <article className={styles.story}>
      <div className={styles.byline}>{[item.journal,item.year || null].filter(Boolean).join(" · ")}<span>{item.status}</span>
        {item.walkthrough && <a className={styles.watch} href={item.path+"#walkthrough"}>View walkthrough</a>}
        {item.film && <a className={styles.watch} href={item.path+"#film"} aria-label={"Watch the comparison. "+item.title}>
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path fill="currentColor" d="M2 1L11 6L2 11Z"/></svg>Watch the comparison
        </a>}
      </div>
      {item.change && <a href={item.path+"#revision"}><strong>{item.change}</strong></a>}
      <h3><a href={item.path}>{item.title}</a></h3>
      {item.lead && item.lead !== item.title && <p>{item.lead}</p>}
      {item.boundary && <p><strong>What this means</strong> · {item.boundary}</p>}
      {item.authorReply && <a href={item.path+"#author-replies"}>Read the author response · self-declared</a>}
      {item.response && <p><b>Author response</b> {item.response}</p>}
      {item.revision && view==="Responses & revisions" && <p><b>What changed</b> {item.revision}</p>}
      <SizeComparison item={item}/>
      <div className={styles.evidenceRow}>
      <Evidence key={view} item={item} math={view==="Run calculations"}/>
      <details className={styles.more} onToggle={event=>{const open=event.currentTarget.open; expand(old=>open ? [...old,item.path] : old.filter(path=>path!==item.path));}}>
        <summary>Source and reviews{live && item.reviews+item.challenges>0 ? " ("+(item.reviews+item.challenges)+")" : ""}</summary>
        <a className={styles.citation} href={paperLink(item.doi)}>{item.paper}</a>
        {live && !!(item.reviews || item.challenges) && <p><a href={item.path+"#review"}>{item.reviews} {item.reviews===1 ? "reported match" : "reported matches"} · {item.challenges} {item.challenges===1 ? "challenge" : "challenges"}</a></p>}
        <a href={item.path+item.target}>Check the evidence</a> · <a href={item.path+"#verify"}>Share your result</a> · <a href={"/studio?check="+encodeURIComponent(item.slug)+"#load"}>Investigate with AI</a>
        {expanded.includes(item.path) && <><Follow item={item} items={items}/><ShareFinding item={item}/></>}
      </details>
      </div>
    </article>
    {index === 0 && view === "Featured" && <aside className={styles.investigate}>
      {weekly && <div><strong>This week’s investigation</strong><a href={"/weekly/"+weekly.slug}>{weekly.question}</a></div>}
      <div><strong>When PubBug changes its mind</strong><a href="/cases/PB-021#revision">Why three percentages can look impossible when studies are pooled</a><a href="/outcomes">See revisions and journal updates →</a><a href="/literature">Check where later papers used a result →</a></div>
    </aside>}
    </Fragment>)}
    {visible.length > limit && <button className="run" onClick={() => setLimit(limit + 10)}>Show more findings</button>}
    <div className={styles.archive}><a href="/cases">Browse cases</a><a href="/outcomes">What changed</a><a href="/investigations">Investigations</a><a href="/investigations/blacklight#results">Blacklight results</a></div>
  </section>;
}
