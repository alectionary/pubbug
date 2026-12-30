import { referenceIds } from "@/lib/domain/reference-input";
import { bibtexEntries } from "@/lib/forensics/bibtex";

export function readReferences(raw:string) {
  const titles = new Map<string,string>();
  const skipped:{title:string;entry:number}[] = [];
  let position=0;
  const found:string[] = [];
  function add(title:string, id?:string) {
    position++;
    if (!id) {
      skipped.push({title,entry:position});
      return;
    }
    if (!titles.has(id.toLowerCase())) {
      titles.set(id.toLowerCase(),title);
      found.push(id);
    }
  }
  const text = raw.trim();
  if (/^TY[ \t]+-[ \t]+\w+/m.test(text)) {
    const entries = text.split(/^TY[ \t]+-[ \t]+/m).slice(1);
    entries.forEach((entry,i)=>{
      const field = (tag:string)=>entry.match(new RegExp("^"+tag+"[ \\t]+-[ \\t]*(.+)$","m"))?.[1]?.trim() || "";
      const title = field("TI") || field("T1") || "Reference "+(i+1);
      const doi = referenceIds(field("DO")).find(id=>id.startsWith("10."));
      const accession = field("AN");
      const pmid = /^\d{5,9}$/.test(accession) && /pubmed|medline/i.test(field("DB")) ? "PMID:"+accession : "";
      add(title,doi || referenceIds(field("UR"))[0] || pmid || referenceIds(accession.match(/^pmid\b.+/i)?.[0] || "")[0]);
    });
  } else if (/^\s*@[a-z]+\s*[{(]/im.test(text)) {
    for (const {key,getField} of bibtexEntries(text)) {
      const doi=referenceIds(getField("doi")).find(id=>id.startsWith("10."));
      const pmid=referenceIds(getField("pmid")).find(id=>id.startsWith("PMID:"));
      const prefix=getField("archiveprefix") || getField("eprinttype");
      const preprint=referenceIds(prefix+":"+getField("eprint"))[0];
      add(getField("title") || key,doi || pmid || preprint || referenceIds(getField("url"))[0]);
    }
  } else return {ids:referenceIds(text),titles,skipped};
  return {ids:found,titles,skipped};
}
