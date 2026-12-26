import { community } from "@/lib/store";
import { contributionFilters, contributionText, contributorIndex, filterWork } from "@/lib/domain/contributor-record";

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ handle: string }> }) {
  const { handle } = await params;
  const data = await community().catch(() => null);
  if (!data) return new Response("Community profiles are unavailable.", { status: 503 });
  const person = contributorIndex(data).find(item => item.handle === handle.toLowerCase());
  if (!person) return new Response(null, { status: 404 });
  const query = new URL(request.url).searchParams;
  const topic = query.get("topic") || "";
  const role = query.get("role") || "";
  const options = contributionFilters(person.work, { topic, role });
  if (options.role !== role || options.topic !== topic) return new Response(null, { status: 404 });
  const selected = filterWork(person.work, topic, options.role);
  if (!selected.length) return new Response(null, { status: 404 });
  return new Response(contributionText(person, selected), {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Content-Disposition": 'attachment; filename="pubbug-' + person.handle + '.txt"',
      "X-Robots-Tag": "noindex",
      "Cache-Control": "no-store",
    },
  });
}
