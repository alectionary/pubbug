import { normalizeWords, searchTerms, alternatives } from "./paper-search";
import { searchIdentifier } from "./paper-id-search";
import type { PaperRow } from "./paper-directory";

export function citationIntent(query:string) {
  if (/\b(?:replications?|replicat(?:e|ed|ing)|reproductions?)\b/i.test(query)) return "Replication";
  if (/\b(?:contrasts?|conflict(?:ing|s)?|contradict\w*|disagree\w*)\b/i.test(query)) return "Contrast";
  if (/\b(?:who (?:has )?cited|citing papers?|citations?)\b/i.test(query)) return "Cites";
  return "";
}

export type Passage={kind:string;location:string;text:string;href:string};
const namedKinds = ["Tables","Figures","Corrections","Statistics","Claims"];
export const patterns = [/\btables?\b/i,/\b(?:figures?|figs?|blots?)\b/i,/\b(?:corrections?|corrected|errata|erratum)\b/i,/\b(?:statistics|statistical|discrepancies)\b/i,/\bclaims?\b/i];
export const normalized=(value:string)=>" "+normalizeWords(value)+" ";

const needle=(word:string)=>" "+word+(/\d/.test(word)||word.length<3?" ":"");

const byScore=(a:{score:number},b:{score:number})=>b.score-a.score;
const concepts = [
  ["duplication","duplicated","duplicate","duplications","reused","reuse","identical","same image","same photo","same panel","same blot","same photograph"],
  ["photograph","photographs","image","images","photo","photos","micrograph"],
  ["hesitancy","reluctance","hesitant","reluctant"],
  ["glucose","glycemic","glycaemic","blood sugar"],
  ["diet","diets","meals","nutrition","dietary"],
  ["personalized","personalised","individualized","individualised"],
  ["dementia","alzheimer","alzheimers"],
  ["neuroimaging","mri","fmri","brain scans"],
  ["signature","signing","signatures","signed"],
  ["dishonesty","dishonest","deception","lying"],
  ["honesty","honest","truth","truthful"],["upfront","beginning","start"],
  ["football","soccer"],["injuries","injury"],["forecasting","predicting","prediction"],
  ["sequencing","seq"],["estimates","estimate","estimation","estimating"],
  ["cookware","utensils","spatulas","kitchenware","household items"],
];
function expand(term:string) {
  return concepts.find(words=>words.includes(term)) ?? alternatives(term);
}

type SearchDocument = {
  row:PaperRow;
  title:string;
  context:string;
  subjects:string;
  detail:{hit:Passage;words:string}[];
  vector?:Float32Array|undefined;
  finding?:Float32Array|undefined;
};

export function rankDiscovery(query:string, docs:SearchDocument[],
    encode?:(text:string)=>Float32Array, compare?:(a:Float32Array,b:Float32Array)=>number) {
  const id=searchIdentifier(query).toLowerCase();
  const intent=citationIntent(id ? query.split(/(?:https?:|10\.\d{4,9}\/|pmid:|pmc\d)/i)[0] ?? "" : query);
  const kindIndex=id?-1:patterns.findIndex(pattern=>pattern.test(query));
  const category=namedKinds[kindIndex];
  const terms=id ? [] : searchTerms(query.replace(/\bmakes? (?:people|us|someone) (?:tell|feel|think|act|be)\b/gi," ").replace(/\bblood sugar\b/gi,"glucose").replace(/\bbrain scans?\b/gi,"neuroimaging")).filter(t=>!["that","what","how","about","this","study","studies","research","which","where","can","did","have","results","result"].includes(t) && !(intent && ["failed","failure","unable","attempted","later","who","cited","citing","anyone","has","these","were"].includes(t)) && !citationIntent(t) && !patterns[kindIndex]?.test(t));
  const target=docs.find(doc=>id ? doc.row.identifiers.includes(id) : doc.row.caseIds.some(key=>key && key.toLowerCase()===query.toLowerCase()) || doc.row.title.toLowerCase()===query.toLowerCase());
  const vector=target ? target.vector : !id && terms.length>=2 ? encode?.(terms.join(" ")) : undefined;
  const evidence=[];
  const related=[];
  const direct=[];
  const groups=terms.map(term=>expand(term).map(needle));
  const numbers=terms.filter(t=>/^\d+$/.test(t)).map(needle);
  const phrases=terms.slice(1).map((term,i)=>needle(terms[i]+" "+term));
  for (const doc of docs) {
    const {row,title,context,detail}=doc;
    const base={id:row.id,title:row.title,year:row.year};
    const isTarget=doc===target;
    if (id && !target) break;
    let titleCount=0;
    const remaining=[];
    for (const group of groups) {
      if (group.some(word=>title.includes(word))) titleCount++;
      else if (!group.some(word=>context.includes(word))) remaining.push(group);
    }
    if (isTarget || (!target && !remaining.length && terms.length)) {
      direct.push({...base,score:isTarget?100:titleCount});
    }
    if (!target || isTarget) {
      for (const {hit,words} of detail) {
        if (category && category!==hit.kind && !(category==="Statistics" && /\b(?:confidence interval|odds ratio|sensitivity|specificity|p.value|percentage|accuracy|mean|variance)\b/i.test(hit.text))) continue;
        if (!isTarget && ((!terms.length && !category) || !remaining.every(group=>group.some(word=>words.includes(word))))) continue;
        const local=groups.filter(group=>group.some(word=>words.includes(word))).length;
        if (!local && !category && !isTarget) continue;
        evidence.push({...base,...hit,score:local*3+titleCount});
      }
    }
    if (isTarget || (!target && terms.length<2)) continue;
    if (!target && numbers.some(t=>!context.includes(t) && !title.includes(t))) continue;
    const semantic=compare && vector && doc.vector ? Math.max(compare(vector,doc.vector),doc.finding?compare(vector,doc.finding):0) : 0;
    const overlap=target ? 0 : titleCount/terms.length;
    const phrase=!target && phrases.some(pair=>title.includes(pair));
    const subjectCount=target ? 0 : groups.filter(group=>group.some(word=>doc.subjects.includes(word))).length;
    const score=semantic+0.52*overlap+(phrase?0.21:0)+(subjectCount?0.24*subjectCount/terms.length:0);
    if (target ? semantic>=0.36 : phrase || titleCount+subjectCount>=2 || semantic>=0.46 || (semantic>=0.38 && (terms.length===2 || score>=0.62))) related.push({...base,score});
  }

  const ordered=related.toSorted(byScore);
  const closest=ordered.filter(item=>item.score>=Math.max(encode ? 0.36 : 0.34,(ordered[0]?.score ?? 0)*0.66)).slice(0,8);
  const seeds=direct.toSorted(byScore).slice(0,6);
  return {id,intent,terms,category,seeds,target:target?.row,related:closest,evidence:evidence.toSorted(byScore).slice(0,60)};
}
