import type { NextRequest } from "next/server";
import {
  handlePaperRecordRequest,
  paperRecordOptionsResponse,
} from "@/lib/paper-record-response";

export const dynamic = "force-dynamic";

export function OPTIONS() {
  return paperRecordOptionsResponse();
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ paperId: string[] }> },
) {
  const { paperId } = await context.params;
  return handlePaperRecordRequest(req, paperId, "txt");
}
