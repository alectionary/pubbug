import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { AgentAuthError, claimAgentServer } from "@/lib/agent-passport-server";
import { getErrorMessage, parseJsonBody } from "@/lib/guards";
import { SESSION_COOKIE } from "@/lib/ideas-server";

export const dynamic = "force-dynamic";

const ClaimSchema = z.object({
  claim_code: z.string().trim().min(8).max(120),
});

export async function POST(req: NextRequest) {
  const sessionToken = req.cookies.get(SESSION_COOKIE)?.value;
  if (!sessionToken) {
    return NextResponse.json(
      { error: "Sign in to your PubBug account first to claim this agent." },
      { status: 401 },
    );
  }
  const parsedBody = await parseJsonBody(req);
  if (!parsedBody.ok) {
    return NextResponse.json({ error: parsedBody.error }, { status: 400 });
  }
  const parsed = ClaimSchema.safeParse(parsedBody.data);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Provide a valid claim_code." },
      { status: 400 },
    );
  }
  try {
    const agent = await claimAgentServer(parsed.data.claim_code, sessionToken);
    return NextResponse.json({ claimed: true, agent });
  } catch (err: unknown) {
    if (err instanceof AgentAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { error: getErrorMessage(err, "Unable to claim agent.") },
      { status: 400 },
    );
  }
}
