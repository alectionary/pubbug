import { loadEncoder, similarity } from "./concept-vectors";
import { citationIntent, searchCitations } from "./search-citations";
import { normalizeWords, searchTerms, alternatives } from "./domain/paper-search";
import { articleBody } from "./domain/article-body";
import { caseReading } from "./domain/case-reading";
import { paperDirectory, searchIdentifier, type PaperRow } from "./domain/paper-directory";
import { unifiedCases, type CommunitySnapshot } from "./ledger";
import { observationCatalog, type ObservedPaper } from "./paper-observations";
import { searchCatalog, searchMetadata, type SearchCatalog } from "./search-metadata";

type Passage={kind:string;location:string;text:string;href:string};
const namedKinds = ["Tables","Figures","Corrections","Statistics","Claims"];
const patterns = [/\btables?\b/i,/\b(?:figures?|figs?|blots?)\b/i,/\b(?:corrections?|corrected|errata|erratum)\b/i,/\b(?:statistics|statistical|discrepancies)\b/i,/\bclaims?\b/i];
const normalized=(value:string)=>" "+normalizeWords(value)+" ";

let encoder:ReturnType<typeof loadEncoder> | undefined;
function build(papers:ObservedPaper[], catalog:SearchCatalog) {
  try { encoder ??= loadEncoder(process.env.PUBBUG_SEARCH_MODEL ?? "/srv/pubbug-search"); } catch { encoder=undefined; }
  const encode=encoder;
  const cases=unifiedCases(null);
  const documents=paperDirectory(cases,null,papers);
  const passages=new Map<string,Passage[]>();
  function add(id:string,hit:Passage) {
    const doi=id.toLowerCase();
    const list=passages.get(doi) ?? [];
    list.push(hit);
    passages.set(doi,list);
  }
  for (const paper of papers) {
    if (paper.update) add(paper.doi,{kind:"Journal update",location:paper.update.doi,text:paper.update.text,href:"/paper/"+encodeURIComponent(paper.doi)});
    paper.notes.forEach((note,i)=>{
      const kind=patterns[1]?.test(note.location)?"Figures":patterns[0]?.test(note.location)?"Tables":"Statistics";
      add(paper.doi,{kind,location:note.location,text:note.text+" "+note.calculation,href:"/paper/"+encodeURIComponent(paper.doi)+"#observation-"+(i+1)});
    });
  }
  for (const c of cases) {
    if (c.origin==="community" || c.baseStatus==="withdrawn" || c.baseStatus==="overturned" || c.impactWithdrawn) continue;
    const reading=caseReading(c);
    const href=c.canonicalPath;
    const location=c.location || reading.title;
    const summary=reading.lead || c.summary || c.question;
    add(c.doi,{kind:"Claims",location:reading.title,text:summary,href});
    const kind=patterns[1]?.test(location) || c.group==="Figures" ? "Figures" : patterns[0]?.test(location) ? "Tables" : c.group;
    add(c.doi,{kind,location,text:c.excerpt || summary,href:href+"#case-evidence"});
    if (c.corrected || c.revisionNote) add(c.doi,{kind:c.corrected?"Corrections":"Revisions",location,text:c.revisionNote || summary,href});
    for (const event of c.journalEvents ?? []) add(c.doi,{kind:/correct|errat/i.test(event.kind)?"Corrections":"Journal update",location:event.date,text:event.detail,href});
    for (const text of articleBody(reading.articleId,c.claimRevisionHash)) {
      add(c.doi,{kind:patterns[2]?.test(text)?"Corrections":"Claims",location:reading.title,text,href});
    }
  }
  const directory=new Map(documents.map(row=>[row.id.toLowerCase(),row.title]));
  function describe(row:PaperRow) {
    const doi=row.id.toLowerCase();
    const meta=searchMetadata(doi,catalog);
    const topics=meta?.topics.slice(0,8).join(" ") ?? "";
    const title=normalized(row.title+" "+row.titles.join(" "));
    const subjects=normalized(topics);
    const context=normalized([row.journal,row.year,...(meta?.authors ?? []),topics].join(" "));
    const detail=passages.get(doi) ?? [];
    return {
      row,title,context,subjects,detail:detail.map(hit=>({hit,words:normalized(hit.location+" "+hit.text)})),
      vector:encode?.(row.title+" "+topics),
      finding:row.titles.length ? encode?.(row.titles.join(" ")+" "+row.questions.join(" ")) : undefined,
    };
  }
  const docs=documents.map(describe);
  let extra = new Map<string,{key:string;doc:ReturnType<typeof describe>}>();
  function supplement(snapshot:CommunitySnapshot|null) {
    if (!snapshot) return {docs,directory,encode};
    const communityCases=unifiedCases(snapshot).filter(c=>c.origin==="community");
    const additions=paperDirectory(communityCases,snapshot);
    const updated=new Map<string,{key:string;doc:ReturnType<typeof describe>}>();
    const titles=new Map(directory);
    for (const row of additions) {
      const doi=row.id.toLowerCase();
      if (directory.has(doi)) continue;
      const key=JSON.stringify(row);
      const old=extra.get(doi);
      updated.set(doi,old?.key===key ? old : {key,doc:describe(row)});
      titles.set(doi,row.title);
    }
    extra=updated;
    return {docs:docs.concat([...updated.values()].map(item=>item.doc)),directory:titles,encode};
  }
  return supplement;
}

type Supplement=ReturnType<typeof build>;
let active: {snapshot:CommunitySnapshot|null; catalog:SearchCatalog; papers:ObservedPaper[]; supplement:Supplement; index:ReturnType<Supplement>} | undefined;
function indexFor(papers:ObservedPaper[],snapshot:CommunitySnapshot|null) {
  const catalog=searchCatalog();
  if (active?.papers!==papers || active.catalog!==catalog) {
    const supplement=build(papers,catalog);
    active={papers,catalog,snapshot,supplement,index:supplement(snapshot)};
  } else if (active.snapshot!==snapshot) {
    active.index=active.supplement(snapshot);
    active.snapshot=snapshot;
  }
  return active.index;
}

export function discoveryReader(load:()=>Promise<CommunitySnapshot>,now=Date.now) {
  let snapshot:CommunitySnapshot|null=null;
  let next=0;
  let pending=false;
  return (query:string)=>{
    const current=now();
    if (!pending && current>=next) {
      pending=true;
      void (async ()=>{
        try {
          const fresh=await load();
          indexFor(observationCatalog().papers,fresh);
          snapshot=fresh;
          next=now()+60000;
        } catch {
          snapshot=null;
          next=now()+10000;
        } finally {
          pending=false;
        }
      })();
    }
    return discover(query,snapshot);
  };
}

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
  ["football","soccer"],["injuries","injury"],["forecasting","predicting","prediction"],
  ["cookware","utensils","spatulas","kitchenware","household items"],
];
function expand(term:string) {
  return concepts.find(words=>words.includes(term)) ?? alternatives(term);
}

export function discover(query:string,snapshot:CommunitySnapshot|null=null) {
  const id=searchIdentifier(query).toLowerCase();
  const intent=citationIntent(id ? query.split(/(?:https?:|10\.\d{4,9}\/|pmid:|pmc\d)/i)[0] ?? "" : query);
  const kindIndex=id?-1:patterns.findIndex(pattern=>pattern.test(query));
  const category=namedKinds[kindIndex];
  const terms=id ? [] : searchTerms(query.replace(/\bblood sugar\b/gi,"glucose").replace(/\bbrain scans?\b/gi,"neuroimaging")).filter(t=>!["that","what","how","about","this","study","studies","research","which","where","can","did","have","results","result"].includes(t) && !(intent && ["failed","failure","unable","attempted","later","who","cited","citing","anyone","has","these","were"].includes(t)) && !citationIntent(t) && !patterns[kindIndex]?.test(t));
  const {docs,directory,encode}=indexFor(observationCatalog().papers,snapshot);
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
    const semantic=vector && doc.vector ? Math.max(similarity(vector,doc.vector),doc.finding?similarity(vector,doc.finding):0) : 0;
    const overlap=target ? 0 : titleCount/terms.length;
    const phrase=!target && phrases.some(pair=>title.includes(pair));
    const subjectCount=target ? 0 : groups.filter(group=>group.some(word=>doc.subjects.includes(word))).length;
    const score=semantic+0.52*overlap+(phrase?0.21:0)+(subjectCount?0.24*subjectCount/terms.length:0);
    if (target ? semantic>=0.36 : phrase || titleCount+subjectCount>=2 || semantic>=0.46 || (semantic>=0.38 && (terms.length===2 || score>=0.62))) related.push({...base,score});
  }

  const ordered=related.toSorted(byScore);
  const closest=ordered.filter(item=>item.score>=Math.max(0.36,(ordered[0]?.score ?? 0)*0.66)).slice(0,8);
  const seeds=direct.toSorted(byScore).slice(0,6);
  const sources=target ? new Map([[target.row.id.toLowerCase(),target.row.title]]) : directory;
  const citations=searchCitations(seeds,terms,id && !target ? "" : intent,sources);
  return {
    semantic:!!encode, related:closest, evidence:evidence.toSorted(byScore).slice(0,60),
    citations:citations.hits, citationIndex:citations.available, category, intent,
  };
}

export type Discovery=ReturnType<typeof discover>;
