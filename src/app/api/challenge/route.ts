import { community } from "@/lib/store";
import { progress } from "@/lib/challenge";
export const dynamic = "force-dynamic";
export async function GET() {
  const data = await community().catch(() => null);
  if (!data)
    return Response.json({ error: "Community unavailable" }, { status: 503 });
  return Response.json({
    ...progress(data),
    registrations30d: data.registrations30d,
    viaInvite30d: data.viaInvite30d,
  });
}
