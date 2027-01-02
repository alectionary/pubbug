import type { Maths } from "./maths";
import type { ValidationReport } from "./preprint-validation";
import { checkResults } from "./domain/home-check";

export const maxText = 180000;
export const maxPDF = 8000000;

export function preprintSource(value:string) {
  const input = value.trim();
  const arxiv = /^(?:(?:https?:\/\/)?arxiv\.org\/(?:abs|pdf|html)\/|arxiv:\s*)?(\d{4}\.\d{4,5}(?:v\d+)?)(?:\.pdf)?$/i.exec(input)?.[1];
  if (arxiv) return {link:"https://arxiv.org/abs/"+arxiv,pdf:"https://arxiv.org/pdf/"+arxiv,identifier:arxiv};
  const bio = /^(?:(?:https?:\/\/)?(?:www\.)?biorxiv\.org\/content\/|https?:\/\/doi\.org\/|doi:\s*)?(10\.1101\/(?:\d{4}\.\d{2}\.\d{2}\.)?\d{4,9})(v\d+)?(?:\.full(?:\.pdf)?)?$/i.exec(input);
  if (!bio?.[1]) return;
  const link="https://www.biorxiv.org/content/"+bio[1]+(bio[2]||"");
  return {link,pdf:link+".full.pdf",identifier:bio[1]};
}

export function inspectPreprint(abstract:string,text:string) {
  const rows = checkResults(abstract+"\n\n"+text,true).filter(row => row.excerpt);
  const passed = rows.filter(row => row.state==="match").length;
  const flags = rows.filter(row => row.state==="flag").length;
  const skipped = rows.length-passed-flags;
  const status = flags ? "Review needed" : skipped ? "Incomplete" : passed ? "Calculations match" : "No calculations recognized";
  return {rows,passed,flags,skipped,status};
}

export type Manuscript = {
  maths?:Maths;
  title:string; authors:string; abstract:string; text:string; source:string; changes:string;
  replay?:string; validation?:string;
  original?: {passed:number; flags:number; skipped:number; engine:string};
};
export type Paper = {
  id:string; version:number; latest:number; owner:string; created:number; pdf:number;
  withdrawn:number|null; manuscript:Manuscript; state:string;
  review:null|(Partial<ValidationReport> & {originalAbstract?:string;model:string;at:number;notes:{quote:string;question:string}[]});
};
export type Listing = Pick<Paper,"id"|"version"|"created"|"state"> & Pick<Manuscript,"title"|"authors">;
