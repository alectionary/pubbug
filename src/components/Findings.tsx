"use client";
import type { FindingObservation, FindingTypeId } from "@/lib/domain/finding-types";
import { reviewLine, type reviewStanding } from "@/lib/domain/result-check";
import { Evidence, SizeComparison, useDiscovery } from "./Discovery";
import { QuickFollowButton, useList } from "./Following";
import { Follow, ShareFinding } from "./Investigation";
import type { Proof } from "@/lib/proof";
import { useEffect, useState } from "react";
import { Check, Plus } from "lucide-react";
import { count, progress, recordEvent } from "@/lib/participation";
import { paperLink } from "@/lib/community";
import styles from "./Directory.module.css";

export type Finding = {
  standing?: ReturnType<typeof reviewStanding>;
  change?: string; authorReply?: boolean;
  boundary?: string | undefined; invitation?: string;
  aspect?:string | undefined; walkthrough?:boolean; caption?: string | undefined; assumption?: string; film?: string | undefined; title: string; lead: string; path: string; paper: string; doi: string;
  journal: string; year: number;
  eligible:boolean; impact:string; caseId:string; hash?:string | undefined; community:boolean; group:string; open:boolean; proof?:Proof | undefined; slug:string; target:string;
  findingTypes: FindingTypeId[];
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

function activityCues(item: Finding, live: boolean) {
  const cues: string[] = [];
  if (item.film) cues.push("Video");
  if (item.proof && item.eligible) cues.push("Interactive check");
  else if (item.walkthrough && !item.film) cues.push("Walkthrough");
  if (item.authorReply || item.response) cues.push("Author replied");
  if (live && item.standing) cues.push(reviewLine(item.standing));
  return cues;
}

const EMPTY_OBSERVATIONS: FindingObservation[] = [];

export function Findings({
  items,
  observations = EMPTY_OBSERVATIONS,
  observationCounts,
  loadObservations,
  live,
  weekly,
}: {
  weekly: { slug: string; question: string } | null;
  items: Finding[];
  observations?: FindingObservation[] | undefined;
  observationCounts?: Partial<Record<FindingTypeId, number>> | undefined;
  loadObservations?: (() => void) | undefined;
  live: boolean;
}) {
  const { view, controls, visible, visibleObservations, limit, setLimit, opened } = useDiscovery(
    items,
    observations,
    observationCounts,
    loadObservations,
  );
  const following = useList();
  useEffect(() => { count("feed"); }, []);
  const [expanded,expand] = useState<string[]>([]);
  const shownCases = visible.slice(0, limit);
  const remaining = Math.max(0, limit - shownCases.length);
  const shownObservations = visibleObservations.slice(0, remaining);
  const totalVisible = visible.length + visibleObservations.length;
  return <section className={styles.stream} aria-label="Findings">
    {controls}
    <p className={styles.limit}>Bunsen and PubBug share an editor. {live && <>Independent human reproductions cover {items.filter(i=>i.standing?.independent).length} of {items.length} findings.</>} <a href="/participation">Who checked them?</a> · <a href="/outcomes">What we revised</a></p>
    {!live && <p role="status">Community reviews are unavailable. Showing saved findings only.</p>}
    {following.failed && <p role="alert">Browser storage is unavailable.</p>}
    {!totalVisible && <p>No findings match these filters.</p>}
    <div className={styles.reading}>
    <div>
    {shownCases.map(item => {
      const isFollowing = Boolean(following.list[item.path]);
      const topicName = item.group ? "Topic · " + item.group : "";
      const isFollowingTopic = Boolean(topicName && following.list[topicName]);
      const cues = activityCues(item, live);
      return <article key={item.path} className={styles.story}>
      <div className={styles.byline}>
        <span>{[item.journal,item.year || null].filter(Boolean).join(" · ")}</span>
        <span>{item.status}</span>
        {cues.length > 0 && <span>{cues.join(" · ")}</span>}
        {opened.has(item.path) && <span style={{color:"var(--dim)",fontWeight:400}}>Read</span>}
      </div>
      {item.change && <a href={item.path+"#revision"}><strong>{item.change}</strong></a>}
      <h3><a href={item.path}>{item.title}</a></h3>
      {item.lead && item.lead !== item.title && <p>{item.lead}</p>}
      {item.boundary && <p className={styles.limit}>{item.boundary}</p>}
      {item.authorReply && <a href={item.path+"#author-replies"}>Read the author response · self-declared</a>}
      {item.response && <p><b>Author response</b> {item.response}</p>}
      {item.revision && view==="Responses & revisions" && <p><b>What changed</b> {item.revision}</p>}
      <SizeComparison item={item}/>
      <div className={styles.evidenceRow}>
      <a className={styles.read} href={item.path}>Read the finding</a>
      <QuickFollowButton item={item} items={items} state={following} className={isFollowing ? "run watched" : "run"}/>
      {item.group && <button type="button" className={isFollowingTopic ? "run watched" : "run"} aria-pressed={isFollowingTopic} aria-label={(isFollowingTopic ? "Unfollow topic " : "Follow topic ") + item.group} onClick={() => {
        if (isFollowingTopic) following.save(topicName);
        else if (following.save(topicName, items.filter(x => x.group === item.group).map(x => x.version))) {
          count("follow");
          count("follow_topic");
        }
      }}>{isFollowingTopic ? <Check size={14} aria-hidden="true"/> : <Plus size={14} aria-hidden="true"/>}{item.group}</button>}
      <Evidence key={view} item={item} math={view==="Run calculations"}/>
      <details className={styles.more} onToggle={event=>{const open=event.currentTarget.open; expand(old=>open ? [...old,item.path] : old.filter(path=>path!==item.path));}}>
        <summary>Source and reports{live && item.reviews+item.challenges>0 ? " ("+(item.reviews+item.challenges)+")" : ""}</summary>
        <a className={styles.citation} href={paperLink(item.doi)}>{item.paper}</a>
        {live && !!(item.reviews || item.challenges) && <p><a href={item.path+"#review"}>{item.reviews} {item.reviews===1 ? "reported match" : "reported matches"} · {item.challenges} {item.challenges===1 ? "challenge" : "challenges"}</a></p>}
        <div className={styles.links}>
          <a href={item.path+item.target}>Check the evidence</a>
          <a href={item.path+"#verify"}>Share your result</a>
          <a href={"/studio?check="+encodeURIComponent(item.slug)+"#load"}>Investigate with AI</a>
        </div>
        {expanded.includes(item.path) && <><Follow item={item} items={items}/><ShareFinding item={item}/></>}
      </details>
      </div>
    </article>;
    })}
    {shownObservations.map(obs => (
      <article key={obs.id} className={styles.story}>
        <div className={styles.byline}>
          <span>{[obs.journal, obs.year || null].filter(Boolean).join(" · ")}</span>
          <span>{obs.kindLabel}</span>
          {obs.noteCount > 1 && <span>{obs.noteCount} observations</span>}
          {obs.priorWork && obs.priorWork.length > 0 && (
            <span>Earlier work by {obs.priorWork.join(" and ")}</span>
          )}
        </div>
        <h3><a href={obs.path}>{obs.title}</a></h3>
        {obs.lead && <p>{obs.lead}</p>}
        <div className={styles.evidenceRow}>
          <a className={styles.read} href={obs.path}>
            {obs.kind === "blacklight-replay" ? "Read replay" : "See calculation"}
          </a>
          {obs.doi && <a className={styles.citation} href={obs.paperPath}>{obs.doi}</a>}
        </div>
      </article>
    ))}
    {totalVisible > limit && <button className="run" onClick={() => setLimit(limit + 10)}>Show more findings</button>}
    </div>
    <aside className={styles.investigate} aria-label="More from PubBug">
      {weekly && <div>
        <h3>This week’s investigation</h3>
        <a href={"/weekly/"+weekly.slug}>{weekly.question}</a>
      </div>}
      <div>
        <h3>What changed</h3>
        <a href="/cases/PB-021#revision">Why PubBug withdrew a claim about three percentages</a>
        <a href="/outcomes">Corrections and revisions</a>
        <a href="/literature">How later papers used a result</a>
      </div>
      <div>
        <h3>Explore the evidence</h3>
        <a href="/cases">Browse cases</a>
        <a href="/investigations">Investigations</a>
        <a href="/investigations/blacklight#results">Blacklight results</a>
        <a href="/context">How to read an AI audit</a>
      </div>
    </aside>
    </div>
  </section>;
}
