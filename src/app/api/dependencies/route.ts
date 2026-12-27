import { dependencies, withCitationTitles } from "@/lib/dependency-index";
import { replay } from "@/lib/domain/dependency-replay";

export const dynamic="force-dynamic";
export async function GET(request:Request){
  const args=Object.fromEntries(new URL(request.url).searchParams);
  const local=dependencies(args);
  const result=args.titles==="1"?await withCitationTitles(local):local;
  const {data}=result;
  const baseline=data?.selected?replay(data.inputs,data.selected.source==="writing"):null;
  return Response.json({...result,baseline},{headers:{"Cache-Control":"public, max-age=60"}});
}
