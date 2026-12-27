import { discover } from "@/lib/discovery";
import { community } from "@/lib/store";
import { setTimeout as delay } from "node:timers/promises";

export async function GET(request: Request) {
  const q = new URL(request.url).searchParams.get("q")?.trim() || "";
  if (q.length < 3 || q.length > 180) return Response.json({error:"Enter 3–180 characters."},{status:400});
  const started=performance.now();
  const snapshot=await Promise.race([community().catch(()=>null),delay(120,null,{ref:false})]);
  const data=discover(q,snapshot);
  const duration=(performance.now()-started).toFixed(1);
  return Response.json(data,{headers:{"Server-Timing":"discovery;dur="+duration,"Cache-Control":"private, max-age=60","X-Robots-Tag":"noindex"}});
}
