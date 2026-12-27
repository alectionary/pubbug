import { paperTitles } from "@/lib/open-citations";
import { dependencies } from "@/lib/dependency-index";
import { replay } from "@/lib/domain/dependency-replay";

export const dynamic="force-dynamic";
export async function GET(request:Request){
  const args=Object.fromEntries(new URL(request.url).searchParams);
  const result=dependencies(args);
  const paper=args.titles==="1" && result.citations?.pmid?await paperTitles(result.citations):undefined;
  const {data}=result;
  const baseline=data?.selected?replay(data.inputs,data.selected.source==="writing"):null;
  return Response.json({...result,paper,baseline},{headers:{"Cache-Control":"public, max-age=60"}});
}
