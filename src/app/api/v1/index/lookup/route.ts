import { z } from "zod";
import {
  batchLookupCentralIndex,
  formatLookupResultsCsv,
  formatLookupResultsNdjson,
  MAX_CENTRAL_LOOKUP_IDS,
  type CentralIndexBatchLookupResponse,
} from "@/lib/central-index";
import { community } from "@/lib/store";
import { getLiveSwarmLookupContext } from "@/lib/swarm-server";

export const dynamic = "force-dynamic";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept",
};

const LookupBodySchema = z
  .object({
    identifiers: z
      .array(z.string().min(1).max(300))
      .max(MAX_CENTRAL_LOOKUP_IDS + 100)
      .optional(),
    dois: z
      .array(z.string().min(1).max(300))
      .max(MAX_CENTRAL_LOOKUP_IDS + 100)
      .optional(),
    excludeSource: z.string().max(120).optional(),
    includeCases: z.boolean().optional(),
    includeScans: z.boolean().optional(),
    format: z.enum(["json", "ndjson", "csv"]).optional(),
  })
  .refine(
    (data) => (data.identifiers?.length ?? 0) + (data.dois?.length ?? 0) > 0,
    { message: "Expected non-empty identifiers or dois array" },
  );

function parseQueryIdentifiers(searchParams: URLSearchParams): string[] {
  const rawValues = [
    ...searchParams.getAll("ids"),
    ...searchParams.getAll("dois"),
    ...searchParams.getAll("doi"),
  ];
  const out: string[] = [];
  for (const chunk of rawValues) {
    for (const part of chunk.split(/[\s,;]+/)) {
      const trimmed = part.trim();
      if (trimmed) out.push(trimmed);
    }
  }
  return out;
}

function respondLookup(
  payload: CentralIndexBatchLookupResponse,
  format: string,
) {
  const baseHeaders = {
    ...CORS,
    "Cache-Control": "no-store",
  };

  if (format === "ndjson") {
    return new Response(formatLookupResultsNdjson(payload.results), {
      headers: {
        ...baseHeaders,
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Content-Disposition": 'attachment; filename="pubbug-central-lookup.ndjson"',
      },
    });
  }

  if (format === "csv") {
    return new Response(formatLookupResultsCsv(payload.results), {
      headers: {
        ...baseHeaders,
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="pubbug-central-lookup.csv"',
      },
    });
  }

  return Response.json(payload, { headers: baseHeaders });
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

export async function GET(request: Request) {
  const searchParams = new URL(request.url).searchParams;
  const identifiers = parseQueryIdentifiers(searchParams);
  if (identifiers.length === 0) {
    return Response.json(
      { error: "Provide at least one identifier via ids, dois, or doi" },
      { status: 400, headers: { ...CORS, "Cache-Control": "no-store" } },
    );
  }

  const excludeSource = searchParams.get("excludeSource")?.trim() || undefined;
  const includeCasesRaw = searchParams.get("includeCases")?.trim().toLowerCase();
  const includeScansRaw = searchParams.get("includeScans")?.trim().toLowerCase();
  const includeCases = includeCasesRaw !== "0" && includeCasesRaw !== "false";
  const includeScans = includeScansRaw !== "0" && includeScansRaw !== "false";
  const format = (searchParams.get("format") ?? "json").trim().toLowerCase();

  const [comm, swarmCtx] = await Promise.all([
    community().catch(() => null),
    getLiveSwarmLookupContext(identifiers),
  ]);
  const payload = batchLookupCentralIndex({
    identifiers,
    excludeSource,
    comm,
    includeCases,
    includeScans,
    liveLeads: swarmCtx.liveLeads,
    liveMissions: swarmCtx.liveMissions,
  });

  return respondLookup(payload, format);
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json(
      { error: "Invalid JSON body; expected { identifiers: string[] } or { dois: string[] }" },
      { status: 400, headers: { ...CORS, "Cache-Control": "no-store" } },
    );
  }

  const parsed = LookupBodySchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: parsed.error.issues[0]?.message || "Invalid lookup request body" },
      { status: 400, headers: { ...CORS, "Cache-Control": "no-store" } },
    );
  }

  const queryFormat = new URL(request.url).searchParams.get("format")?.trim().toLowerCase();
  const format = parsed.data.format ?? queryFormat ?? "json";
  const identifiers = [
    ...(parsed.data.identifiers ?? []),
    ...(parsed.data.dois ?? []),
  ];

  const [comm, swarmCtx] = await Promise.all([
    community().catch(() => null),
    getLiveSwarmLookupContext(identifiers),
  ]);
  const payload = batchLookupCentralIndex({
    identifiers,
    excludeSource: parsed.data.excludeSource?.trim() || undefined,
    comm,
    includeCases: parsed.data.includeCases,
    includeScans: parsed.data.includeScans,
    liveLeads: swarmCtx.liveLeads,
    liveMissions: swarmCtx.liveMissions,
  });

  return respondLookup(payload, format);
}
