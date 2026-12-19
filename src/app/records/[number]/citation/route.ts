import { records } from "@/lib/challenge";
import { reviewCitation } from "@/lib/domain/review-citation";
import { community } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(_: Request, {params}: {params: Promise<{number:string}>}) {
  const {number} = await params;
  if (!/^[1-9]\d{0,12}$/.test(number)) return new Response(null,{status:404});
  const data = await community().catch(()=>null);
  if (!data) return new Response(null,{status:503});
  const record = records(data).find(r=>r.entry.number===Number(number) && r.entry.status==="published");
  if (!record) return new Response(null,{status:404});
  return new Response(reviewCitation(record),{headers:{
    "Content-Type":"application/x-research-info-systems; charset=utf-8",
    "Content-Disposition":'attachment; filename="pubbug-'+number+'.ris"',
    "Cache-Control":"no-store",
  }});
}
