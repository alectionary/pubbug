import { store } from "./store";
import type { Listing } from "./preprint";
import type { Maths } from "./maths";

export type Query = Record<string,string|string[]|undefined>;
export function filters(params:Query) {
  const clean=(key:string)=>String(params[key]||"").trim().slice(0,200);
  return {q:clean("q"),subject:clean("subject"),kind:clean("kind"),page:Math.max(1,Math.min(100000,Math.floor(Number(params.page)||1)))};
}

export async function listMaths({q,subject,kind,page}:ReturnType<typeof filters>) {
  const response=await store({op:"preprint_maths",summary:q,body:{subject,kind},offset:(page-1)*20});
  if (!response.ok) throw Error("Maths directory unavailable");
  const rows:(Listing & Maths & {abstract:string;owner:string})[]=await response.json();
  return {page,more:rows.length>20,works:rows.slice(0,20).map(row=>Object.assign(row,links(row.id,row.version)))};
}

export function links(id:string,version:number) {
  return {url:"https://pubbug.org/preprints/"+id+"?v="+version,json:"https://pubbug.org/api/maths?id="+id+"&v="+version};
}
