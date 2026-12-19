import { unifiedCases } from "@/lib/ledger";
import { community } from "@/lib/store";
import { evidenceRecord } from "@/lib/domain/accountability";
import { subscription } from "@/lib/domain/investigations";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("case");
  const data = await community().catch(() => null);
  const items = unifiedCases(data)
    .filter((c) => !id || c.caseId === id || c.slug === id)
    .map((c) =>
      Object.assign(evidenceRecord(c, data), {
        caseId: c.caseId,
        doi: c.doi,
        status: c.status,
        version: subscription(c).version,
        editorialAnswer: c.answer ?? null,
        events: c.journalEvents || [],
        sourceUpdates: c.publicUpdates || [],
        archive:
          c.history?.map((h) => ({
            revision: h,
            superseded: h !== c.claimRevisionHash,
            url: "/proof/" + c.caseId + "/" + h + "/record.json",
          })) || [],
      }),
    );
  return Response.json(
    { schema: "pubbug.changes.v1", communityAvailable: Boolean(data), items },
    { status: id && !items.length ? (data ? 404 : 503) : 200, headers: { "Cache-Control": "no-store" } },
  );
}
