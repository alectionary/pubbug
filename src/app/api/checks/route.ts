import { board } from "@/lib/checks";
import { community } from "@/lib/store";

export const dynamic = "force-dynamic";
export async function GET() {
  const data = await community().catch(() => null);
  return Response.json({ communityAvailable: !!data, checks: board(data) });
}
