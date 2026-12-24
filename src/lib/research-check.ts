import { tableCheck } from "./table-check";
import { auditMlCodeFiles } from "./forensics/code-audit";
import { runStatCheckSummary } from "./forensics/statcheck";

function numeric(text:string, width:number) {
  const lines=text.trim().split(/\r?\n/);
  if(lines.length>10000) throw new Error("Use at most 10,000 rows.");
  return lines.map((line,i)=>{
    const fields=line.split(/[,\t]/).map(s=>s.trim());
    if(fields.length!==width || fields.some(s=>!/^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i.test(s)||!Number.isFinite(Number(s)))) throw new Error("Check row "+(i+1)+". Expected "+width+" numbers.");
    return fields.map(Number) as [number,number,number];
  });
}
function fmt(n:number) {
  if(!Number.isFinite(n)) throw new Error("Calculation outside the supported numeric range.");
  return String(Number(n.toPrecision(6)));
}
export function researchCheck(slug:string,text:string):string[] {
  if(!text.trim() || text.length>200000) throw new Error("Enter between 1 and 200,000 characters.");
  const table = tableCheck(slug,text);
  if (table) return table;
  if(slug==="clinical-trial-registration-checker"){
    const rows=text.trim().split(/\r?\n/);
    if(rows.length!==4) throw new Error("Supply all four lines.");
    return ["Endpoint","Time point","Population","Analysis"].map((label,i)=>{
      const fields=(rows[i] ?? "").split("|").map(s=>s.trim().replace(/\s+/g," "));
      if(fields.length!==2 || fields.some(s=>!s)) throw new Error("Enter both versions for "+label+".");
      return label+" · "+(fields[0]===fields[1]?"Same wording":fields.join(" → "));
    });
  }
  if(slug==="machine-learning-data-leakage-checker"){
    const report=auditMlCodeFiles([{name:"model.py",content:text}],"pasted code");
    return report.findings.length?report.findings.map(f=>"Line "+f.line+" · "+f.title+" — "+f.explanation):["No supported pattern flagged. Review the split and data provenance manually."];
  }
  if(slug==="statistical-consistency-checker"){
    const r=runStatCheckSummary(text);
    return [r.checked+" tests recognised · "+r.consistent+" consistent",...r.findings.map(f=>f.rawMatch+" · Recalculated p = "+fmt(f.computedP)+" · "+f.explanation)];
  }
  if(slug==="kaplan-meier-calculator"){
    let prior=-1, remaining=Infinity, survival=1;
    return numeric(text,3).map(([time,risk,events])=>{
      if(time<=prior || time<0 || !Number.isSafeInteger(risk)||risk<1||risk>remaining||!Number.isSafeInteger(events)||events<0||events>risk) throw new Error("Check time order, risk sets and event counts.");
      prior=time; remaining=risk-events; survival*=1-events/risk;
      return "Time "+time+" · Survival "+fmt(survival*100)+"%";
    });
  }
  const rows=numeric(text,2);
  if(slug==="meta-analysis-calculator"){
    if(rows.length<2 || rows.length>500 || rows.some(r=>r[1]<=0)) throw new Error("Enter 2–500 independent estimates with positive standard errors.");
    return Array.from({length:rows.length+1},(_,i)=>{
      let sum=0,w=0;
      rows.forEach(([effect,se],j)=>{if(j!==i-1){const weight=1/(se*se);sum+=effect*weight;w+=weight;}});
      const mean=sum/w, margin=1.95996398454/Math.sqrt(w);
      return (i?"Without row "+i:"All studies")+" · "+fmt(mean)+" (95% CI "+fmt(mean-margin)+" to "+fmt(mean+margin)+")";
    });
  }
  if(slug!=="duplicate-spectrum-checker" || rows.length<8) throw new Error("Enter at least eight aligned readings.");
  return [0,1].map(shift=>{
    const pairs=rows.slice(shift).map(([x],i)=>({x,y:rows[i]?.[1] ?? NaN}));
    const avg=(key:"x"|"y")=>pairs.reduce((s,p)=>s+p[key],0)/pairs.length;
    const a=avg("x"),b=avg("y");
    const variance=pairs.reduce((s,p)=>s+(p.x-a)**2,0);
    if(!variance || pairs.every(p=>p.y===pairs[0]?.y)) return "Insufficient variation for "+(shift?"shifted control":"aligned comparison");
    const slope=pairs.reduce((s,p)=>s+(p.x-a)*(p.y-b),0)/variance,intercept=b-slope*a;
    const error=Math.max(...pairs.map(p=>Math.abs(p.y-(slope*p.x+intercept))));
    return (shift?"One-row shift":"Aligned")+" · "+pairs.filter(p=>p.x===p.y).length+"/"+pairs.length+" equal · y = "+fmt(slope)+" × x + ("+fmt(intercept)+") · Maximum absolute residual "+fmt(error);
  });
}
