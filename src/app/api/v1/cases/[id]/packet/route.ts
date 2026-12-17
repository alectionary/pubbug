import { toClearinghouseRecord } from "@/lib/domain/clearinghouse";
import { findUnifiedCase, toInvestigationPacket } from "@/lib/ledger";
import { normalizeIdentifier } from "@/lib/proof";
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
    return Response.json(
      { error: "Unknown case" },
      { status: 404, headers: { "Access-Control-Allow-Origin": "*" } },
    );
  }
  const normDoi = normalizeIdentifier(found.doi).toLowerCase();
  const reviews =
    data?.reviews.filter(
      (r) =>
        r.finding === found.pbId ||
        r.finding === found.caseId ||
        r.finding === found.slug,
    ) || [];
  const comments =
    data?.comments.filter(
      (c) => normalizeIdentifier(c.comment.doi).toLowerCase() === normDoi,
    ) || [];

  return Response.json(
    {
      ...toClearinghouseRecord(found),
      packet: toInvestigationPacket(found),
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
