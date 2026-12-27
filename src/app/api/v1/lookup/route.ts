import { z } from "zod";
import {
  batchLookupDois,
  MAX_BATCH_DOIS,
} from "@/lib/domain/clearinghouse";
import { unifiedCases } from "@/lib/ledger";
import { community } from "@/lib/store";

export const dynamic = "force-dynamic";

const BatchLookupSchema = z.object({
  dois: z.array(z.string().min(1).max(300)).min(1).max(MAX_BATCH_DOIS + 50),
});

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Cache-Control": "no-store",
  Vary: "Accept-Encoding",
};

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json(
      { error: "Invalid JSON body; expected { dois: string[] }" },
      { status: 400, headers: CORS },
    );
  }
  const parsed = BatchLookupSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: parsed.error.issues[0]?.message || "Expected non-empty dois array" },
      { status: 400, headers: CORS },
    );
  }
  const data = await community().catch(() => null);
  const cases = unifiedCases(data);
  const payload = batchLookupDois(cases, parsed.data.dois);
  const raw = Buffer.from(
    JSON.stringify({
      ...payload,
      communityAvailable: Boolean(data),
    }),
    "utf8",
  );
  const headers: Record<string, string> = {
    ...CORS,
    "Content-Type": "application/json; charset=utf-8",
  };
  return new Response(raw as unknown as BodyInit, { headers });
}
