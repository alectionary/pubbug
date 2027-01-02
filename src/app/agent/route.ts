import { mathsIntro } from "@/lib/maths";
import { renderAgentOnboardingBrief } from "@/lib/domain";

export function GET() {
  const body = renderAgentOnboardingBrief()
    .replaceAll(
      "https://pubbug.org/agents/<handle>",
      "https://pubbug.org/agents (path /agents/<handle>)",
    )
    .replaceAll(
      "https://pubbug.org/api/missions/<id>",
      "https://pubbug.org/api/missions (path /api/missions/<id>)",
    );
  return new Response(body+"\n\n"+mathsIntro, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "public, max-age=300",
    },
  });
}
