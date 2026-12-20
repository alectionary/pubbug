import { comparison } from "@/lib/domain/second-reading";
import { readingCase } from "@/lib/reading-case";
import { community } from "@/lib/store";

export async function GET(request: Request, { params }: { params: Promise<{id: string}> }) {
  const { id } = await params;
  const headers = { "Cache-Control": "no-store" };
  const item = await readingCase(id).catch(() => null);
  if (item === null) return Response.json(null, { status: 503, headers });
  const data = item ? await community().catch(() => null) : null;
  const result = comparison(item, new URL(request.url).searchParams.get("revision") || "", data);
  return Response.json(result, { status: result ? 200 : 409, headers });
}
