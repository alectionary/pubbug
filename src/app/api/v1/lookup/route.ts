import { gzipSync } from "node:zlib";
import { z } from "zod";
import {
  batchLookupDois,
  MAX_BATCH_DOIS,
} from "@/lib/domain/clearinghouse";
import { unifiedCases } from "@/lib/ledger";
import { community } from "@/lib/store";

export const dynamic = "force-dynamic";

const GZIP_MIN_BYTES = 1024;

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

function acceptsGzip(header: string | null): boolean {
  if (!header) return false;
  for (const part of header.split(",")) {
    const [encodingRaw, ...params] = part.trim().toLowerCase().split(";");
    if (encodingRaw?.trim() !== "gzip") continue;
    let rejected = false;
    for (const param of params) {
      const match = /^q\s*=\s*([0-9.]+)$/.exec(param.trim());
      if (match && Number(match[1]) === 0) {
        rejected = true;
        break;
      }
    }
    if (!rejected) return true;
  }
  return false;
}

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
  if (raw.byteLength >= GZIP_MIN_BYTES && acceptsGzip(req.headers.get("accept-encoding"))) {
    headers["Content-Encoding"] = "gzip";
    return new Response(gzipSync(raw) as unknown as BodyInit, { headers });
  }
  return new Response(raw as unknown as BodyInit, { headers });
}
