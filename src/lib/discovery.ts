import { loadEncoder, similarity } from "./concept-vectors";
import { searchCitations } from "./search-citations";
import { rankDiscovery, patterns, normalized, type Passage } from "./domain/discovery-rank";
import { articleBody } from "./domain/article-body";
import { caseReading } from "./domain/case-reading";
import { paperDirectory, type PaperRow } from "./domain/paper-directory";
import { unifiedCases, type CommunitySnapshot } from "./ledger";
import { observationCatalog, type ObservedPaper } from "./paper-observations";
import { getProcessSlot } from "./process-cache";
import { searchCatalog, searchMetadata, type SearchCatalog } from "./search-metadata";

const encoderSlot = getProcessSlot<ReturnType<typeof loadEncoder>>("discovery:encoder");
function build(papers:ObservedPaper[], catalog:SearchCatalog) {
  try { encoderSlot.value ??= loadEncoder(process.env.PUBBUG_SEARCH_MODEL ?? "/srv/pubbug-search"); } catch { encoderSlot.value = undefined; }
  const encode=encoderSlot.value;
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
const activeSlot = getProcessSlot<{
  snapshot: CommunitySnapshot | null;
  catalog: SearchCatalog;
  papers: ObservedPaper[];
  supplement: Supplement;
  index: ReturnType<Supplement>;
}>("discovery:active");
function indexFor(papers:ObservedPaper[],snapshot:CommunitySnapshot|null) {
  const catalog=searchCatalog();
  if (activeSlot.value?.papers!==papers || activeSlot.value.catalog!==catalog) {
    const supplement=build(papers,catalog);
    activeSlot.value={papers,catalog,snapshot,supplement,index:supplement(snapshot)};
  } else if (activeSlot.value.snapshot!==snapshot) {
    activeSlot.value.index=activeSlot.value.supplement(snapshot);
    activeSlot.value.snapshot=snapshot;
  }
  return activeSlot.value.index;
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

export function discover(query:string,snapshot:CommunitySnapshot|null=null) {
  const {docs,directory,encode}=indexFor(observationCatalog().papers,snapshot);
  const {id,intent,terms,category,seeds,target,related,evidence}=rankDiscovery(query,docs,encode,similarity);
  const sources=target ? new Map([[target.id.toLowerCase(),target.title]]) : directory;
  const citations=searchCitations(seeds,terms,id && !target ? "" : intent,sources);
  return {
    semantic:!!encode, related, evidence,
    citations:citations.hits, citationIndex:citations.available, category, intent,
  };
}

export type Discovery=ReturnType<typeof discover>;
