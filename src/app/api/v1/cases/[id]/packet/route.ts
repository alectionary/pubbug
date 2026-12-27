import { literatureFor } from "@/lib/domain/literature";
import { caseResolution } from "@/lib/domain/case-resolution";
import { toClearinghouseRecord } from "@/lib/domain/clearinghouse";
import { findUnifiedCase, unifiedCases, toInvestigationPacket } from "@/lib/ledger";
import { caseParticipation } from "@/lib/review-scope";
import { community } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(
  _: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params;
  const rawId = decodeURIComponent(id);
  const staticFound = findUnifiedCase(rawId, null);
  const litPromise = staticFound ? literatureFor(staticFound) : null;
  const data = await community().catch(() => null);
  const found = findUnifiedCase(rawId, data);
  if (!found) {
    if (litPromise) void litPromise.catch(() => null);
    return Response.json(
      { error: "Unknown case" },
      { status: 404, headers: { "Access-Control-Allow-Origin": "*" } },
    );
  }
  const sameRef =
    staticFound &&
    found.caseId === staticFound.caseId &&
    found.claimRevisionHash === staticFound.claimRevisionHash &&
    found.doi.toLowerCase() === staticFound.doi.toLowerCase();
  const literature = sameRef && litPromise ? await litPromise : await literatureFor(found);
  const participation = caseParticipation(found, data);
  const { reviews, comments } = participation;

  return Response.json(
    {
      ...toClearinghouseRecord(found),
      communityAvailable: Boolean(data),
      packet: toInvestigationPacket(found),
      investigation: caseResolution(found, data, unifiedCases(data), literature, participation),
      reviews,
      comments,
    },
    {
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Cache-Control": "no-store",
      },
    },
  );
}
