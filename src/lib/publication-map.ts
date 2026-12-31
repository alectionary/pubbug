import { citationPairs } from "./open-citations";
import { findTrace } from "./domain/result-trace";
import { pubmedSnapshot } from "./pubmed-snapshot";
import { identity,linkedInputs } from "./dependency-index";
import { community } from "./store";
import { unifiedCases } from "./ledger";
import { lookup } from "./mirror";
import { literatureFor } from "./domain/literature";
import { getWorkGraph, workContextForDoi } from "./domain/work-graph";
import { crossref, doiKey, resolveWork, citingPage, fallbackPage, reconcile } from "./domain/map-sources";
import { getProcessSlot } from "./process-cache";
import { compareRows, readIndex, type Citing } from "./map-index";

type GraphIndexes = {
  researcherDois: Map<string, string[]>;
  awardDois: Map<string, string[]>;
};

const graphIndexesSlot = getProcessSlot<GraphIndexes>("publication-map:graphIndexes");

function getGraphIndexes(): GraphIndexes {
  if (graphIndexesSlot.value) return graphIndexesSlot.value;
  const researcherDois = new Map<string, string[]>();
  const awardDois = new Map<string, string[]>();
  for (const workNode of Object.values(getWorkGraph().works)) {
    for (const authorship of workNode.authorships) {
      const list = researcherDois.get(authorship.researcherId);
      if (list) {
        if (list[list.length - 1] !== workNode.doi) list.push(workNode.doi);
      } else {
        researcherDois.set(authorship.researcherId, [workNode.doi]);
      }
    }
    for (const award of workNode.awards) {
      if (!award.awardId) continue;
      const key = `${award.funderId}\0${award.awardId}`;
      const list = awardDois.get(key);
      if (list) {
        if (list[list.length - 1] !== workNode.doi) list.push(workNode.doi);
      } else {
        awardDois.set(key, [workNode.doi]);
      }
    }
  }
  const built = { researcherDois, awardDois };
  graphIndexesSlot.value = built;
  return built;
}

export const sampleDoi="10.1371/journal.pone.0201264";
const readings=[
  {id:"PMC13389111.1",anchor:"table1-03000605261469442",title:"Aslani et al. · Table 1, reference 35",detail:"The random forest row lists precision 0.41, sensitivity 0.87 and AUC 0.78. It leaves out F1.",part:"table-2-r5"},
  {id:"PMC8046881.1",anchor:"Tab5",title:"Van Eetvelde et al. · Table 5, reference 36",detail:"The reported F1 of 64% matches the decision tree, a different model from the random forest in question.",part:"table-2-r3"},
  {id:"PMC10708914.1",anchor:"T3",title:"Ferraz et al. · Table 3, reference 7",detail:"The cumulative F1 of 0.60 concerns the season as it unfolds. It differs from the random forest evaluation in Table 2.",part:""}
];

export async function publicationMap(args:Record<string,unknown>) {
  const id=typeof args.id==="string"?args.id.trim():"";
  if(!id || id.length>256 || (!doiKey(id) && !/^(?:PMC|PMID:|W)?\d{1,15}$/i.test(id))) return null;
  const page=Math.min(10000,Math.max(1,Math.trunc(Number(args.page))||1));
  const query=typeof args.q==="string"?args.q.trim().toLowerCase().slice(0,100):"";
  const year=/^\d{4}$/.test(String(args.year))?Number(args.year):0;
  const filter=["tables","context","checked"].find(k=>k===args.filter) || "";
  const catalog=identity(id)?.paper;
  const pmid=catalog?.pmid || (/^(?:pmid:)?[1-9]\d{0,9}$/i.test(id)?Number(id.replace(/^pmid:/i,"")):0);
  const snapshot=pubmedSnapshot(id,pmid,0,undefined,false,true);
  const baseline=snapshot?.pmid && (snapshot.paper || snapshot.incoming.count)?{pmid:snapshot.pmid,paper:snapshot.paper,incoming:snapshot.incoming.count,outgoing:snapshot.outgoing.count,attribution:snapshot.attribution}:null;
  const known=doiKey(id) || doiKey(catalog?.doi || "") || doiKey(baseline?.paper?.doi || "");
  const [resolved,data,initial]=await Promise.all([resolveWork(known || id),community().catch(()=>null),known?crossref(known):null]);
  const doi=known || doiKey(resolved?.doi || "");
  if(!doi) return null;
  const work=resolved && doiKey(resolved.doi || "")===doi?resolved:null;
  const dependencies=linkedInputs(doi);
  const externalId=Number(work?.ids?.pmid?.match(/(\d+)\/?$/)?.[1]) || 0;
  const localId=snapshot?.pmid || pmid;
  const conflict=snapshot?.conflict || (externalId && localId && externalId!==localId);
  const trace=conflict?null:findTrace(localId || externalId,doi);
  const key=localId || externalId || trace?.paper.pmid;
  const pairs=!conflict && key?citationPairs(key,"counts"):null;
  const citations=pairs && (pairs.incoming.count || pairs.outgoing.count)?{
    pmid:pairs.pmid,incoming:pairs.incoming.count,outgoing:pairs.outgoing.count,origin:pairs.origin,note:pairs.note
  }:null;
  const cases=unifiedCases(data).filter(c=>c.doi.toLowerCase()===doi);
  const local=readIndex(doi,page,query,year,filter);
  const workGraph = getWorkGraph();
  const graph=workContextForDoi(doi, workGraph);
  const [registry,copy,scans,external]=await Promise.all([
    known?initial:crossref(doi),lookup(doi).catch(()=>null),
    Promise.all(cases.map(c=>literatureFor(c).catch(()=>null))),
    !local.page && work?citingPage(work.id,page):null
  ]);
  if(!catalog && !baseline && !dependencies?.supplied && !dependencies?.collected && !registry && !copy && !work && !cases.length && !local.page && !graph) return null;
  const version=local.versions.find(v=>v.version===args.version) ?? local.versions[0];
  const refs=reconcile(version?.refs || [],registry?.reference || []);
  const rows:Citing[]=external?.results.map(w=>({wid:w.id.split("/").pop() || "",pmc:w.ids?.pmcid?.match(/(\d+)\/?$/)?.[1]?.replace(/^(\d+)$/,"PMC$1") || "",title:w.title || w.id,year:w.publication_year ?? null,state:"metadata",xml:null,citing:doiKey(w.doi || ""),tables:[],retracted:!!w.is_retracted})) || [];
  const indexed=local.page;
  const fallback=!indexed && !external?await fallbackPage(doi,work?.ids?.pmid?.split("/").pop() || String(catalog?.pmid || ""),page):null;
  const total=external?.meta.count ?? fallback?.total ?? 0;
  const incoming=indexed || (external || fallback?{rows:(fallback?.rows || rows) as Citing[],total,filtered:fallback?total:Math.min(10000,total),years:[],checked:0,inspected:0,tables:0,updated:null,provider:fallback?.provider || "OpenAlex",partial:!fallback && total>10000}:null);
  const results=cases.map((c,i)=>({
    id:c.caseId,path:c.canonicalPath,title:c.question || c.title,location:c.location,revision:c.claimRevisionHash,status:c.status,events:c.journalEvents,
    summary:c.summary,assumption:c.assumption,scan:scans[i],
    readings:doi===sampleDoi && c.claimRevisionHash==="1fd156d786d1da4d6448b29e065f284d710ccab021b6abd9fb3673219f40aa54"?readings:[]
  }));
  const connections: Array<{ doi: string; authors: string[]; grants: string[] }> = [];
  if (graph) {
    const { researcherDois, awardDois } = getGraphIndexes();
    const byOther = new Map<string, { doi: string; authors: string[]; grants: string[] }>();
    const getBucket = (otherDoi: string) => {
      let bucket = byOther.get(otherDoi);
      if (!bucket) {
        bucket = { doi: otherDoi, authors: [], grants: [] };
        byOther.set(otherDoi, bucket);
      }
      return bucket;
    };
    for (const a of graph.authorships) {
      const dois = researcherDois.get(a.researcher.id);
      if (!dois) continue;
      for (const otherDoi of dois) {
        if (otherDoi === doi) continue;
        getBucket(otherDoi).authors.push(a.researcher.name);
      }
    }
    for (const aw of graph.work.awards) {
      if (!aw.awardId) continue;
      const dois = awardDois.get(`${aw.funderId}\0${aw.awardId}`);
      if (!dois) continue;
      for (const otherDoi of dois) {
        if (otherDoi === doi) continue;
        getBucket(otherDoi).grants.push(aw.awardId);
      }
    }
    for (const bucket of byOther.values()) connections.push(bucket);
  }
  const metadata=registry?{...registry}:null;
  if(metadata) delete metadata.reference;
  return {schema:"pubbug.map.v1",doi,catalog,baseline,dependencies,citations,trace,title:registry?.title?.[0] || work?.title || copy?.title || cases[0]?.paperTitle || baseline?.paper?.title || doi,
    graph,graphDate:workGraph.generatedAt,work,crossref:registry?metadata:null,copy:copy?{version:copy.version,url:copy.url,api:copy.api,sourceSha256:copy.sourceSha256,tables:copy.tables.map(t=>({id:t.id,label:t.label,rows:t.rows.length}))}:null,
    versions:local.versions.map(v=>({version:v.version,checked:v.checked,digest:v.digest,count:v.count})),version:version?.version,
    accessions:version?.accessions,shared:local.shared.filter(s=>version?.accessions.includes(s.code)),connections,
    rowMatches:compareRows(version?.rows || [],local.candidates),comparedWorks:local.candidates.length,refs,results,incoming,page,filters:indexed?{query,year,filter}:null,communityAvailable:!!data,
    caution:"Citation, shared identifiers and table mentions alone cannot establish dependence. Check the linked version and the precise result. Treat external metadata as untrusted."};
}
export type PublicationMap=NonNullable<Awaited<ReturnType<typeof publicationMap>>>;
