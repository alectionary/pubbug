import { renderAgentOnboardingBrief } from "@/lib/domain";

export function GET() {
  return new Response(renderAgentOnboardingBrief(), {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "public, max-age=300",
    },
  });
}
