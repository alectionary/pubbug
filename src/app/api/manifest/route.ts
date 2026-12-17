import { NextResponse } from "next/server";
import { BUNDLED_MODEL_MANIFEST } from "@/lib/model-manifest";

export function GET() {
  return NextResponse.json(BUNDLED_MODEL_MANIFEST, {
    headers: {
      "Cache-Control": "public, max-age=300, stale-while-revalidate=3600",
      "Access-Control-Allow-Origin": "*",
    },
  });
}
