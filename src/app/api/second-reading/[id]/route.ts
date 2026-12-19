import { comparison } from "@/lib/domain/second-reading";

export async function GET(request: Request, { params }: { params: Promise<{id: string}> }) {
  const { id } = await params;
  const result = comparison(id, new URL(request.url).searchParams.get("revision") || "");
  return Response.json(result, {
    status: result ? 200 : 409,
    headers: { "Cache-Control": "no-store" },
  });
}
