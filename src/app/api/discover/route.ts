import { discover } from "@/lib/discovery";

export function GET(request: Request) {
  const q = new URL(request.url).searchParams.get("q")?.trim() || "";
  if (q.length < 3 || q.length > 180) return Response.json({error:"Enter 3–180 characters."},{status:400});
  return Response.json(discover(q),{headers:{"Cache-Control":"private, max-age=60","X-Robots-Tag":"noindex"}});
}
