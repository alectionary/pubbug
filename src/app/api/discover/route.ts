import { discoveryReader } from "@/lib/discovery";
import { community } from "@/lib/store";

const search=discoveryReader(community);

export function GET(request: Request) {
  const q = new URL(request.url).searchParams.get("q")?.trim() || "";
  if (q.length < 3 || q.length > 180) return Response.json({error:"Enter 3–180 characters."},{status:400});
  const started=performance.now();
  const data=search(q);
  const duration=(performance.now()-started).toFixed(1);
  return Response.json(data,{headers:{"Server-Timing":"discovery;dur="+duration,"Cache-Control":"private, max-age=60","X-Robots-Tag":"noindex"}});
}
