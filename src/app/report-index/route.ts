import { gzipSync } from "node:zlib";
import { reportSnapshot } from "@/lib/report-snapshot";

export const dynamic = "force-static";

export function GET() {
  const snapshot = reportSnapshot();
  const version = process.env.PUBBUG_SHA || "dev";
  const bytes = gzipSync(JSON.stringify({ version, ...snapshot }), {
    level: 9,
  });
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": "application/json",
      "Content-Encoding": "gzip",
      "Cache-Control":
        version === "dev" ? "no-cache" : "public, max-age=31536000, immutable",
      "X-Robots-Tag": "noindex",
    },
  });
}
