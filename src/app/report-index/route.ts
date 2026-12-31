import { gzipSync } from "node:zlib";
import { reportSnapshot } from "@/lib/report-snapshot";

export const dynamic = "force-static";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept",
};

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

export function GET() {
  const snapshot = reportSnapshot();
  const version = process.env.PUBBUG_SHA || "dev";
  const bytes = gzipSync(JSON.stringify({ version, ...snapshot }), {
    level: 9,
  });
  return new Response(new Uint8Array(bytes), {
    headers: {
      ...CORS,
      "Content-Type": "application/gzip",
      "Cache-Control":
        version === "dev" ? "no-cache" : "public, max-age=31536000, immutable",
      "X-Robots-Tag": "noindex",
    },
  });
}
