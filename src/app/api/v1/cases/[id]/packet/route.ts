import { toClearinghouseRecord } from "@/lib/domain/clearinghouse";
import { findUnifiedCase, toInvestigationPacket } from "@/lib/ledger";
import { appliesTo } from "@/lib/review-scope";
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
  const reviews = data?.reviews.filter(r => appliesTo(found, r)) || [];
  const comments = data?.comments.filter(r => appliesTo(found, r) || (found.origin === "community" && "C-" + r.comment.replyTo === found.caseId)) || [];

  return Response.json(
    {
      ...toClearinghouseRecord(found),
      communityAvailable: Boolean(data),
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
