import type { Finding } from "@/components/Findings";

const day = 86400000;
export type FeedOrder = "For you" | "Latest" | "Impact";
export type Impressions = Record<string,number>;
export type Reader = {
  opened: Set<string>;
  seen: Impressions;
  skipped?: Set<string>;
  follows: Record<string,string[]>;
};

export function subjects(item: Pick<Finding,"path"|"journal"|"group"|"doi">) {
  return [item.path, "Topic · " + item.group, item.journal && "Journal · " + item.journal, "Paper · " + item.doi].filter(Boolean);
}

function rotation(key:string, now:number) {
  let n = 0;
  for (const char of key + "/" + Math.floor(now/day)) n = Math.imul(n ^ char.charCodeAt(0),16777619);
  n = Math.imul(n ^ (n >>> 16),0x45d9f3b);
  return (n >>> 0) / 4294967296;
}

function interests(item:Finding) {
  return [item.group,...item.findingTypes,item.journal].filter(Boolean);
}

export function rankHome(items:Finding[], now:number, reader?:Reader, order:FeedOrder="For you") {
  const interest = new Map<string,number>();
  if (reader) for (const item of items) {
    const recentRead = reader.seen["read:"+item.path];
    const strength = reader.follows[item.path] ? 3 : reader.opened.has(item.path) ? (recentRead ? 2 : 1) : 0;
    if (strength) for (const key of [...interests(item),...item.feed.topics]) interest.set(key,(interest.get(key) ?? 0)+strength);
  }
  const scores = items.map(item=>{
    const {tier,citations,core,dated,inactive} = item.feed;
    const age = dated && dated <= now ? (now-dated)/day : Infinity;
    const fresh = 44 * Math.pow(0.5,age/5);
    const impact = (tier==="high" ? 30 : tier==="major" ? 18 : 0) +
      (core ? 8 : 0) + Math.min(12,Math.log2(1+citations));
    const quality = (item.film ? 14 : item.walkthrough ? 9 : item.proof ? 6 : 0) +
      (item.lead ? 5 : 0) + (item.standing?.independent ? 6 : 0) +
      (item.change || item.authorReply || item.response ? 6 : 0);
    const seen = reader?.seen[item.version];
    const fatigue = seen ? 90 * Math.pow(0.5,Math.max(0,now-seen)/(2*day)) : 0;
    const opened = reader?.opened.has(item.path);
    const follows = subjects(item).flatMap(key=>reader?.follows[key] ? [reader.follows[key]] : []);
    const update = follows.some(versions=>!versions.includes(item.version));
    const affinity = interests(item).reduce((sum,key)=>sum+Math.min(3,interest.get(key) ?? 0),0);
    const topic = item.feed.topics.filter(key=>interest.has(key))
      .toSorted((a,b)=>(interest.get(b) ?? 0)-(interest.get(a) ?? 0))[0];
    const personal = (update ? 65 : follows.length ? 28 : 0) + Math.min(14,affinity*4) + (topic ? 14 + Math.min(3,interest.get(topic) ?? 0)*5 : 0);
    const reason = update ? "New in Following" : follows.length ? "Following" :
      topic ? "More on " + topic : affinity > 1 ? "Based on your reading" : age < 3 ? "New on PubBug" :
      !inactive && citations>=1000 ? "Widely cited paper" : "";
    const score = impact + fresh + quality + personal + 14 * rotation(item.path,now)
      - (reader?.skipped?.has(item.version) ? 500 : 0) - fatigue - (opened && !update ? 150 : 0) - (inactive ? 300 : 0);
    return {item,score,reason,impact,recent:age<3 && !inactive && !item.community};
  });
  const sorted = scores.toSorted((a,b)=> {
    if (order==="Latest") return b.item.feed.dated-a.item.feed.dated || b.impact-a.impact;
    if (order==="Impact") return Number(a.item.feed.inactive)-Number(b.item.feed.inactive) ||
      ["high","major","bounded"].indexOf(a.item.feed.tier)-["high","major","bounded"].indexOf(b.item.feed.tier) ||
      b.impact-a.impact || b.item.feed.dated-a.item.feed.dated;
    return b.score-a.score || a.item.path.localeCompare(b.item.path);
  });
  const selected:typeof scores = [];
  if (order==="For you") {
    const used = new Map<string,number>();
    const count = (key:string)=>used.get(key) ?? 0;
    while (sorted.length && selected.length<12) {
      let best = -Infinity;
      let index = 0;
      const recentCount = selected.filter(entry=>entry.recent).length;
      const freshnessBoost = recentCount===0 ? 40 : recentCount===1 && selected.length>=4 ? 25 : 0;
      for (const [i,{item,score,recent}] of sorted.entries()) {
        const adjusted = score + (recent ? freshnessBoost : 0) - (item.doi ? 400*count(item.doi.toLowerCase()) : 0) -
          15*count(item.group) - 16*count(item.journal) - 9*count(item.findingTypes[0] ?? "");
        if (adjusted>best) { best=adjusted; index=i; }
      }
      const pick = sorted.splice(index,1)[0];
      if (!pick) break;
      selected.push(pick);
      for (const key of [pick.item.doi.toLowerCase(),pick.item.group,pick.item.journal,pick.item.findingTypes[0]]) {
        if (key) used.set(key,count(key)+1);
      }
    }
  }
  return [...selected,...sorted];
}
