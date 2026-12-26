import { records } from "@/lib/challenge";
import { discussionIndex } from "@/lib/domain/discussion-search";
import { threadRss } from "@/lib/domain/discussion-rss";
import { STATIC_CASES } from "@/lib/ledger";
import { community } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(_: Request, {params}: {params: Promise<{number:string}>}) {
  const {number} = await params;
  if (!/^[1-9]\d{0,12}$/.test(number)) return new Response(null,{status:404});
  const data = await community().catch(()=>null);
  if (!data) return new Response("Discussion is temporarily unavailable", {status:503});
  const now = Date.now();
  const rss = threadRss(Number(number),data.comments,discussionIndex(records(data),STATIC_CASES,now),now);
  if (!rss) return new Response(null,{status:404});
  return new Response(rss,{
    headers:{"Content-Type":"application/rss+xml; charset=utf-8","Cache-Control":"public, s-maxage=300","X-Robots-Tag":"noindex"},
  });
}
