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
test("multi-triplet power sheets scan beyond the first triplet and track clean controls",()=>{
  const rows=[
    ["Clean A",null,null,"Inflated B",null,null,"Inflated C",null,null],
    [
      "Current density (A/cm2)","Voltage (V)","Power density (W/cm2)",
      "Current density (A/cm2)","Voltage (V)","Power density (W/cm2)",
      "Current density (A/cm2)","Voltage (V)","Power density (W/cm2)",
    ],
    ...Array.from({length:12},(_,i)=>{
      const j=(i+1)*0.1;
      const v=0.9-i*0.04;
      const p=j*v;
      return [j,v,p, j,v,p*1.05, j,v,p*1.08];
    }),
  ];
  const rep=scan(rows);
  const joules=rep.findings.filter(x=>x.kind==="joule_violation");
  assert.equal(joules.length,2);
  assert.equal(joules[0].colA,"D");
  assert.match(joules[0].headerA,/Inflated B/);
  assert.equal(joules[1].colA,"G");
  assert.match(joules[1].headerA,/Inflated C/);
  assert.equal(rep.jouleTripletsChecked,3);
  assert.equal(rep.cleanJouleTriplets,1);
  assert.match(rep.notes.join(" "),/1 of 3 power-density sweeps/);
});
test("dense clean polarization logs with near-zero rounding tails do not trigger false positives",()=>{
  const rows=[
    ["Current density (A/cm2)","Voltage (V)","Power density (W/cm2)"],
    ...Array.from({length:200},(_,i)=>{
      const j=(i+1)*0.005;
      const v=0.95-i*0.002;
      const p=i<6?Number((j*v*1.06).toFixed(4)):j*v;
      return [j,v,p];
    }),
  ];
  const rep=scan(rows);
  assert.equal(rep.findings.filter(x=>x.kind==="joule_violation").length,0);
  assert.equal(rep.jouleTripletsChecked,1);
  assert.equal(rep.cleanJouleTriplets,1);
});
test("non-monotonic voltage signals are scanned while uniform triangular potential ramps are skipped",()=>{
  const noisy=Array.from({length:40},(_,i)=>Math.sin(i*0.7)*10+((i*13)%7)*0.4);
  const vRows=[
    ["Time (s)","Device A","Device B","Control C"],
    ["Time (s)","Voltage (mV)","Voltage (mV)","Voltage (mV)"],
    ...noisy.map((v,i)=>[i*5,Number(v.toFixed(5)),Number((v*0.5746).toFixed(5)),Math.cos(i*0.5)*3+((i*5)%11)*0.2]),
  ];
  const vRep=scan(vRows);
  const hit=vRep.findings.find(x=>x.kind==="affine_scaling");
  assert.ok(hit);
  assert.equal(hit.colA,"B");
  assert.equal(hit.colB,"C");
  assert.equal(vRep.cleanSignalPairs,2);
  assert.equal(vRep.signalPairsChecked,3);

  const tri=[...Array.from({length:20},(_,i)=>Number((i*0.05).toFixed(3))),...Array.from({length:20},(_,i)=>Number(((19-i)*0.05).toFixed(3)))];
  const cvRows=[
    ["Run 1 Potential (V)","Run 2 Potential (V)"],
    ...tri.map(v=>[v,v]),
  ];
  assert.equal(scan(cvRows).findings.length,0);
});
test("sparse group headers unlock paired columns and load-sweep P = I^2 R consistency",()=>{
  const rows=[
    [null,"With light",null,"Without light",null],
    ["Load resistance (kΩ)","Current density (μA cm-2)","Power density (μW cm-2)","Current density (μA cm-2)","Power density (μW cm-2)"],
    ...Array.from({length:32},(_,i)=>{
      const r=i*5;
      const i1=17*Math.exp(-i*0.08)+((i*7)%5)*0.03;
      const p1=Math.sin((i+1)*0.11)*0.9+0.2+((i*11)%7)*0.015;
      return [r,Number(i1.toFixed(5)),Number(p1.toFixed(5)),Number((i1*0.7288).toFixed(5)),Number((p1*0.61).toFixed(5))];
    }),
  ];
  const rep=scan(rows);
  assert.ok(rep.findings.some(x=>x.kind==="affine_scaling"&&x.colA==="C"&&x.colB==="E"));
  const law=rep.findings.find(x=>x.kind==="joule_violation");
  assert.ok(law);
  assert.match(law.summary,/P = I²R/);
  assert.match(law.excelFormula,/\^2\)/);
  const okRows=rows.map((row,idx)=>idx<2?row:[row[0],row[1],row[2],row[3],Number((row[2]*0.7288*0.7288).toFixed(5))]);
  assert.equal(scan(okRows).findings.filter(x=>x.kind==="joule_violation").length,0);
});
test("propagated condition headers containing % do not mask measured signal columns",()=>{
  const rows=[
    [null,"water fractions: 95%",null,null,"water fractions: 50%",null],
    ["Wavelength (nm)","0 min","2 min","6 min","0 min","2 min"],
    ...Array.from({length:36},(_,i)=>{
      const base=Math.sin(i*0.35)*5+((i*9)%7)*0.3;
      const ctrl=Math.cos(i*0.4)*4+((i*5)%11)*0.25;
      const ctrl2=Math.sin(i*0.2)*3+((i*3)%13)*0.2;
      return [375+i*5,Number(base.toFixed(4)),Number((base*0.59).toFixed(4)),Number(ctrl.toFixed(4)),Number(ctrl2.toFixed(4)),Number((ctrl2*0.4+ctrl*0.6).toFixed(4))];
    }),
  ];
  const rep=scan(rows);
  const hit=rep.findings.find(x=>x.kind==="affine_scaling");
  assert.ok(hit);
  assert.equal(hit.colA,"B");
  assert.equal(hit.colB,"C");
  assert.match(hit.headerA,/water fractions: 95%/);
  assert.match(hit.headerB,/water fractions: 95%/);
});
test("group labels with single letters do not shadow leaf units and superscript area units match",()=>{
  const rows=[
    ["Clean A",null,null,"Sample J",null,null],
    [
      "Current density (mA/cm²)","Voltage (V)","Power density (mW/cm²)",
      "Current density (mA/cm²)","Voltage (V)","Power density (mW/cm²)",
    ],
    ...Array.from({length:12},(_,i)=>{
      const j=(i+1)*10;
      const v=0.9-i*0.04;
      const p=j*v;
      return [j,v,p, j,v,p*1.06];
    }),
  ];
  const rep=scan(rows);
  const joules=rep.findings.filter(x=>x.kind==="joule_violation");
  assert.equal(joules.length,1);
  assert.equal(joules[0].colA,"D");
  assert.equal(rep.jouleTripletsChecked,2);
  assert.equal(rep.cleanJouleTriplets,1);

  const mismatchedArea=[
    ["Current density (mA/cm²)","Voltage (V)","Power density (mW/m²)"],
    ...Array.from({length:10},(_,i)=>[10*(i+1),0.8,10*(i+1)*0.8*1.1]),
  ];
  assert.equal(scan(mismatchedArea).findings.filter(x=>x.kind==="joule_violation").length,0);
});
test("omega-only resistance header works and multi-resistance sheets do not cross-compare",()=>{
  const rows=[
    [null,"Cond 1",null,"Cond 2",null],
    ["R (kΩ)","Current density (μA cm-2)","Power density (μW cm-2)","Current density (μA cm-2)","Power density (μW cm-2)"],
    ...Array.from({length:20},(_,i)=>{
      const r=(i+1)*5;
      const i1=12*Math.exp(-i*0.05);
      const p1=0.8+i*0.04;
      return [r,Number(i1.toFixed(5)),Number(p1.toFixed(5)),Number((i1*0.7).toFixed(5)),Number((p1*0.65).toFixed(5))];
    }),
  ];
  assert.equal(scan(rows).findings.filter(x=>x.kind==="joule_violation").length,1);

  const separateR=[
    ["R1 (kΩ)","Current density (μA cm-2)","Power density (μW cm-2)","R2 (kΩ)","Current density (μA cm-2)","Power density (μW cm-2)"],
    ...Array.from({length:20},(_,i)=>{
      const r1=(i+1)*5;
      const r2=(i+1)*10;
      const i1=12*Math.exp(-i*0.05);
      const i2=8*Math.exp(-i*0.05);
      return [r1,i1,i1*i1*r1*0.001,r2,i2,i2*i2*r2*0.001];
    }),
  ];
  assert.equal(scan(separateR).findings.filter(x=>x.kind==="joule_violation").length,0);
});
test("two-row potential unit header still skips uniform triangular CV ramps",()=>{
  const tri=[...Array.from({length:20},(_,i)=>Number((i*0.05).toFixed(3))),...Array.from({length:20},(_,i)=>Number(((19-i)*0.05).toFixed(3)))];
  const rows=[
    ["Run 1 Potential","Run 2 Potential"],
    ["V","V"],
    ...tri.map(v=>[v,v]),
  ];
  assert.equal(scan(rows).findings.length,0);
});
