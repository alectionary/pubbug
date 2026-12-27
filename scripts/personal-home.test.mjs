import test from "node:test";
import assert from "node:assert/strict";
import { require } from "./load-engine.mjs";

const { rankHome } = require("@/lib/domain/home-ranking");
const { getHomeRows, getHomeSnapshotBundle } = require("@/lib/home-data");
const { observedPapers } = require("@/lib/paper-observations");
const { instantSearch, prepareSearch, findingRows } = require("@/lib/domain/instant-search");
const { findings } = getHomeSnapshotBundle(null);
const now = Date.parse("2026-12-27T13:00Z");
const reader = {opened:new Set(),seen:{},follows:{}};
const top = (profile,time=now)=>rankHome(findings,time,profile).slice(0,6).map(entry=>entry.item);

test("new readers see recent consequential findings from different papers and areas",()=>{
  const batch=top(reader);
  console.log("New reader",batch.map(item=>[item.caseId,item.group,item.feed.tier,new Date(item.feed.dated).toISOString().slice(0,10)]));
  assert.equal(new Set(batch.map(item=>item.doi)).size,6);
  assert.ok(new Set(batch.map(item=>item.group)).size>=3);
  assert.ok(batch.some(item=>item.feed.tier==="high"));
  assert.ok(batch.some(item=>item.feed.dated>now-3*86400000));
  assert.ok(batch.every(item=>!item.feed.inactive));
  assert.deepEqual(top(reader),batch);
  const seen=Object.fromEntries(batch.map(item=>[item.version,now]));
  const next=top({...reader,seen});
  assert.equal(next.filter(item=>batch.includes(item)).length,0);
  assert.ok(top({...reader,opened:new Set(batch.map(item=>item.path))}).every(item=>!batch.includes(item)));
  const latest=rankHome(findings,now,{...reader,seen},"Latest");
  assert.equal(latest[0].item.feed.dated,Math.max(...findings.map(item=>item.feed.dated)));
  assert.equal(rankHome(findings,now,reader,"Impact")[0].item.feed.tier,"high");
});

test("following, reading interests and changed versions affect recommendations without hiding findings",()=>{
  const batch=top(reader);
  const other=top({...reader,seen:Object.fromEntries(batch.map(item=>[item.version,now]))})[0];
  const follows={[other.path]:[other.version+"-old"]};
  const followed=top({...reader,follows});
  assert.ok(followed.includes(other));
  const seen={[batch[0].version]:now};
  assert.ok(!top({...reader,seen}).includes(batch[0]));
  const revised={...batch[0],version:batch[0].version+"-new"};
  const items=findings.map(item=>item===batch[0]?revised:item);
  assert.equal(rankHome(items,now,{...reader,seen})[0].item,revised);
  const sample=Array.from({length:12},(_,i)=>({...other,doi:"paper-"+i,path:"case-"+i,
    feed:{...other.feed,topics:i<2 ? ["Stroke"] : []}}));
  const opened=new Set([sample[0].path]);
  const ranked=rankHome(sample,now,{...reader,opened});
  assert.equal(ranked[0].item,sample[1]);
  assert.equal(ranked.length,sample.length);
});

test("local results work before the directory arrives and during a slow discovery request",async()=>{
  const byId=new Map(findings.map(item=>[item.caseId,item]));
  const match=row=>row.caseIds.map(key=>byId.get(key)).filter(Boolean);
  const initial=instantSearch(findingRows(findings),match);
  const rows=getHomeRows(null,observedPapers);
  const warm=await prepareSearch(rows,match);
  const black="10.1016/j.chemosphere.2024.143319";
  for (const index of [initial,warm]) {
    assert.equal(index.search("PB-001").rows[0].id,black);
    assert.equal(index.preview("corrections plastic",true)?.evidence[0]?.id,black);
    assert.equal(index.preview("that study about black plastic kitchen utensils",true)?.related[0]?.id,black);
    assert.equal(index.preview(black+"9",true),undefined);
    assert.equal(index.preview("replications signing",true),undefined);
  }
  assert.equal(warm.search("Fabian Theis scanpy").rows[0].id,"10.1186/s13059-017-1382-0");
  assert.match(warm.preview("table handwashing",true).evidence[0].href,/#observation-\d+$/);
  assert.equal(warm.preview("figure duplication",true)?.evidence[0]?.kind,"Figures");
  for (const [phrase,doi] of [
    ["can an upfront signature make people tell the truth","10.1073/pnas.1209746109"],
    ["blood sugar personalized meals","10.1186/s12916-022-02254-y"],
    ["RNA sequencing dispersion estimates","10.1186/s13059-014-0550-8"],
  ]) {
    assert.equal(warm.preview(phrase,true)?.related[0]?.id,doi,phrase);
  }
});
