"use client";
import { useEffect, useMemo, useState } from "react";
import { rankHome, type FeedOrder, type Impressions, type Reader } from "@/lib/domain/home-ranking";
import type { Finding } from "./Findings";
import { readFollows } from "./Following";

const impressionKey = "pubbug:feed:seen";
const openedKey = "pubbug:opened:";
export const openedEvent = "pubbug:opened:changed";

export function readOpened(items: Array<{ path: string; hash?: string | null | undefined; title: string }>) {
  const seen = new Set<string>();
  try {
    for (const item of items) {
      if (localStorage.getItem(openedKey + item.path) === (item.hash || item.title)) seen.add(item.path);
    }
  } catch { return seen; }
  return seen;
}

export function markOpened(path:string,hash:string) {
  try {
    localStorage.setItem(openedKey + path, hash);
    window.dispatchEvent(new Event(openedEvent));
  } catch { return; }
}

function impressions():Impressions {
  try {
    if (navigator.doNotTrack==="1") return {};
    const entries = Object.entries(JSON.parse(localStorage.getItem(impressionKey) || "{}") as Impressions);
    const now = Date.now();
    return Object.fromEntries(entries.filter(([,t])=>Number.isFinite(t) && t<=now && now-t<14*86400000));
  } catch { return {}; }
}

function remember(versions:string[]) {
  try {
    if (navigator.doNotTrack==="1") return;
    const seen = impressions();
    for (const version of versions) seen[version]=Date.now();
    const recent = Object.entries(seen).toSorted((a,b)=>b[1]-a[1]).slice(0,200);
    localStorage.setItem(impressionKey,JSON.stringify(Object.fromEntries(recent)));
  } catch { return; }
}

export function rememberReading(path:string) {
  if (path.startsWith("/cases/")) remember(["read:"+path]);
}

export function useImpressions(versions:string) {
  useEffect(()=>{
    if (!versions || !window.IntersectionObserver || navigator.doNotTrack==="1") return;
    const active = new Map<Element,number>();
    function cancel(el:Element) {
      window.clearTimeout(active.get(el));
      active.delete(el);
    }
    const observer = new IntersectionObserver(entries=>{
      for (const entry of entries) {
        const el = entry.target;
        cancel(el);
        const version = el.getAttribute("data-finding-version");
        if (!version || entry.intersectionRatio<0.25 || document.hidden) continue;
        active.set(el,window.setTimeout(()=>{
          if (!document.hidden) remember([version]);
          observer.unobserve(el);
          active.delete(el);
        },650));
      }
    },{threshold:0.25});
    const sync = ()=>{
      observer.disconnect();
      for (const el of active.keys()) cancel(el);
      if (!document.hidden) for (const el of document.querySelectorAll("[data-finding-version]")) observer.observe(el);
    };
    sync();
    document.addEventListener("visibilitychange",sync);
    return ()=>{
      document.removeEventListener("visibilitychange",sync);
      observer.disconnect();
      for (const el of active.keys()) cancel(el);
    };
  },[versions]);
}

export function useHomeFeed(items:Finding[]) {
  const [reader,setReader] = useState<(Reader & {now:number})>();
  const [order,setOrder] = useState<FeedOrder>("For you");
  useEffect(()=>{
    const load = ()=>setReader({now:Date.now(),opened:readOpened(items),seen:impressions(),follows:readFollows()});
    load();
  },[items]);
  const ranked = useMemo(()=>reader ? rankHome(items,reader.now,reader,order) :
    items.map(item=>({item,reason:""})),[items,reader,order]);
  function refresh(batch:Finding[]) {
    const versions = batch.map(item=>item.version);
    remember(versions);
    const now = Date.now();
    const seen = {...reader?.seen,...impressions()};
    for (const version of versions) seen[version]=now;
    setReader({now,seen,opened:readOpened(items),follows:readFollows(),skipped:new Set(versions)});
  }
  function clear() {
    try {
      localStorage.removeItem(impressionKey);
      for (let i=localStorage.length-1;i>=0;i--) {
        const key = localStorage.key(i);
        if (key?.startsWith(openedKey)) localStorage.removeItem(key);
      }
      window.dispatchEvent(new Event(openedEvent));
    } catch {}
    setReader({now:Date.now(),opened:new Set(),seen:{},follows:readFollows()});
  }
  return {ranked,order,setOrder,refresh,clear};
}
export type HomeFeed = ReturnType<typeof useHomeFeed>;
