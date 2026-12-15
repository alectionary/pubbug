import assert from "node:assert/strict";
import test from "node:test";
import { require } from "./load-engine.mjs";

const {analyzeSheets,parseDelimited} = require("../src/lib/forensics/spreadsheet.ts");
const scan = rows => analyzeSheets([{name:"Example",rows}],"example.csv");
const signal = Array.from({length:32},(_,i) => i*7%31);

test("offsets retain magnitude, residuals and actual row coordinates",()=>{
  const report=scan([["First","Second"],...signal.map((v,i)=>[v,v+100000+(i===5?0.00001:0)])]);
  const f=report.findings[0];
  assert.ok(f.maxResidual>0);
  assert.match(f.summary,/100000/);
  assert.doesNotMatch(f.draft,/ equals /);
  assert.ok(f.excelFormula.includes(String(f.intercept)));
  assert.equal(parseDelimited("A,B\n\n1,2")[0].rows[2][1],2);
});
test("gaps do not generate a claim that the full Excel range agrees",()=>{
  const report=scan([["First","Second"],...signal.map((v,i)=>[v,i===8?null:v])]);
  assert.equal(report.findings.length,0);
  assert.match(report.notes.join(" "),/gap/i);
});
test("incomplete coverage cannot produce an unqualified clean result",()=>{
  assert.throws(()=>parseDelimited("1,2\n".repeat(50001)),/50,000/);
  assert.throws(()=>parseDelimited('A,B\n"one\ntwo",2'),/quoted/i);
  assert.throws(()=>scan([Array(201).fill(1)]),/200/);
  const report=scan([Array.from({length:12},(_,i)=>'Group '+i),...signal.map(v=>Array(12).fill(v))]);
  assert.match(report.notes.join(" "),/60 of 66/);
});
test("power comparisons use the same units in the formula and result",()=>{
  for (const [j,v,p,scale] of [["A","V","mW",1000],["mA","V","W",0.001],["mA","mV","mW",0.001]]) {
    const rows=[["Current density ("+j+" cm-2)","Voltage ("+v+")","Power density ("+p+" cm-2)"],[0,0,0],...Array.from({length:10},(_,i)=>[i+1,20-i,(i+1)*(20-i)*scale*1.05])];
    const f=scan(rows).findings.find(x=>x.kind==="joule_violation");
    assert.equal(f.startRow,3);
    assert.ok(f.excelFormula.includes("*"+scale));
    assert.ok(Math.abs(f.maxResidual-0.05)<1e-10);
    for(const row of rows.slice(2))row[2]=row[0]*row[1]*scale;
    assert.equal(scan(rows).findings.length,0);
  }
});
