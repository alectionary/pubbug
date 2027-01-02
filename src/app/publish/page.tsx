import { notFound } from "next/navigation";
import { readPreprint } from "@/lib/preprint-server";
import { buildMetadata } from "@/lib/seo";
import Publisher from "./Publisher";

export const metadata=buildMetadata({title:"Publish a preprint",description:"Check your draft privately and publish a versioned manuscript with open checks.",path:"/publish"});
export default async function Page({searchParams}:{searchParams:Promise<{revise?:string;section?:string}>}) {
  const {revise,section}=await searchParams;
  const paper=revise?await readPreprint(revise):null;
  if (paper && (paper.withdrawn || !paper.owner)) notFound();
  const maths=paper?!!paper.manuscript.maths:section==="maths";
  return <Publisher maths={maths} key={paper?paper.id+"-"+paper.version:maths?"maths":"new"} previous={paper}/>;
}
