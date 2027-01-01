"use client";
import type { FindingObservation, FindingTypeId } from "@/lib/domain/finding-types";
import type { HomeFindingsSummary } from "@/lib/domain/home-findings";
import type { reviewStanding } from "@/lib/domain/result-check";
import { reviewSummary } from "@/lib/domain/review-summary-pure";
import { Evidence, SizeComparison, useDiscovery } from "./Discovery";
import { QuickFollowButton, useList } from "./Following";
import type { Proof } from "@/lib/proof";
import { useEffect, useState } from "react";
import { count, progress, recordEvent, readingAction } from "@/lib/participation";
import { rememberReading, useImpressions, type HomeFeed } from "./useHomeFeed";
import styles from "./Directory.module.css";

export type Finding = {
  feed: { topics:string[]; dated:number; tier:"high"|"major"|"bounded"; core:boolean; citations:number; inactive:boolean };
  standing?: ReturnType<typeof reviewStanding> | undefined;
  match?: boolean | undefined;
  change?: string | undefined;
  authorReply?: boolean | undefined;
  boundary?: string | undefined;
  invitation?: string | undefined;
  aspect?: string | undefined;
  walkthrough?: boolean | undefined;
  caption?: string | undefined;
  assumption?: string | undefined;
  film?: string | undefined;
  title: string;
  lead: string;
  path: string;
  paper: string;
  doi: string;
  journal: string;
  year: number;
  eligible: boolean;
  impact: string;
  caseId: string;
  hash?: string | undefined;
  community: boolean;
  group: string;
  open: boolean;
  proof?: Proof | undefined;
  slug: string;
  target: string;
  findingTypes: FindingTypeId[];
  location: string;
  question: string;
  source: string;
  version: string;
  revision?: string | undefined;
  reviews: number;
  challenges: number;
  comments: number;
  status: string;
  id: string;
  response?: string | undefined;
};

export function PaperView() {
  useEffect(() => { progress("paper_open"); }, []);
  return null;
}

export function FindingView({path}:{path:string}) {
  useEffect(() => {
    progress("finding");
    function markSection() {
      const current = document.querySelector(":target")?.closest(".case-pane");
      const id = current?.classList.contains("case-conversation") ? "discussion" : current?.classList.contains("case-review") ? "verify" : current?.id || "review";
      for (const link of document.querySelectorAll<HTMLAnchorElement>(".case-primary-actions a")) {
        if (link.hash === "#" + id) link.setAttribute("aria-current", "location");
        else link.removeAttribute("aria-current");
      }
    }
    function syncSection() {
      window.history.replaceState(window.history.state, "", window.location.href);
      markSection();
    }
    markSection();
    window.addEventListener("hashchange", syncSection);
    function trackLink(event: MouseEvent) {
      if (!(event.target instanceof Element)) return;
      const link = event.target.closest("a");
      if (!link || !link.closest(".case-shell") || (event.type === "auxclick" && event.button !== 1)) return;
      const action = readingAction(link.getAttribute("href") || "", Boolean(link.closest(".case-story, .source-links, .source-list, .brief-artifact-list")));
      if (action) {
        rememberReading(path);
        progress(action);
      }
    }
    document.addEventListener("click", trackLink);
    document.addEventListener("auxclick", trackLink);
    return () => {
      window.removeEventListener("hashchange", syncSection);
      document.removeEventListener("click", trackLink);
      document.removeEventListener("auxclick", trackLink);
    };
  }, [path]);
  useEffect(() => {
    const end = document.querySelector(".case-story > :last-child");
    if (!end || !("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        rememberReading(path);
        progress("story_end");
        observer.disconnect();
      }
    });
    observer.observe(end);
    return () => observer.disconnect();
  }, [path]);
  return null;
}

export function Feedback() {
  const [sent, setSent] = useState(false);
  const [error, showError] = useState(false);
  const [busy, setBusy] = useState(false);
  const reasons = { clear: "Yes", unclear: "I need more context", source_hard: "Can’t access source", too_much: "Too technical" } as const;
  return sent ? <p role="status">Thanks for the feedback.</p> : (
    <div className={styles.feedback}>
      <strong>Was this explanation clear?</strong>

      {error && <p role="status">Feedback not saved. Needs tab storage and respects Do Not Track.</p>}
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
  if (live && item.standing) cues.push(reviewSummary(item.standing, item.match));
  return cues;
}

const EMPTY_OBSERVATIONS: FindingObservation[] = [];

export function Findings({
  feed,
  items,
  observations = EMPTY_OBSERVATIONS,
  observationCounts,
  loadObservations,
  findingsSummary,
  loadFindings,
  findingsLoaded = true,
  findingsLoading = false,
  live,
  weekly,
}: {
  feed: HomeFeed;
  weekly: { slug: string; question: string } | null;
  items: Finding[];
  observations?: FindingObservation[] | undefined;
  observationCounts?: Partial<Record<FindingTypeId, number>> | undefined;
  loadObservations?: (() => void) | undefined;
  findingsSummary?: HomeFindingsSummary | undefined;
  loadFindings?: (() => Promise<Finding[]>) | undefined;
  findingsLoaded?: boolean | undefined;
  findingsLoading?: boolean | undefined;
  live: boolean;
}) {
  const { view, controls, history, visible, visibleObservations, totalCount, limit, setLimit, opened } = useDiscovery(
    items,
    feed,
    observations,
    observationCounts,
    loadObservations,
    findingsSummary,
    loadFindings,
    findingsLoaded,
  );
  const following = useList();
  useEffect(() => { count("feed"); }, []);
  const shownCases = visible.slice(0, limit);
  useImpressions(shownCases.map(item=>item.version).join(","));
  const reasons = new Map(feed.ranked.map(entry=>[entry.item.path,entry.reason]));
  const remaining = Math.max(0, limit - shownCases.length);
  const shownObservations = visibleObservations.slice(0, remaining);
  const totalVisible = visible.length + visibleObservations.length;
  const independentCount = !findingsLoaded && findingsSummary
    ? findingsSummary.independent
    : items.filter(i=>i.standing?.independent).length;
  const totalFindingsCount = !findingsLoaded && findingsSummary
    ? findingsSummary.total
    : items.length;
  return <section className={styles.stream} aria-label="Findings">
    {controls}
    {!live && <p role="status">Saved findings only. Live reviews offline.</p>}
    {following.failed && <p role="alert">Browser storage is unavailable.</p>}
    {!totalVisible && (findingsLoading ? <p role="status">Loading findings…</p> : <p>No findings match these filters.</p>)}
    <div className={styles.reading}>
    <div>
    {shownCases.map(item => {
      const isFollowing = Boolean(following.list[item.path]);
      const cues = activityCues(item, live);
      return <article key={item.path} data-finding-version={item.version} className={styles.story}>
      <div className={styles.byline}>
        {feed.order==="For you" && reasons.get(item.path) && <span>{reasons.get(item.path)}</span>}
        {feed.order==="Latest" && item.feed.dated>0 && <span>Finding · {new Date(item.feed.dated).toISOString().slice(0,10)}</span>}
        {feed.order==="Impact" && !item.feed.inactive && <span>{item.feed.tier==="high" ? "High impact" : item.feed.tier==="major" ? "Major impact" : "Bounded impact"}</span>}
        <span>{[item.journal,item.year || null].filter(Boolean).join(" · ")}</span>
        {(!live || !item.standing || (!item.open && !item.match)) && <span>{item.status}</span>}
        {cues.length > 0 && <span>{cues.join(" · ")}</span>}
        {opened.has(item.path) && <span style={{color:"var(--dim)",fontWeight:400}}>Read</span>}
      </div>
      {item.change && <a href={item.path+"#revision"}><strong>{item.change}</strong></a>}
      <h3><a href={item.path}>{item.title}</a></h3>
      {item.lead && item.lead !== item.title && <p>{item.lead}</p>}
      {item.boundary && <p className={styles.limit}>{item.boundary}</p>}
      {item.authorReply && <a href={item.path+"#author-replies"}>Author response (identity unverified)</a>}
      {item.response && <p><b>Author response</b> {item.response}</p>}
      {item.revision && view==="Responses & revisions" && <p><b>What changed</b> {item.revision}</p>}
      <SizeComparison item={item}/>
      <div className={styles.evidenceRow}>
      <a className={styles.read} href={item.path}>Read the finding</a>
      <QuickFollowButton item={item} items={items} state={following} className={isFollowing ? "run watched" : "run"}/>
      <Evidence key={view} item={item} math={view==="Run calculations"}/>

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
            <span>Prior work by {obs.priorWork.join(" and ")}</span>
          )}
        </div>
        <h3><a href={obs.path}>{obs.title}</a></h3>
        {obs.lead && <p>{obs.lead}</p>}
        <div className={styles.evidenceRow}>
          <a className={styles.read} href={obs.path}>
            {obs.kind === "image-observation" ? "Inspect images" : obs.kind === "blacklight-replay" ? "Read replay" : "See calculation"}
          </a>
          {obs.doi && <a className={styles.citation} href={obs.paperPath}>{obs.doi}</a>}
        </div>
      </article>
    ))}
    {totalCount > limit && <button className="run" onMouseEnter={() => { void loadFindings?.(); }} onFocus={() => { void loadFindings?.(); }} onClick={() => { void loadFindings?.(); setLimit(limit + 10); }}>More findings</button>}
    </div>
    <aside className={styles.investigate} aria-label="More from PubBug">
      {weekly && <div>
        <h3>This week’s investigation</h3>
        <a href={"/weekly/"+weekly.slug}>{weekly.question}</a>
      </div>}
      <div>
        <h3>What changed</h3>
        <a href="/cases/PB-021#revision">Why PubBug withdrew a percentage claim</a>
        <a href="/outcomes">Corrections &amp; revisions</a>
        <a href="/literature">How later papers used a result</a>
        <a href="/citations">Explore citation maps</a>
      </div>
      <div>
        <h3>Explore the evidence</h3>
        <a href="/cases">Browse cases</a>
        <a href="/assessments" id="evidence-assessments">Evidence assessments</a>
        <a href="/image-audits">Image audits</a>
        <a href="/observations">Paper observations</a>
        <a href="/second-reading">Independent source review</a>
        <a href="/context">Reading an AI audit</a>
      </div>
      <div>
        <h3>Who checked this?</h3>
        <p>Bunsen and PubBug share an editor. {live && <>Independent readers reproduced {independentCount} of {totalFindingsCount} findings.</>}</p>
        <a href="/participation">Review activity</a>
      </div>
    </aside>
    </div>
    {history}
  </section>;
}
