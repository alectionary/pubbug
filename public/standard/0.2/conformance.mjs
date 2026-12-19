import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { replay, inspect } from "./check.mjs"
import { check, fingerprint } from "../0.1/check.mjs"
import { measure, serialize } from "./trial.mjs"

const rows=JSON.parse(readFileSync(new URL("./trial.json",import.meta.url),"utf8"))
const copy=id=>structuredClone(rows.find(row=>row.id===id).test)

test("The frozen trial keeps 42 distinct cases and three separate checks on rounding", async () => {
  assert.equal(new Set(rows.map(r=>r.doi.toLowerCase())).size,45)
  for(const [cohort,n,oldCount,newCount] of [["development",31,2,31],["reserve",11,0,11],["control",3,0,3]]) {
    const group=rows.filter(r=>r.cohort===cohort)
    assert.equal(group.length,n)
    assert.equal(group.filter(r=>r.result.before!=="manual").length,oldCount)
    assert.equal(group.filter(r=>r.result.after.status!=="manual").length,newCount)
  }
  for(const row of rows) {
    const {after}=row.result
    assert.equal(after.sha256,await fingerprint(Buffer.from(serialize(row.test))))
    if(!["xlsx","pdf"].includes(row.kind)) assert.deepEqual(await measure(row.test),row.result)
    if(row.kind==="control") assert.equal(after.status,"compatible")
  }
})

test("The workbook receipts separate exact agreement from the declared limit", () => {
  const sheets=rows.filter(row=>row.kind==="xlsx")
  assert.equal(sheets.length,21)
  assert.equal(sheets.reduce((n,r)=>n+r.result.after.total,0),19639)
  assert.equal(sheets.reduce((n,r)=>n+r.result.after.exact,0),10468)
  assert.equal(sheets.reduce((n,r)=>n+r.test.recipe.pairs.length,0),30)
  for(const {test,result} of sheets) {
    assert.equal(result.after.sourceSha256,test.record.sources[0].sha256)
    assert.equal(result.after.matched,result.after.total)
    assert.equal(result.after.total,(test.recipe.end-test.recipe.start+1)*test.recipe.pairs.length)
    assert.deepEqual(result.controls,{altered:"blocked",missing:"blocked",shiftedMatches:0,detectedChanges:test.recipe.pairs.length})
  }
})

test("Equal totals can conceal a changed pair count", () => {
  const t=copy("BSN-P-36F657D3")
  const record=structuredClone(t.record)
  const entries=t.recipe.pairs.map(label=>({label,value:20}))
  record.sources[0].series={unit:"matches",entries}
  record.claims[0].replay={source:"evidence",operation:"sum",unit:"matches",expected:140,tolerance:0}
  assert.equal(check(record)[0].status,"match")
  entries[0].value=19
  entries[1].value=21
  assert.equal(check(record)[0].status,"match")
  const cells={}
  for(const pair of t.recipe.pairs) for(const col of pair.split("/")) {
    for(let i=3;i<=22;i++) cells[col+i]="1"
  }
  assert.equal(inspect(t)(cells).matched,140)
  cells.R3="2"
  const result=inspect(t)(cells)
  assert.equal(result.matched,139)
  assert.deepEqual(result.firstDifference,{pair:"I/R",row:3,left:"1",right:"2"})
  assert.equal(result.counts[0].count,19)
  assert.equal(result.counts[1].count,20)
})

test("Workbook identity comes before extraction and missing values block the result", async () => {
  const t=copy("BSN-P-36F657D3")
  const source=Buffer.from("synthetic")
  t.record.sources[0].sha256=await fingerprint(source)
  t.recipe={...t.recipe,pairs:["I/R"],start:3,end:3,limit:"1e-19",scale:"0.1",offset:"0.2"}
  const bytes=Buffer.from(serialize(t))
  let calls=0
  const extract=()=>{calls++;return {I3:"1",R3:"0.3000000000000000001"}}
  assert.equal((await replay(bytes)).status,"blocked")
  assert.equal((await replay(bytes,Buffer.from("stale"),extract)).status,"blocked")
  assert.equal(calls,0)
  assert.equal((await replay(bytes,source,()=>({I3:"1"}))).status,"blocked")
  const matched=await replay(bytes,source,extract)
  assert.equal(matched.status,"match")
  assert.equal(matched.exact,0)
  t.recipe.limit="0"
  const changed=await replay(Buffer.from(serialize(t)),source,extract)
  assert.equal(changed.status,"mismatch")
  assert.notEqual(changed.sha256,matched.sha256)
})

test("Printed precision, denominator and the chosen scale constrain the comparison", () => {
  const t=copy("SOCIAL")
  assert.equal(inspect(t).status,"compatible")
  t.recipe.reported="62.0"
  assert.equal(inspect(t).status,"outside")
  t.recipe.reported="61"
  assert.equal(inspect(t).status,"outside")
  t.record.sources[0].series.entries[1].value=0
  assert.throws(()=>inspect(t))
  const a=copy("PB-011")
  a.recipe.reported="0.80"
  assert.equal(inspect(a).status,"compatible")
  a.recipe.reported="0.81"
  assert.equal(inspect(a).status,"outside")
  assert.equal(inspect(copy("PB-001")).low,420000)
  assert.equal(inspect(copy("PB-006")).low,5.276)
  assert.equal(inspect(copy("PB-008")).high<0.563,true)
  assert.equal(inspect(copy("PB-012")).status,"outside")
  assert.equal(inspect(copy("PB-014")).low,2444*1971/(1127*4946))
})

test("Unrelated sources, unknown fields, wrong recipes and invalid ranges fail closed", () => {
  const t=copy("BSN-P-36F657D3")
  for(const change of [{start:0},{pairs:["I/I"]},{limit:"-1"},{scale:"1e9999"},{extra:"x"},{operation:"code"}]){
    assert.throws(()=>inspect({...t,recipe:{...t.recipe,...change}}))
  }
  assert.throws(()=>inspect({...t,source:"other"}))
  assert.throws(()=>inspect({...t,claim:"other"}))
  assert.throws(()=>inspect({...t,format:"open-result-test/0.1"}))
})

test("The second pass checks the drawing separately from the original observations",async () => {
  const row=rows.find(r=>r.kind==="pdf")
  assert.equal(row.result.after.evidence,"drawing")
  assert.equal(row.result.after.matched,1590)
  assert.equal((await replay(Buffer.from(serialize(row.test)))).status,"blocked")
  assert.deepEqual(row.result.controls,{altered:"blocked",missing:"blocked"})
})

test("Rounded inputs, strict thresholds and distinct study designs matter", () => {
  const t=copy("PB-002")
  assert.equal(inspect(t).status,"outside")
  t.recipe.reported="0.00134"
  assert.equal(inspect(t).status,"uncertain")
  t.recipe.reported="0.05"
  assert.equal(inspect(t).status,"compatible")
  assert.equal(inspect(copy("PB-003")).low,100)
  assert.ok(Math.abs(inspect(copy("PB-016")).low-0.17677262260359253)<1e-14)
  const fisher=copy("PB-015")
  fisher.record.sources[0].series.entries[0].value=129
  assert.throws(()=>inspect(fisher))
  for (const id of ["PB-017","PB-018","PB-019"]) {
    const t=copy(id)
    assert.equal(inspect(t).status,"outside")
    const {low,high}=inspect(t)
    t.recipe.reported=((low+high)/2).toFixed(4)
    assert.equal(inspect(t).status,"compatible")
  }
})

test("Pasted numbers preserve denominators and displayed precision", async () => {
  const {counts}=await import("./counts.mjs")
  const rows=counts("13 of 21 (62%), 13/21 (62.0%) and 1,200 out of 2,400 (50%).")
  assert.deepEqual(rows.map(r=>r.status),["compatible","outside","compatible"])
  assert.equal(rows[2].total,2400)
  assert.deepEqual(counts("13/0 (0%), 15/10 (150%), 3.5/14 (38%), p < 0.05"),[])
})

test("A quoted bound or approximation cannot become an exact count", async () => {
  const {counts}=await import("./counts.mjs")
  for(const text of ["more than 9 out of 10 (94%)","fewer than 3 of 10 (25%)","approximately 2/5 (41%)","at least 1 of 5 (25%)","≥2/5 (42%)","Less THAN 3/7 (29%)"]) {
    const [row]=counts(text)
    assert.equal(row.status,"context",text)
    assert.equal(row.excerpt,text)
    assert.equal(row.calculated,null)
  }
  for(const text of ["38 out of 53 (71.6%)","33 out of 446 (7.39%)"]) assert.equal(counts(text)[0].truncated,true)
  assert.equal(counts("5/14 (38%)")[0].truncated,false)
})

test("The separate abstract sample replays every original and artificial input", async () => {
  const {counts}=await import("./counts.mjs")
  const {printed}=await import("./check.mjs")
  const sample=JSON.parse(readFileSync(new URL("./abstracts.json",import.meta.url),"utf8"))
  assert.equal(new Set([...rows,...sample.records].map(r=>r.doi.toLowerCase())).size,145)
  const totals={rounds:0,truncation:0,context:0,review:0}
  for (const row of sample.records) {
    const [result]=counts(row.phrase)
    const source={series:{entries:[{value:row.count},{value:row.total}]}}
    const run=reported=>printed({operation:"percent",unit:"%",reported},source).status
    assert.equal(result.count,row.count)
    assert.equal(result.total,row.total)
    assert.equal(result.reported,row.reported)
    assert.equal(run(row.reported),row.reference)
    assert.equal(run(row.changed),"outside")
    const reading=result.status==="context"?"context":result.truncated?"truncation":result.status==="compatible"?"rounds":"review"
    assert.equal(reading,row.reading)
    totals[reading]++
  }
  assert.deepEqual(totals,{rounds:91,truncation:5,context:1,review:3})
})
