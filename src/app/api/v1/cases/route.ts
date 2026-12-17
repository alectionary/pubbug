import {
  CLEARINGHOUSE_SCHEMA,
  filterClearinghouseCases,
  formatNdjson,
} from "@/lib/domain/clearinghouse";
import {
  LEDGER_SCHEMA,
  LEDGER_SCHEMA_REVISION,
  unifiedCases,
  VISIBILITY_POLICY,
} from "@/lib/ledger";
import { community } from "@/lib/store";

export { POST } from "@/app/api/agent/contribute/route";

export function OPTIONS() {
  return new Response(null, {status:204, headers:{
    "Access-Control-Allow-Origin":"*",
    "Access-Control-Allow-Methods":"GET, POST, OPTIONS",
    "Access-Control-Allow-Headers":"Content-Type, Authorization",
  }});
}

export const dynamic = "force-dynamic";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Cache-Control": "no-store",
};

export async function GET(req: Request) {
  const url = new URL(req.url);
  const maxFprRaw = url.searchParams.get("maxFpr");
  const maxFpr = maxFprRaw !== null && maxFprRaw.trim() !== "" ? Number(maxFprRaw) : undefined;
  const format = (url.searchParams.get("format") || "json").toLowerCase();

  const data = await community().catch(() => null);
  const filtered = filterClearinghouseCases(unifiedCases(data), {
    priorityTier: url.searchParams.get("priorityTier") || undefined,
    minPriority: url.searchParams.get("minPriority") || undefined,
    impact: url.searchParams.get("impact") || undefined,
    sort: url.searchParams.get("sort") || undefined,
    severity: url.searchParams.get("severity") || undefined,
    epistemicClass: url.searchParams.get("epistemicClass") || undefined,
    status: url.searchParams.get("status") || undefined,
    proofComplete: url.searchParams.get("proofComplete") === "true",
    maxFpr: typeof maxFpr === "number" && Number.isFinite(maxFpr) ? maxFpr : undefined,
    issn: url.searchParams.get("issn") || undefined,
    funder: url.searchParams.get("funder") || undefined,
    doi: url.searchParams.get("doi") || undefined,
    q: url.searchParams.get("q") || undefined,
  });

  if (format === "ndjson") {
    return new Response(formatNdjson(filtered), {
      headers: {
        ...CORS,
        "Content-Type": "application/x-ndjson; charset=utf-8",
      },
    });
  }

  return Response.json(
    {
      schema: CLEARINGHOUSE_SCHEMA,
      ledgerSchema: LEDGER_SCHEMA,
      ledgerSchemaRevision: LEDGER_SCHEMA_REVISION,
      visibilityPolicy: VISIBILITY_POLICY,
      communityAvailable: Boolean(data),
      count: filtered.length,
      cases: filtered,
    },
    { headers: CORS },
  );
}
