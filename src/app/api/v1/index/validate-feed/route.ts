import { validateAuditFeed } from "@/lib/central-index";
import { community } from "@/lib/store";

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 4 * 1024 * 1024;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept",
};

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

export async function POST(request: Request) {
  const responseHeaders = {
    ...CORS,
    "Cache-Control": "no-store",
  };

  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader) {
    const declaredLength = Number(contentLengthHeader);
    if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
      return Response.json(
        { error: "Feed payload exceeds 4 MB limit" },
        { status: 413, headers: responseHeaders },
      );
    }
  }

  const text = await request.text();
  if (Buffer.byteLength(text, "utf8") > MAX_BODY_BYTES) {
    return Response.json(
      { error: "Feed payload exceeds 4 MB limit" },
      { status: 413, headers: responseHeaders },
    );
  }

  if (!text.trim()) {
    return Response.json(
      { error: "Empty feed payload; send JSON or NDJSON in the request body" },
      { status: 400, headers: responseHeaders },
    );
  }

  const comm = await community().catch(() => null);
  const result = validateAuditFeed(text, { comm });
  return Response.json(result, { headers: responseHeaders });
}
