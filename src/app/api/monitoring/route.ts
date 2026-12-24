import { monitoringData } from "@/lib/monitoring-server";

export const dynamic = "force-dynamic";
export async function GET(req:Request) {
  const params = new URL(req.url).searchParams;
  const id = params.get("case") || "";
  const catalogue = params.get("catalogue")==="1";
  const data = await monitoringData(id,catalogue);
  const headers = {"Cache-Control":"no-store"};
  if (id && !data.cases.length) return Response.json({error:"Case unavailable"},{headers,status:data.available?404:503});
  if (catalogue) return Response.json({
    available:data.available, scans:data.scans,replayed:data.replayed,
    cases:data.cases.map(c=>({id:c.id,doi:c.doi,state:c.state}))
  },{headers});
  return Response.json(data,{headers});
}
