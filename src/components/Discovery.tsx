"use client";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { markOpened, readOpened, openedEvent, type HomeFeed } from "./useHomeFeed";
import { Calculator, Play, Shuffle, SlidersHorizontal, X } from "lucide-react";
import {
  FINDING_TYPES,
  findingTypeMeta,
  type FindingObservation,
  type FindingTypeId,
} from "@/lib/domain/finding-types";
import {
  HOME_FINDING_FILTERS,
  HOME_INITIAL_FINDINGS_LIMIT,
  type HomeFindingFilterName,
  type HomeFindingsSummary,
} from "@/lib/domain/home-findings";
import type { Finding } from "./Findings";
import { followingKey, syncFollowingUnread } from "./Following";
import { count } from "@/lib/participation";
import s from "./Discovery.module.css";

export { readOpened, openedEvent } from "./useHomeFeed";

const Replay = dynamic(() => import("./Replay").then((m) => m.Replay), {
  loading: () => <p role="status">Loading calculation…</p>,
});

const defaultLimit = HOME_INITIAL_FINDINGS_LIMIT;

export function MarkOpened({path, hash}: {path:string; hash:string}) {
  useEffect(() => markOpened(path, hash), [path,hash]);
  return null;
}

function unopened(items:Finding[]) {
  const seen = readOpened(items);
  return items.filter(item => !seen.has(item.path));
}

export function useDiscovery(
  items: Finding[],
  feed: HomeFeed,
  observations: FindingObservation[] = [],
  observationCounts?: Partial<Record<FindingTypeId, number>>,
  loadObservations?: () => void,
  findingsSummary?: HomeFindingsSummary,
  loadFindings?: () => Promise<Finding[]>,
  findingsLoaded = true,
) {
  const [view,setView] = useState<HomeFindingFilterName>("Featured");
  const [findingType,setFindingType] = useState<"all" | FindingTypeId>("all");
  const [topic,setTopic] = useState("");
  const [limit,setLimit] = useState(defaultLimit);
  const [caughtUp,setCaughtUp] = useState(false);
  const [opened,setOpened] = useState<Set<string>>(() => new Set());
  const [followingUnread,setFollowingUnread] = useState(0);
  useEffect(() => {
    const sync = () => setOpened(readOpened(items));
    sync();
    window.addEventListener("storage", sync);
    window.addEventListener(openedEvent, sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener(openedEvent, sync);
    };
  }, [items]);
  useEffect(() => {
    const sync = () => setFollowingUnread(syncFollowingUnread(items, true));
    sync();
    window.addEventListener("storage", sync);
    window.addEventListener(followingKey, sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener(followingKey, sync);
    };
  }, [items]);
  const filtered = feed.ranked.map(entry=>entry.item).filter(HOME_FINDING_FILTERS[view]);
  const topicMatched = filtered.filter(item => !topic || item.group === topic);
  const includeObs = view === "Featured" && !topic;
  const matching = findingType === "all"
    ? topicMatched
    : topicMatched.filter(item => item.findingTypes.includes(findingType));
  const matchingObservations = includeObs && findingType !== "all"
    ? observations.filter(obs => obs.findingTypes.includes(findingType))
    : [];
  const visible = matching;
  const obsTypeCount =
    includeObs && findingType !== "all"
      ? Math.max(matchingObservations.length, observationCounts?.[findingType] ?? 0)
      : matchingObservations.length;
  const useSummary = !findingsLoaded && Boolean(findingsSummary);
  const totalCount = useSummary && findingsSummary
    ? view === "Featured" && !topic && findingType === "all"
      ? findingsSummary.total
      : view === "Featured" && !topic && findingType !== "all"
        ? (findingsSummary.types[findingType] ?? 0) + obsTypeCount
        : view === "Featured" && topic && findingType === "all"
          ? findingsSummary.groups[topic] ?? visible.length
          : !topic && findingType === "all"
            ? findingsSummary.filters[view] ?? visible.length
            : visible.length + obsTypeCount
    : visible.length + obsTypeCount;
  const topicCount = useSummary && findingsSummary && view === "Featured"
    ? findingsSummary.total
    : topicMatched.length;
  const topicOptions = useSummary && findingsSummary && view === "Featured"
    ? Object.entries(findingsSummary.groups).toSorted(([a], [b]) => a.localeCompare(b))
    : [...new Set(filtered.map(item=>item.group))]
        .toSorted()
        .map(group=>[group, filtered.filter(item=>item.group===group).length] as const);
  function reset() {
    setLimit(defaultLimit);
    setCaughtUp(false);
  }
  function clearHistory() {
    feed.clear();
    setOpened(new Set());
    setCaughtUp(false);
  }
  const [expanded, setExpanded] = useState(false);
  const filteredView = view !== "Featured" || topic !== "" || findingType !== "all";
  const activeType = findingType === "all" ? null : findingTypeMeta(findingType);

  const controls = <>
    <div className={s.controls}>
      <h2>Findings <span aria-live="polite">{totalCount}</span></h2>
      <button type="button" disabled={!totalCount} title="Open an unread finding" onMouseEnter={()=>{void loadFindings?.();}} onFocus={()=>{void loadFindings?.();}} onClick={()=>{
        count("random_click");
        void (async () => {
          const all = !findingsLoaded && loadFindings ? await loadFindings() : visible;
          const pool = unopened(all.length ? all : visible);
          const pick = pool[Math.floor(Math.random()*pool.length)];
          if (pick) window.location.assign(pick.path);
          else setCaughtUp(true);
        })();
      }}><Shuffle size={16} aria-hidden="true"/>Random</button>
      <button type="button" aria-expanded={expanded} aria-controls="finding-filters" onMouseEnter={()=>{void loadFindings?.();}} onFocus={()=>{void loadFindings?.();}} onClick={()=>{void loadFindings?.(); setExpanded(!expanded);}}>
        <SlidersHorizontal size={16} aria-hidden="true"/>Filter
      </button>
      <a href="/?following=1">{followingUnread > 0 ? `Following (${followingUnread})` : "Following"}</a>
    </div>
    <div className={s.sort} role="group" aria-label="Order findings">
      {(["For you","Latest","Impact"] as const).map(order=>
        <button key={order} type="button" aria-pressed={feed.order===order}
          onMouseEnter={()=>{if (order !== "For you") void loadFindings?.();}}
          onFocus={()=>{if (order !== "For you") void loadFindings?.();}}
          onClick={()=>{if (order !== "For you") void loadFindings?.(); feed.setOrder(order); reset();}}>{order}</button>)}
      {feed.order==="For you" && totalCount>defaultLimit && <button type="button"
        onMouseEnter={()=>{void loadFindings?.();}}
        onFocus={()=>{void loadFindings?.();}}
        onClick={()=>{void loadFindings?.(); feed.refresh(visible.slice(0,limit)); reset();}}>Show different findings</button>}
    </div>
    <div className={s.typeStrip} hidden={!expanded} role="group" aria-label="Filter by finding type">
      <button
        type="button"
        aria-pressed={findingType === "all"}
        className={s.typeChip}
        onClick={() => { setFindingType("all"); reset(); }}
      >
        <span>All</span>
        <span className={s.typeCount}>{topicCount}</span>
      </button>
      {FINDING_TYPES.map(item => {
        const obsCount =
          observationCounts?.[item.id] ??
          observations.filter(obs => obs.findingTypes.includes(item.id)).length;
        const findingCount = useSummary && findingsSummary && view === "Featured" && !topic
          ? findingsSummary.types[item.id] ?? 0
          : topicMatched.filter(entry => entry.findingTypes.includes(item.id)).length;
        const countForType = findingCount + (includeObs ? obsCount : 0);
        return (
          <button
            key={item.id}
            type="button"
            title={item.description}
            aria-pressed={findingType === item.id}
            className={s.typeChip}
            onMouseEnter={() => { loadObservations?.(); void loadFindings?.(); }}
            onFocus={() => { loadObservations?.(); void loadFindings?.(); }}
            onClick={() => {
              const next = findingType === item.id ? "all" : item.id;
              if (next !== "all") {
                loadObservations?.();
                void loadFindings?.();
              }
              setFindingType(next);
              reset();
            }}
          >
            <span>{item.label}</span>
            <span className={s.typeCount}>{countForType}</span>
          </button>
        );
      })}
    </div>
    <div className={s.options} id="finding-filters" hidden={!expanded}>
      <label>Show
        <select aria-label="Filter findings" value={view} onChange={event=>{
          void loadFindings?.();
          setView(event.target.value as HomeFindingFilterName);
          setTopic("");
          reset();
        }}>
          {Object.entries(HOME_FINDING_FILTERS).map(([name,test])=>{
            const filterCount = useSummary && findingsSummary
              ? findingsSummary.filters[name as HomeFindingFilterName]
              : items.filter(test).length;
            return <option key={name} value={name}>{name === "Featured" ? "All findings" : name} ({filterCount})</option>;
          })}
        </select>
      </label>
      <label>Topic
        <select value={topic} onChange={event=>{void loadFindings?.(); setTopic(event.target.value); reset();}}>
          <option value="">All topics</option>
          {topicOptions.map(([group, groupCount])=>
            <option key={group} value={group}>{group} ({groupCount})</option>)}
        </select>
      </label>
    </div>
    {filteredView && <div className={s.applied}>
      <span className={s.appliedText}>
        {[activeType?.label, view !== "Featured" && view, topic].filter(Boolean).join(" · ")}
        {activeType && <span className={s.appliedNote}> {activeType.description}</span>}
      </span>
      <div className={s.appliedActions}>
        {activeType && <a href={"/cases?type=" + activeType.id}>Browse all in directory</a>}
        <button type="button" onClick={()=>{setFindingType("all");setView("Featured");setTopic("");reset();}}>Clear filters</button>
      </div>
    </div>}
  </>;
  const history = <div className={s.history}>
      <span role="status">{caughtUp ? <>All read here. <a href="/cases">Browse all cases</a></> : <>For you uses reads and follows in this browser. {opened.size > 0 && opened.size + " read."}</>}</span>
      <button type="button" onClick={clearHistory}>Reset read history</button>
    </div>;

  return {view,controls,history,visible,visibleObservations:matchingObservations,totalCount,limit,setLimit,opened};
}

export function SizeComparison({item}:{item:Finding}) {
  if (item.film !== "ozturk-2020-covid-xray-dimensions" || item.hash !== "e8fc764ebc5d64df8eede019c6c129ced80639f3272f29d1a615550f4cf71476") return null;
  return <figure className={s.sizes}>
    <table aria-label="Original X-ray files by size and label">
      <thead><tr><th scope="col">Image size</th><th scope="col">COVID</th><th scope="col">Other labels</th></tr></thead>
      <tbody>
        <tr><th scope="row">1,024 × 1,024 px</th><td>0</td><td><strong>1,000</strong></td></tr>
        <tr><th scope="row">Any other size</th><td><strong>125</strong></td><td>0</td></tr>
      </tbody>
    </table>
    <figcaption>Image sizes separated the groups before resizing. That cannot show what the model learned.</figcaption>
  </figure>;
}

export function Evidence({item,math}:{item:Finding;math:boolean}) {
  const [open,setOpen] = useState(false);
  const movie = !math && item.film && "/films/"+item.film+"/comparison";
  if (!movie && !(item.proof && item.eligible)) return item.walkthrough
    ? <a className={s.jump} href={item.path+"#walkthrough"}>View walkthrough</a>
    : null;
  const Icon = open ? X : movie ? Play : Calculator;
  return <>
    <button className={s.play} type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
      <Icon aria-hidden="true" size={16}/>
      {open ? (movie ? "Close video" : "Close calculation") : movie ? "Watch the comparison" : "Run the calculation"}
    </button>
    {open && <div className={s.preview}>
    {movie ? <figure data-wide={item.aspect==="1280 / 720"}>
      <video style={{aspectRatio:item.aspect}} controls autoPlay muted playsInline preload="metadata" poster={movie+".jpg"} src={movie+".mp4"} aria-label={item.title}>
        <track kind="captions" src={movie+".vtt"} srcLang="en" label="English"/>
      </video>
      <figcaption>{item.caption}</figcaption>
    </figure> : item.proof && <Calculation item={item} proof={item.proof}/>}
    <a href={item.path+(movie ? "#film" : item.target)}>{movie ? "Open the video and full finding" : "Full evidence"}</a>
    </div>}
  </>;
}

function Calculation({item,proof}:{item:Finding;proof:NonNullable<Finding["proof"]>}) {
  useEffect(()=>{count("start"); count("finish");},[]);
  return <>
    <p>{item.location}</p>
    <p>{item.assumption}</p>
    <Replay proof={proof} defaultOpen/>
  </>;
}
