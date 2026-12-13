import { community } from "@/lib/store";
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    return Response.json(await community(), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return Response.json({ error: "Community unavailable" }, { status: 503 });
  }
}
