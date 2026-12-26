import { discussionResults } from "@/lib/discussion-results";
import { searchOptions, searchPosts } from "@/lib/domain/discussion-search";
import { searchRss } from "@/lib/domain/discussion-rss";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const options = searchOptions(params.get("q"), params.get("type"));
  const index = await discussionResults().catch(() => null);
  if (!index) return new Response("Discussion is temporarily unavailable", {status:503});
  return new Response(searchRss(searchPosts(index,options),options),{
    headers:{"Content-Type":"application/rss+xml; charset=utf-8","Cache-Control":"public, s-maxage=300","X-Robots-Tag":"noindex"},
  });
}
