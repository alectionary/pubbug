import { dependencies } from "@/lib/dependency-index";
import { replay } from "@/lib/domain/dependency-replay";

export const dynamic="force-dynamic";
export function GET(request:Request){
  const result=dependencies(Object.fromEntries(new URL(request.url).searchParams));
  const {data}=result;
  const baseline=data?.selected?replay(data.inputs,data.selected.source==="writing"):null;
  return Response.json({...result,baseline},{headers:{"Cache-Control":"public, max-age=60"}});
}
