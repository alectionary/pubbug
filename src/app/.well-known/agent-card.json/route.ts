import { NextResponse } from "next/server";
import { buildA2AAgentCard } from "@/lib/domain";

export function GET() {
  return NextResponse.json(buildA2AAgentCard(), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "public, max-age=300",
    },
  });
}
