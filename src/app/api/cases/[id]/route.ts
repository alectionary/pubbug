import { evidenceRecord } from "@/lib/domain/accountability";
import { literatureFor } from "@/lib/domain/literature";
import { caseResolution } from "@/lib/domain/case-resolution";
import { findUnifiedCase, unifiedCases, toInvestigationPacket } from "@/lib/ledger";
import { caseParticipation } from "@/lib/review-scope";
import { community } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(
  _: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params;
  const data = await community().catch(() => null);
  const found = findUnifiedCase(decodeURIComponent(id), data);
  if (!found) {
    return Response.json({ error: "Unknown case" }, { status: 404 });
  }
  const { reviews, comments } = caseParticipation(found, data);

  return Response.json(
    {
      ...toInvestigationPacket(found),
      evidenceRecord:evidenceRecord(found,data),
      investigation: caseResolution(found, data, unifiedCases(data), await literatureFor(found)),
      reviews,
      comments,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
