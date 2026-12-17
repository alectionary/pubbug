import { NextResponse } from "next/server";
import { buildMcpServerCard } from "@/lib/domain";

export function GET() {
  return NextResponse.json(buildMcpServerCard(), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "public, max-age=300",
    },
  });
}
