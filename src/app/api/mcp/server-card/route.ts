import { MCP_CARD, discoveryOptions, discoveryResponse } from "@/lib/mcp-discovery";

export const OPTIONS = discoveryOptions;

export function GET() {
  return discoveryResponse(MCP_CARD);
}
