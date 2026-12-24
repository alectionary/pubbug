import { createHash } from "node:crypto";
import { calculate, methods, type ProofMethod } from "../proof";
import { caseDecision, DETECTOR_CALIBRATIONS, type CommunitySnapshot, type UnifiedCase } from "../ledger";
import { caseParticipation } from "../review-scope";
import { sourceLinks } from "./finding-context";
import { subscription } from "./investigations";
import { caseReading } from "./case-reading";
import { buildSharedSourceIndex } from "./identifiers";
import { linkedReporter } from "./result-check";
import type { Literature } from "./literature";

const hash = (value:unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const lessons: Record<string,{method:ProofMethod; revision:string; version:string; question:string}> = {
  "BSN-P-D61AEB14": {
    method:"accuracyRange", revision:"af4a8956577d5eb08e6a28eb98dbeea98bed5617553118cb4239f91950eb2aa5",
    version:"2", question:"Do all three rates use the same predictions at the same threshold? Check the groups, weights and averaging method."
  }
};

export function replay(c:UnifiedCase) {
  if (!c.proof || c.impactWithdrawn || ["withdrawn","overturned"].includes(c.baseStatus)) return "No active calculator";
  try {
    const result = calculate(c.proof);
    if (c.proof.method==="accuracyRange") return "Calculated · check the evaluation groups";
    if (result.inconclusive) return "Inconclusive";
    return result.mismatch ? "Difference reproduced" : "No difference detected";
  } catch { return "Run failed"; }
}

export function accuracyCheck(scope:"same"|"different"|"unknown", sensitivity:number,specificity:number,accuracy:string, precision:number) {
  if (scope!=="same") return scope==="different" ? "Not applicable" : "Check the source first";
  return calculate({method:"accuracyRange", inputs:[sensitivity,specificity,precision], reported:accuracy,operator:"="}).mismatch
    ? "Outside the range" : "Within the range";
}

export function controls() {
  const tests = [
    ["Separate pools in PB-021",accuracyCheck("different",97.3,92.4,"79.7",1),"Not applicable"],
    ["Unknown evaluation group",accuracyCheck("unknown",97.3,92.4,"79.7",1),"Check the source first"],
    ["Single sample, compatible rates",accuracyCheck("same",80,90,"85",0),"Within the range"],
    ["Single sample, incompatible rates",accuracyCheck("same",80,90,"95",0),"Outside the range"]
  ];
  return tests.map(([name,result,expected])=>({name,result,expected,passed:result===expected}));
}

function family(c:UnifiedCase) {
  const rule = lessons[c.caseId]?.revision===c.claimRevisionHash ? lessons[c.caseId] : undefined;
  const method = rule?.method ?? c.proof?.method;
  return method ? "calculator/"+method : c.proofStandard?.calibration.detectorId || "";
}
function changed(c:UnifiedCase) {
  return c.answer || c.impactWithdrawn || c.corrected || ["corrected","retracted","withdrawn","overturned"].includes(c.baseStatus);
}
function label(key:string) {
  return key.startsWith("calculator/") ? methods[key.slice(11) as ProofMethod][0] : key.replaceAll("_"," ");
}

export type MonitorJob = {
  key:string; kind:"method"|"later"|"review"|"update"; priority:number; question:string; reason:string;
  related:string; evidence:string; excerpt:string; reports:{number:number;outcome:string}[];
};
export type MonitorLog = {
  runs:{stamp:number;count:number;scans:number;replayed:number;issues:number}[];
  events:{seq:number;id:string;stamp:number;revision:string;kind:string;before:string|null;after:string|null}[];
  timing:{observed:number;hours:number|null};
  decisions:{resolved:number;days:number|null};
  sources:{total:number;recent:number;pending:number;failed:number};
};

export function buildMonitoring(cases:UnifiedCase[], data:CommunitySnapshot|null, scans:{c:UnifiedCase;scan:Literature}[]|null) {
  const byId = new Map(scans?.map(r=>[r.c.caseId,r.scan]));
  const groups = buildSharedSourceIndex(cases);
  const registry = DETECTOR_CALIBRATIONS.map(rule=>Object.assign({},rule,{
    uses:cases.filter(c=>c.proofStandard?.calibration.detectorId===rule.detectorId).map(c=>c.caseId)
  }));
  const items = cases.map(c=>{
    const scan = byId.get(c.caseId);
    const detector = c.proofStandard?.calibration;
    const current = registry.find(r=>r.detectorId===detector?.detectorId);
    const method = family(c);
    const {comments,assessments} = caseParticipation(c,data);
    const active = !c.impactWithdrawn && !["overturned","withdrawn"].includes(c.baseStatus);
    const revision = c.claimRevisionHash ?? "original";
    const source = sourceLinks(c);
    const evidence = source.paper;
    const replayStatus = replay(c);
    const reports = assessments.filter(a=>a.entry.status==="published" && !a.entry.anonymous && !linkedReporter(c,a.entry));
    const independent = reports.filter(a=>a.outcome==="Verify" && a.entry.reviewLabel==="Independently reproduced by humans");
    const tasks:MonitorJob[]=[];
    const schedule = (kind:MonitorJob["kind"], priority:number, question:string, reason:string, related:string, url:string, excerpt="", version="")=>{
      const key = hash([c.caseId,revision,kind,related,url,excerpt,version]).slice(0,20);
      const responses = comments.flatMap(({number,status,comment})=>{
        if (status!=="published" || (comment.replyTo && (c.origin!=="community" || c.caseId!=="C-"+comment.replyTo)) || comment.evidenceUrl!==url || !comment.location.startsWith("Follow-up "+key+" · ")) return [];
        const outcome=comment.location.split(" · ")[1];
        const valid = kind==="later" ? ["Background only","Used a different result","Result used, impact unknown","Conclusion changed","Conclusion unchanged","Unclear"] : ["Rule applies","Rule does not apply","Unclear"];
        return outcome && valid.includes(outcome) && comment.body.length>=30 && comment.body.startsWith(outcome+". ") ? [{number,outcome}] : [];
      });
      tasks.push({key,kind,priority,question,reason,related,evidence:url,excerpt,reports:responses});
    };
    const peers = cases.filter(other=>other.caseId!==c.caseId && method && family(other)===method);
    const triggers = peers.filter(changed);
    if (triggers.length && active && !changed(c)) {
      const lesson = triggers.map(r=>lessons[r.caseId]).find(Boolean);
      schedule("method",lesson?0:3,lesson?.question || "Does this check apply to the way the authors collected and analysed the data?",
        "Another finding using "+label(method)+" changed. Check whether the same assumptions hold here.",
        triggers.map(t=>t.caseId).toSorted().join(","),evidence,"",hash(triggers.map(t=>[t.caseId,t.claimRevisionHash,t.baseStatus,t.answer,lessons[t.caseId]?.version]).toSorted()));
    }
    if (current && detector?.detectorVersion && current.version!==detector.detectorVersion && active)
      schedule("update",1,"Would the new version give the same result?","Detector changed from "+detector.detectorVersion+" to "+current.version,current.detectorId,evidence,"",current.version);
    if (data && active && caseDecision(c.baseStatus)==="outstanding" && (!independent.length || c.challenges))
      schedule("review",c.challenges?2:5,c.investigationPacket.question || c.question,c.challenges?"Compare the competing explanations.":"An independent human reproduction has yet to be recorded.","",evidence);
    const later = (scan?.examples || []).filter(r=>r.kind!=="citation" && r.pmc);
    const uses = comments.flatMap(({comment,number,status})=>status==="published" && comment.evidenceUrl && (comment.contribution==="depends" || comment.contribution==="cites")
      ? [{link:comment.evidenceUrl,kind:comment.contribution,number}] : []);
    for (const row of later) {
      if (row.kind==="citation") continue;
      schedule("later",changed(c) || row.kind==="result_candidate"?1:4,"Did this study use the specific result? If so, rerun the analysis with the corrected input or without it.",row.title,row.pmc,
        "https://pmc.ncbi.nlm.nih.gov/articles/"+row.pmc+"/",row.excerpt);
    }
    for (const use of uses) {
      if (use.kind==="depends" && !tasks.some(t=>t.kind==="later" && t.evidence===use.link))
        schedule("later",1,"Does the later conclusion change when you replace or remove the input?","A reader proposed this dependency. Check the original passage.","Record "+use.number,use.link);
    }
    const first = independent.map(a=>a.entry.publishedAt??a.entry.created).filter((t):t is number=>Boolean(t)).toSorted((a,b)=>a-b)[0];
    const published = Date.parse(c.publishedAt||"");
    const sources = groups.sharedGroups.filter(g=>g.papers.some(p=>p.case_ids.includes(c.caseId))).map(g=>g.canonicalKey);
    return {
      id:c.caseId,slug:c.slug,doi:c.doi,path:c.canonicalPath,title:caseReading(c).title,location:c.location,evidence,
      state:{revision,status:c.status,decision:c.baseStatus,activity:hash(subscription(c).version),
        assessment:hash(assessments.map(a=>[a.entry.number,a.outcome,a.entry.reviewLabel]).toSorted()),
        method,detector:current?.version || "",replay:replayStatus,passages:scan?hash(later.map(e=>[e.work,e.kind,e.kind!=="citation"?e.excerpt:""]).toSorted()):null,
        tasks:hash(tasks.filter(t=>t.kind!=="later").map(t=>t.key).toSorted())},
      checked:scan?.checked??null,indexed:scan?.indexed??null,possible:scan?.candidates??null,partial:scan?.partial??null,updated:scan?.updated??null,
      reviewDays:first && first>=published ? Math.floor((first-published)/86400000) : null,
      range:c.proof?.method==="accuracyRange" && active && replayStatus!=="Run failed" ? {
        same:accuracyCheck("same",Number(c.proof.inputs[0]),Number(c.proof.inputs[1]),c.proof.reported,Number(c.proof.inputs[2])),
        different:accuracyCheck("different",0,0,"0",0), unknown:accuracyCheck("unknown",0,0,"0",0)
      } : null,
      tasks,sources,uses,peers:peers.map(p=>p.caseId),detector:detector?.detectorId || null,
      revisionNote:c.answer?.answer || c.revisionNote || "",changed:Boolean(changed(c)),
      preceding:c.history?.length??0
    };
  });
  return {schema:"pubbug.monitoring.v1",available:Boolean(data),scans:byId.size,
    replayed:items.filter(i=>["Difference reproduced","No difference detected","Inconclusive","Calculated · check the evaluation groups"].includes(i.state.replay)).length,
    cases:items,registry,shared:groups.sharedGroups,controls:controls(),lessons:Object.entries(lessons).map(([id,l])=>Object.assign({id},l))};
}
export type Monitored = ReturnType<typeof buildMonitoring>["cases"][number];
