"use client";
import {useState} from "react";
import {RotateCcw} from "lucide-react";
import {Stage, type Act} from "../../vendor/stageshow/stage";
import {worksheet} from "@/lib/domain/worksheet";
import type {Proof} from "@/lib/proof";
import type {Comparison} from "@/lib/domain/finding-visual";
import type {traceScene} from "@/lib/domain/trace-scene";
import s from "./FindingStage.module.css";

type Beat = {step:number};
const initial = {step:0};
const poster = {step:3};
const cursor = {at:"reported",ripple:true};
const compact = {below:550,width:340,height:348};

async function show(a:Act<Beat>) {
  await a.wait(950);
  await a.move("reported");
  await a.click();
  await a.set({step:1});
  await a.wait(1550);
  await a.move("inputs");
  await a.click();
  await a.set({step:2});
  await a.wait(2150);
  await a.move("formula");
  await a.click();
  await a.set({step:3});
  await a.wait(3200);
}

export function FindingStage({id,proof,assumption}:{id:string;proof:Proof;assumption:string}) {
  const [take,replay] = useState(0);
  const sheet = worksheet(id,proof);
  if (!sheet) return null;
  const {printed,computed,formula} = sheet;
  return <figure id="walkthrough" className={s.show} aria-label="Calculation walkthrough">
    <div aria-hidden="true">
      <Stage width={680} height={246} compact={compact} key={take} initial={initial} poster={poster} script={show} cursor={cursor} play="once" greys="cool" fidelity="realistic">
        {({step},_,layout)=><div className={s.sheet} data-step={step} data-size={layout}>
          <div className={s.source}>
            <strong>{sheet.title}</strong>
            <div className={s.cells} data-target="inputs">
              {sheet.rows.map(row=><div key={row.label}><span>{row.label}</span><b>{row.text}</b></div>)}
            </div>
            <div className={s.formula} data-target="formula"><i>ƒx</i>{formula}</div>
          </div>
          <div className={s.output}>
            <div data-target="reported"><span>Originally reported</span><strong>{printed}</strong> {sheet.unit}</div>
            <div className={s.answer}><span>{sheet.comparison}</span><strong data-length={computed.length>10 ? "long" : computed.length>7 ? "medium" : "short"}>{computed}</strong> {sheet.unit}</div>
          </div>
        </div>}
      </Stage>
    </div>
    <figcaption>
      <span className={s.transcript}>{sheet.title}. Originally reported {printed} {sheet.unit}. {sheet.rows.map(row=>row.label+" "+row.text).join(", ")}. {formula}. {sheet.comparison} {computed} {sheet.unit}. </span>
      {assumption}
      <button type="button" onClick={()=>replay(t=>t+1)}><RotateCcw size={14} aria-hidden="true"/>Replay calculation</button>
    </figcaption>
  </figure>;
}

const smallPair = {below:550,width:340,height:300};

async function compare(a:Act<Beat>) {
  await a.wait(750);
  await a.set({step:1});
  await a.wait(2400);
  await a.set({step:2});
  await a.wait(2600);
  await a.set({step:3});
  await a.wait(3600);
}

export function ComparisonStage({pair}:{pair:Comparison}) {
  const [take,replay] = useState(0);
  return <figure id="walkthrough" className={s.show} aria-label="Evidence comparison">
    <div aria-hidden="true">
      <Stage width={680} height={180} compact={smallPair} key={take} initial={initial} poster={poster} script={compare} play="once" greys="cool" fidelity="realistic">
        {({step},_,layout)=><div className={s.pair} data-step={step} data-size={layout}>
          {([["left",pair.leftLabel,pair.left],["right",pair.rightLabel,pair.right]] as const).map(([side,label,value],i)=>
            <div key={side} data-focus={step===i+1 || step===3}>
              <span>{label}</span>
              <strong data-length={value.length>16 ? "long" : value.length>9 ? "medium" : "short"}>{value}</strong>
            </div>)}
        </div>}
      </Stage>
    </div>
    <figcaption>
      <span className={s.transcript}>{pair.leftLabel} {pair.left}. {pair.rightLabel} {pair.right}. </span>
      {pair.note}
      <button type="button" onClick={()=>replay(t=>t+1)}><RotateCcw size={14} aria-hidden="true"/>Replay comparison</button>
    </figcaption>
  </figure>;
}

const smallTrace = {below:550,width:340,height:236};

export function TraceStage({scene}:{scene:NonNullable<ReturnType<typeof traceScene>>}) {
  const [take,replay] = useState(0);
  const unit = scene.pdf ? "point" : "row";
  return <figure id="walkthrough" className={s.show} aria-label="Trace comparison">
    <div aria-hidden="true">
      <Stage width={680} height={254} compact={smallTrace} key={take} initial={initial} poster={poster} script={compare} play="once" greys="cool" fidelity="realistic">
        {({step},_,layout)=><div className={s.trace} data-step={step} data-size={layout}>
          <div className={s.legend}><span>{scene.label}</span><span>{scene.y}</span></div>
          <svg viewBox="0 0 600 126" preserveAspectRatio="none">
            {[6,44,82,120].map(y=><path key={y} d={"M4 "+y+" H596"} stroke="var(--line)"/>)}
            <polyline points={scene.source} stroke="#2563eb" strokeWidth="3" fill="none"/>
            <polyline points={scene.target} stroke="#d97706" strokeWidth="2" strokeDasharray="5 4" fill="none"/>
          </svg>
          <div className={s.scores}>
            <div>Same {unit}<strong>{scene.same} match</strong></div>
            <div>Shift by one {unit}<strong>{scene.shift} match</strong></div>
          </div>
        </div>}
      </Stage>
    </div>
    <figcaption>
      <span className={s.transcript}>{scene.label} compared with {scene.y}. Same {unit}, {scene.same} match. Shift by one {unit}, {scene.shift} match. </span>
      {scene.pdf ? "The lines show positions in the PDF." : "The lines follow spreadsheet row order."} {Number(scene.limit) ? "Values match within "+scene.limit+"." : "Only exact matches count."} <a href="#replay">Inspect the values</a>
      <button type="button" onClick={()=>replay(t=>t+1)}><RotateCcw size={14} aria-hidden="true"/>Replay comparison</button>
    </figcaption>
  </figure>;
}
