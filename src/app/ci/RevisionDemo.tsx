"use client";
import { CircleCheck, CircleAlert, GitBranch, GitCommitHorizontal, LoaderCircle } from "lucide-react";
import { Stage, type Act } from "../../../vendor/stageshow/stage";
import { Window } from "../../../vendor/stageshow/window";

import "./table.css";

const outcomes = [
  ["first", CircleCheck, "1 calculation matched", "PubBug · No flags"],
  ["running", LoaderCircle, "Checking calculations…", "PubBug · Push received"],
  ["flag", CircleAlert, "Review the percentage", "PubBug · 1 new flag near line 12"],
  ["editing", GitCommitHorizontal, "Editing manuscript", "Changes in progress"],
  ["match", CircleCheck, "1 calculation matched", "PubBug · 1 flag no longer detected"],
] as const;

const initial = { count:"6", rate:"75.0", run:1, phase:"first", selected:false };
const poster = { ...initial, count:"3", run:2, phase:"flag" };
const compact = { below:500, width:358, height:280 };
const cursor = { at:"margin", ripple:true };

async function script(a:Act<typeof initial>) {
  await a.wait(1200);
  await a.set({count:"3", phase:"running", run:2});
  await a.wait(1500);
  await a.set({phase:"flag"});
  await a.wait(1900);
  await a.move("rate");
  await a.click("rate", {double:true});
  await a.set({selected:true});
  await a.move("margin");
  await a.wait(400);
  await a.set({selected:false, phase:"editing"});
  await a.type("rate", "37.5", {interval:130});
  await a.wait(600);
  await a.set({phase:"running", run:3});
  await a.wait(1400);
  await a.set({phase:"match"});
  await a.wait(2400);
}

export default function RevisionDemo() {
  return <Stage width={548} height={312} compact={compact} initial={initial} poster={poster} script={script} play="once" cursor={cursor} greys="cool" fidelity="realistic">
    {s => {
      return <Window title="manuscript.md" toolbar={<span className="pb-branch"><GitBranch size={14}/>main</span>} className="pb-revision">
        <div className="pb-source">
          <div className="pb-commit"><GitCommitHorizontal size={17}/>Revision <span className="pb-cross">{[1,2,3].map(n => <span key={n} data-active={s.run === n}>{n}</span>)}</span></div>
          <div className="pb-line"><span>11</span>Results</div>
          <div className="pb-line"><span>12</span><div><span className="pb-cross">{["6","3"].map(n => <span key={n} data-active={s.count === n}>{n}</span>)}</span> of 8 (<span data-target="rate" data-cursor="ibeam" className="pb-rate" data-selected={s.selected} data-phase={s.phase}><span>{s.rate}</span></span>%) responded.</div></div>
          <div className="pb-line" data-target="margin"><span>13</span></div>
        </div>
        <div className="pb-check" data-phase={s.phase}>
          {outcomes.map(([phase, Icon, title, detail]) => <div key={phase} data-active={phase === s.phase}>
            <div className="pb-status"><Icon size={20}/>{title}</div>
            <div className="pb-detail">{detail}</div>
          </div>)}
        </div>
      </Window>;
    }}
  </Stage>;
}
