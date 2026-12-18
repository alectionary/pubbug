"use client";
import {useState} from "react";
import {RotateCcw} from "lucide-react";
import {Stage, type Act} from "../../vendor/stageshow/stage";
import {calculate,type Proof} from "@/lib/proof";
import s from "./FindingStage.module.css";

const format = (n:number)=>n.toLocaleString("en-US",{maximumFractionDigits:4});

const sheets:Record<string,{title:string;labels:string[];unit:string;method:string}> = {
  "PB-001":{title:"Daily reference dose",labels:["ng per kg per day","Body weight in kg"],unit:"ng/day",method:"product"},
  "PB-004":{title:"Part-time workers",labels:["Likely","Unlikely"],unit:"workers",method:"sum"},
  "PB-005":{title:"Chronic kidney disease",labels:["With the condition","Total patients"],unit:"%",method:"percent"},
  "PB-006":{title:"Mean square",labels:["Sum of squares","Degrees of freedom"],unit:"",method:"ratio"},
  "PB-007":{title:"Placebo group",labels:["Schedule 1","Schedule 2","Schedule 3","Schedule 4"],unit:"cases",method:"sum4"},
};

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
  const sheet = sheets[id];
  if (!sheet || sheet.method!==proof.method || sheet.labels.length!==proof.inputs.length) return null;
  const result = calculate(proof);

  const printed = format(Number(proof.reported));
  const computed = format(Number(result.result));
  const formula = proof.inputs.map(format).join(({product:" × ",ratio:" ÷ ",percent:" ÷ "} as Record<string,string>)[proof.method] || " + ") + (proof.method==="percent" ? " × 100" : "");
  return <figure className={s.show} aria-label="Calculation walkthrough">
    <div aria-hidden="true">
      <Stage width={680} height={246} compact={compact} key={take} initial={initial} poster={poster} script={show} cursor={cursor} play="once" greys="cool" fidelity="realistic">
        {({step},_,layout)=><div className={s.sheet} data-step={step} data-size={layout}>
          <div className={s.source}>
            <strong>{sheet.title}</strong>
            <div className={s.cells} data-target="inputs">
              {proof.inputs.map((value,i)=><div key={sheet.labels[i]}><span>{sheet.labels[i]}</span><b>{format(value)}</b></div>)}
            </div>
            <div className={s.formula} data-target="formula"><i>ƒx</i>{formula}</div>
          </div>
          <div className={s.output}>
            <div data-target="reported"><span>Originally reported</span><strong>{printed}</strong> {sheet.unit}</div>
            <div className={s.answer}><span>Recalculated</span><strong>{computed}</strong> {sheet.unit}</div>
          </div>
        </div>}
      </Stage>
    </div>
    <figcaption>
      <span className={s.transcript}>{sheet.title}. Originally reported {printed} {sheet.unit}. {formula} = {computed} {sheet.unit}. </span>
      {assumption}
      <button type="button" onClick={()=>replay(t=>t+1)}><RotateCcw size={14} aria-hidden="true"/>Replay calculation</button>
    </figcaption>
  </figure>;
}
