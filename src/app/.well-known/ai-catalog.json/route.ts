import { AI_CATALOG, discoveryOptions, discoveryResponse } from "@/lib/mcp-discovery";

export const OPTIONS = discoveryOptions;

export function GET() {
  return discoveryResponse(AI_CATALOG);
}
