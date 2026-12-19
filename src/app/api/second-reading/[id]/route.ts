import { comparison } from "@/lib/domain/second-reading";
import { readingCase } from "@/lib/reading-case";

export async function GET(request: Request, { params }: { params: Promise<{id: string}> }) {
  const { id } = await params;
  const headers = { "Cache-Control": "no-store" };
  const item = await readingCase(id).catch(() => null);
  if (item === null) return Response.json(null, { status: 503, headers });
  const result = comparison(item, new URL(request.url).searchParams.get("revision") || "");
  return Response.json(result, { status: result ? 200 : 409, headers });
}
