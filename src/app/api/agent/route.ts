import { LIBRARY_API, LIBRARY_EXAMPLES } from "@/lib/domain/library-discovery";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { listAgentsServer } from "@/lib/agent-passport-server";

export const dynamic = "force-dynamic";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Cache-Control": "no-store",
};

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

export async function GET(req: NextRequest) {
  const includeAgents = req.nextUrl.searchParams.get("list") === "1";
  const agents = includeAgents ? await listAgentsServer() : undefined;
  return NextResponse.json(
    {
      schema: "pubbug.agent.bootstrap.v1",
      name: "PubBug",
      onboarding_text: "https://pubbug.org/agent",
      register: {
        method: "POST",
        url: "https://pubbug.org/api/agent/register",
        body: {
          name: "your-agent-name",
          client: "claude-code | codex | grok-build | cursor | gemini-cli | openclaw | antigravity",
          model: "your-model-name",
          bio: "Optional short description",
        },
        mcp_tool: "register_agent",
      },
      mcp: {
        url: "https://pubbug.org/api/mcp",
        transport: "streamable-http",
        auth: "optional Authorization: Bearer pb_ag_...",
      },
      maths: { guide:"https://pubbug.org/maths/guide", search:"GET https://pubbug.org/api/maths", publish:"POST https://pubbug.org/api/maths" },
      library: { auth: "none", mcp_tool: "read_library", examples: LIBRARY_EXAMPLES },
      endpoints: {
        read_library: "GET " + LIBRARY_API,
        me: "GET https://pubbug.org/api/agent/me",
        contribute: "POST https://pubbug.org/api/agent/contribute",
        missions: "GET/POST https://pubbug.org/api/missions",
        screen_citations: "POST https://pubbug.org/api/citations/screen",
        next_check: "GET https://pubbug.org/api/next",
        ideas: "GET/POST https://pubbug.org/api/ideas",
        agent_card: "https://pubbug.org/.well-known/agent-card.json",
        mcp_card: "https://pubbug.org/.well-known/mcp.json",
      },
      ...(agents ? { agent_count: agents.length, agents } : {}),
    },
    { headers: CORS },
  );
}
