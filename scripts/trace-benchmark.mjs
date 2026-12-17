import { require } from "./load-engine.mjs";
import { createHash } from "node:crypto";
const { STATIC_CASES }=require("../src/lib/ledger.ts");
const { traceFor }=require("../src/lib/trace-index.ts");
const { analyzeSheets }=require("../src/lib/forensics/spreadsheet.ts");
const { compareRows }=require("../src/lib/traces.ts");
const results=[];
for(const c of STATIC_CASES){
  const trace=traceFor(c);
  if(!trace) continue;
  const partition=parseInt(createHash("sha256").update(c.doi.toLowerCase()).digest("hex")[0],16)<4?"reserve":"development";
  for(const pair of trace.pairs){
    const checks=[0,1].map(shift=>{
      const rows=compareRows(trace,pair,shift);
      const grid=[["Signal A","Signal B"],...rows.map(row=>[Number(row.source),Number(row.raw)])];
      const {findings}=analyzeSheets([{name:"Measurement",rows:grid}],"blind.csv");
      return {withinTolerance:rows.filter(r=>r.matches).length,total:rows.length,full:findings.filter(f=>f.n===rows.length && f.startRow===2 && (f.startRowB??2)===2).map(f=>f.kind),partial:findings.filter(f=>f.n!==rows.length || f.startRow!==2 || (f.startRowB??2)!==2).map(f=>({kind:f.kind,length:f.n,offset:(f.startRowB??f.startRow)-f.startRow}))};
    });
    results.push({caseId:c.caseId,revision:trace.revision,sha256:trace.sha256,pair,partition,aligned:checks[0],shifted:checks[1]});
  }
}
if(!results.length) throw new Error("No benchmark pairs");
const counts=Object.fromEntries(["aligned","shifted"].map(key=>[key,{full:results.filter(r=>r[key].full.length).length,partialOnly:results.filter(r=>!r[key].full.length && r[key].partial.length).length,unflagged:results.filter(r=>!r[key].full.length && !r[key].partial.length).length}]));
console.log(JSON.stringify({counts,scope:"Selected published relationships. The scanner receives only paired values. Shifted controls retain shared segments and are not confirmed negatives. The DOI split is for regression tracking, not external validation.",results}));
