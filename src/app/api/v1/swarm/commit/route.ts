import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import {
  CommitFirstPrinciplesInputSchema,
  MissionTransitionError,
} from "@/lib/domain";
import { getErrorMessage, parseJsonBody } from "@/lib/guards";
import { hashClientIp } from "@/lib/ideas-server";
import { commitSwarmReadingServer } from "@/lib/swarm-server";

export const dynamic = "force-dynamic";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Authorization",
  "Cache-Control": "no-store",
};

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

export async function POST(req: NextRequest) {
  const parsedBody = await parseJsonBody(req);
  if (!parsedBody.ok) {
    return NextResponse.json({ error: parsedBody.error }, { status: 400, headers: CORS });
  }
  const parsed = CommitFirstPrinciplesInputSchema.safeParse(parsedBody.data);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid first-principles commit payload." },
      { status: 400, headers: CORS },
    );
  }
  try {
    const result = await commitSwarmReadingServer(parsed.data, hashClientIp(req));
    if (!result) {
      return NextResponse.json({ error: "Mission not found." }, { status: 404, headers: CORS });
    }
    return NextResponse.json(result, { headers: CORS });
  } catch (err: unknown) {
    if (err instanceof MissionTransitionError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.httpStatus, headers: CORS },
      );
    }
    return NextResponse.json(
      { error: getErrorMessage(err, "Unable to commit swarm reading.") },
      { status: 400, headers: CORS },
    );
  }
}
