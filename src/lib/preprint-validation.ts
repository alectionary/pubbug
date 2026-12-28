import { inspectPreprint, type Paper } from "./preprint";
import { percentagePattern } from "./domain/home-percentage";

export const protocol="counts-1";
export const maxReplay=24000;
export const exampleReplay="3 of 8 (37.5%) | 1 0 1 0 0 0 1 0";
type Verdict="pass"|"question"|"incomplete";
type Note={status:Verdict;quote:string;reason:string};
type Reference={doi:string;title:string;provider:string;warning:boolean;matched:boolean;available:boolean};
type Review={role:string;model:string;checks:Record<string,Note>;sources:(Note & {doi:string;claim:string})[]};
export type ValidationReport={policy:string;partial:boolean;records:Reference[];reviews:Review[];images:null|{status:Verdict;detail:string}};
type Result={status:Verdict|"waiting"|"excluded";detail:string};
type Evidence={who:string;reason:string;quote?:string;claim?:string;doi?:string};
type Step=Result & {name:string;proof:Evidence[]};
const invalid=(detail:string):Result=>({status:"incomplete",detail});

export function referenceIDs(text:string) {
  return [...new Set(Array.from(text.matchAll(/\b10\.\d{4,9}\/[-.\w()/:;]+/gi),m=>{
    let doi=m[0].toLowerCase().replace(/[.;:]+$/,"");
    if (doi.endsWith(")") && !doi.includes("(")) doi=doi.slice(0,-1);
    return doi;
  }))];
}

export function reproduce(lines:string,rows:{excerpt:string}[]):Result {
  if (!lines.trim()) return invalid("Add one line of binary observations for each reported count.");
  const needed=new Set(rows.map(r=>r.excerpt));
  const results:string[]=[];
  for (const [i,line] of lines.trim().split("\n").entries()) {
    const parts=line.split("|");
    const result=parts[0]?.trim()||"";
    const values=parts[1]?.trim().split(/[\s,]+/)||[];
    const match=Array.from(result.matchAll(percentagePattern))[0];
    if (parts.length!==2 || match?.[0]!==result || !needed.delete(result) || !values.every(v=>v==="0" || v==="1")) {
      return invalid("Line "+(i+1)+" needs a unique count copied exactly from the paper, a vertical bar, then 1 or 0 for each observation.");
    }
    const count=values.filter(v=>v==="1").length;
    const computed=count+" of "+values.length;
    if (count!==Number(match[1]?.replaceAll(",","")) || values.length!==Number(match[2]?.replaceAll(",",""))) {
      return {status:"question",detail:"Line "+(i+1)+" gives "+computed+". The paper reports "+result+"."};
    }
    results.push(computed);
  }
  if (needed.size) return invalid("No replay for “"+[...needed][0]+"”. Only unweighted binary counts can be reproduced here.");
  if (!results.length) return invalid("No counts to replay.");
  return {status:"pass",detail:"Summing the ones and counting all observations reproduced "+results.join(", ")+". This checks the supplied values and cannot establish their origin."};
}

function combine(results:Verdict[]):Verdict {
  if (results.includes("question")) return "question";
  return results.length && results.every(v=>v==="pass")?"pass":"incomplete";
}

export function validation(p:Paper,now=inspectPreprint(p.manuscript.abstract,p.manuscript.text)) {
  const m=p.manuscript;
  const text=m.abstract+"\n"+m.text;
  const ids=referenceIDs(text);
  const review=p.review;
  const report=m.validation===protocol && p.state==="reviewed" && review?.policy===protocol && review.reviews?.length===2 &&
    review.reviews[0]?.model==="gpt-5.6-luna" && review.reviews[1]?.model==="gpt-5.6-terra"?review:null;
  const pair=report?.reviews||[];
  const steps:Step[]=[];
  const waiting:Result=p.state==="running" || p.state==="queued"?{status:"waiting",detail:"Waiting for both independent reviews."}:
    invalid(p.state==="unavailable"?"The review could not finish. A new version can request a fresh run.":"Request both AI reviews when publishing a new version.");
  function add(name:string,result:Result,proof:Evidence[]=[]) {
    steps.push({name,...result,proof});
  }
  function judged(key:string):Result {
    if (!report) return waiting;
    const status=combine(pair.map(r=>r.checks[key]?.status||"incomplete"));
    return {status,detail:status==="pass"?"Both reviewers supplied supporting passages.":"Inspect the reviewers’ evidence below."};
  }
  function notes(key:string):Evidence[] {
    return pair.flatMap(r=>{
      const item=r.checks[key];
      return item?[{who:r.role+" · "+r.model+" · "+item.status,quote:item.quote,reason:item.reason}]:[];
    });
  }
  const calculations=now.flags?"question":now.skipped||!now.passed?"incomplete":"pass";
  add("Calculations",{status:calculations,detail:now.passed+" matched · "+now.flags+" flagged · "+now.skipped+" unresolved. See each calculation below."});
  add("Internal consistency",judged("consistency"),notes("consistency"));
  const records=report?.records||[];
  const complete=ids.length>0 && ids.length<=12 && ids.length===records.length && ids.every((id,i)=>records[i]?.doi===id);
  const citations:Result=!ids.length?invalid("Include a DOI and its registered title on the same line for each reference."):
    ids.length>12?invalid("This review covers at most 12 distinct DOIs. More references require further review."):
    !report?waiting:!complete?invalid("Some DOIs have no record."):
    records.some(r=>r.warning || r.title && !r.matched)?{status:"question",detail:"Check the title or update notice on the flagged record."}:
    records.every(r=>r.matched)?{status:"pass",detail:"All "+ids.length+" DOI records and titles matched."}:invalid("A reference could not be resolved.");
  add("Citation identity",citations,records.map(r=>({doi:r.doi,who:r.provider||"Lookup unavailable",reason:[r.title||"No title found",r.warning?"Check record updates":r.matched?"Title matched":"Title unconfirmed",r.available?"Abstract available":"No abstract"].join(" · ")})));
  const support=pair.flatMap(r=>r.sources.map(source=>({...source,who:r.role+" · "+r.model+" · "+source.status})));
  add("Support for cited claims",!report?waiting:!complete || records.some(r=>!r.available) || !pair.every(r=>r.sources.length===ids.length && ids.every((id,i)=>r.sources[i]?.doi===id))?
    invalid("Both reviewers need a matching passage in each source abstract. Full articles are outside this check."):
    {status:combine(support.map(s=>s.status)),detail:"Each pair compares a claim with a retrieved abstract. Full articles are outside this check."},support);
  add("Study design and methods",judged("methods"),notes("methods"));
  const mentions=/\b(?:fig(?:ure)?s?\.?\s*\d|figures?|illustrations?|micrographs?|plates?|photographs?|panels?)\b|!\[|<img\b/i.test(text.replace(/\bthere are no figures(?=[.,])/gi,""));
  const figure=judged("figures");
  let images=figure;
  if (!p.pdf && mentions) images=invalid("The text refers to images. Attach the corresponding PDF for inspection.");
  else if (!p.pdf && figure.status==="pass") images={status:"excluded",detail:"Text only. Neither reviewer found figures and no image references were detected."};
  else if (p.pdf && report) images=report.images?{status:combine([report.images.status,figure.status==="pass"?"pass":figure.status==="question"?"question":"incomplete"]),detail:report.images.detail}:invalid("The PDF could not be screened.");
  add("Figure and image screening",images,notes("figures"));
  const replay=reproduce(m.replay||"",now.rows);
  const reproduction=judged("reproduction");
  add("Data and analysis replay",replay.status==="pass"?{...reproduction,detail:replay.detail+" "+reproduction.detail}:replay,notes("reproduction"));
  add("Alternative explanations",judged("alternatives"),notes("alternatives"));
  add("Strength of conclusions",judged("conclusions"),notes("conclusions"));
  const unchanged=m.original && m.original.passed===now.passed && m.original.flags===now.flags && m.original.skipped===now.skipped;
  const coverage=judged("coverage");
  const distinct=new Set(now.rows.map(r=>r.excerpt));
  const extraPercentages=text.match(/\d\s*%/g)?.length||0;
  add("Independent challenge and coverage",
    report?.partial || m.text.length>96000?invalid("The reviewers received only the first 96,000 manuscript characters."):
    !unchanged?invalid("No matching publication receipt for these calculations."):
    !now.rows.length || distinct.size!==now.rows.length || extraPercentages!==now.rows.length?
      invalid("Every reported percentage needs its own unambiguous count and replay. Repeated counts and unpaired percentages need further review."):
    coverage,notes("coverage"));
  const passed=steps.filter(s=>s.status==="pass").length;
  const excluded=steps.filter(s=>s.status==="excluded").length;
  const questions=steps.filter(s=>s.status==="question").length;
  const green=!!report && passed>0 && passed+excluded===steps.length;
  const status=green?"Validation passed":questions?"Review needed":steps.some(s=>s.status==="waiting")?"Review in progress":"Validation incomplete";
  return {policy:protocol,green,status,passed,excluded,questions,steps};
}
