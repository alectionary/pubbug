import {
  LEDGER_SCHEMA,
  toInvestigationPacket,
  unifiedCases,
  VISIBILITY_POLICY,
} from "@/lib/ledger";
import { normalizeIdentifier } from "@/lib/proof";
import { community } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const statusFilter = url.searchParams.get("status")?.trim().toLowerCase() || "";
  const epistemicFilter = url.searchParams.get("epistemic")?.trim().toLowerCase() || "";
  const evidenceFilter = url.searchParams.get("evidence")?.trim().toLowerCase() || "";
  const doiFilter = url.searchParams.get("doi")?.trim() || "";
  const q = url.searchParams.get("q")?.trim().toLowerCase() || "";

  const data = await community().catch(() => null);
  let list = unifiedCases(data);

  if (statusFilter) {
    list = list.filter((c) => c.status === statusFilter);
  }
  if (epistemicFilter) {
    list = list.filter((c) => c.epistemicClass === epistemicFilter);
  }
  if (evidenceFilter) {
    list = list.filter((c) =>
      c.evidenceBlocks.some((b) => b.kind === evidenceFilter),
    );
  }
  if (doiFilter) {
    const norm = normalizeIdentifier(doiFilter).toLowerCase();
    list = list.filter(
      (c) =>
        normalizeIdentifier(c.doi).toLowerCase() === norm ||
        c.works.some((w) => normalizeIdentifier(w.doi).toLowerCase() === norm),
    );
  }
  if (q) {
    list = list.filter((c) =>
      [c.caseId, c.slug, c.title, c.paperTitle, c.doi, c.journal, c.location, c.question]
        .join(" ")
        .toLowerCase()
        .includes(q),
    );
  }

  return Response.json(
    {
      schema: LEDGER_SCHEMA,
      visibilityPolicy: VISIBILITY_POLICY,
      communityAvailable: Boolean(data),
      count: list.length,
      cases: list.map(toInvestigationPacket),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
