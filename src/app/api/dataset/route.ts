import { STATIC_CASES } from "@/lib/ledger";
import { scopeOfFinding } from "@/lib/domain/accountability";
import { dataset } from "@/lib/dataset";
import { items } from "@/lib/registry";

export function GET() {
  const result=dataset(items);
  for(const item of result.items) {
    const c=STATIC_CASES.find(x=>x.pbId===item.id);
    if(c) Object.assign(item,{scope:scopeOfFinding(c)});
  }
  return Response.json(result, {
    headers: {
      "Content-Disposition": 'attachment; filename="pubbug.json"',
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "public, s-maxage=300, stale-while-revalidate=3600",
    },
  });
}
