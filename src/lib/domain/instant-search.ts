import type { Finding } from "@/components/Findings";
import type { Discovery } from "../discovery";
import type { PaperRow } from "./paper-directory";
import { normalized, patterns, rankDiscovery, type Passage } from "./discovery-rank";
import { buildPaperIndex } from "./paper-search";

export function findingRows(items:Finding[]) {
  const papers = new Map<string,PaperRow>();
  for (const item of items) {
    const doi=item.doi.toLowerCase();
    if (!doi) continue;
    const row:PaperRow = papers.get(doi) ?? {
      id:item.doi, title:item.paper, year:item.year, journal:item.journal, identifiers:[doi],
      questions:[], titles:[], caseIds:[], open:0, disputed:0, comments:0,
    };
    row.questions.push(item.question);
    row.titles.push(item.title);
    row.caseIds.push(...new Set([item.caseId,item.slug,item.id]));
    if (item.open) row.open++;
    papers.set(doi,row);
  }
  return [...papers.values()];
}

function describe(row:PaperRow,items:Finding[]) {
  const detail:{hit:Passage;words:string}[]=[];
  function add(kind:string,location:string,text:string,href:string) {
    if (text) detail.push({hit:{kind,location,text,href},words:normalized(location+" "+text)});
  }
  row.observations?.forEach((note,index)=>{
    const split=note.indexOf(" · ");
    if (split<0) return;
    const location=note.slice(0,split);
    const kind=patterns[1]?.test(location)?"Figures":patterns[0]?.test(location)?"Tables":"Statistics";
    add(kind,location,note.slice(split+3),"/paper/"+encodeURIComponent(row.id)+"#observation-"+(index+1));
  });
  const primary=items.filter(item=>!item.community && !item.feed.inactive && item.doi.toLowerCase()===row.id.toLowerCase());
  for (const item of primary) {
    const text=item.lead || item.question;
    add("Claims",item.title,text,item.path);
    if (item.status==="Journal correction") add("Corrections",item.title,item.revision || text,item.path);
    if (item.location) {
      const kind=patterns[1]?.test(item.location) || item.group==="Figures" ? "Figures" :
        patterns[0]?.test(item.location) ? "Tables" : item.group;
      add(kind,item.location,text,item.path+"#case-evidence");
    }
  }
  const subjects=normalized(primary.flatMap(item=>item.feed.topics).join(" "));
  return {row,detail,subjects,title:normalized([row.title,...row.titles].join(" ")),
    context:normalized([row.journal,row.year,...(row.authors ?? [])].join(" "))+subjects};
}

export function* buildSearch(rows:PaperRow[], matches:(row:PaperRow)=>Finding[]) {
  const docs:ReturnType<typeof describe>[]=[];
  const search = yield* buildPaperIndex(rows,row=>{
    const items=[...new Set(matches(row))];
    docs.push(describe(row,items));
    return {
      citation:[...(row.authors ?? []),...(row.citations ?? [])].join(" "),
      evidence:[...row.questions,...row.titles,...(row.observations ?? []),...items.map(item=>item.lead)].join(" "),
      keys:row.caseIds.map(key=>key.toLowerCase()),
    };
  });
  function preview(query:string,empty:boolean):Discovery|undefined {
    if (!query || (!empty && !patterns.some(pattern=>pattern.test(query)))) return;
    const {related,evidence,category,intent}=rankDiscovery(query,docs);
    if (intent || (!related.length && !evidence.length)) return;
    return {semantic:false,related,evidence,category,intent,citations:[],citationIndex:false};
  }
  return {search,preview};
}

export function instantSearch(...args:Parameters<typeof buildSearch>) {
  const build=buildSearch(...args);
  let result=build.next();
  while (!result.done) result=build.next();
  return result.value;
}

export async function prepareSearch(...args:Parameters<typeof buildSearch>) {
  const build=buildSearch(...args);
  for (;;) {
    const until=performance.now()+6;
    do {
      const result=build.next();
      if (result.done) return result.value;
    } while (performance.now()<until);
    await new Promise(resolve=>setTimeout(resolve,0));
  }
}
