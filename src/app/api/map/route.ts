import { publicationMap } from "@/lib/publication-map";

export const dynamic = "force-dynamic";
export async function GET(request:Request) {
  const result=await publicationMap(Object.fromEntries(new URL(request.url).searchParams));
  return result?Response.json(result,{headers:{"Cache-Control":"public, max-age=60, s-maxage=300"}}):Response.json({error:"No matching record available. Use id with a public DOI, PMID, PMCID or OpenAlex work ID."},{status:404});
}
