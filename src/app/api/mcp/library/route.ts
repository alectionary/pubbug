import { LIBRARY_INSTRUCTIONS } from "@/lib/domain/library-discovery";
import { isRecord, parseJsonBody } from "@/lib/guards";
import { MCP_TOOLS } from "@/lib/mcp-tools";
import { libraryRequest } from "@/lib/mirror";

const headers = {
  "Cache-Control": "no-store",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "OPTIONS, POST",
  "Access-Control-Allow-Headers": "Content-Type, Accept, MCP-Protocol-Version, MCP-Session-Id",
  "X-Robots-Tag": "noindex",
};
const protocols = new Set(["2024-11-05", "2025-03-26", "2025-06-18", "2025-11-25"]);
const tools = MCP_TOOLS.filter(tool => tool.name === "read_library").map(tool => ({
  name: tool.name,
  inputSchema: tool.inputSchema,
  title: "Read a public paper in PubBug",
  description: "Search the PubBug open paper library with public keywords or read a paper by DOI, PMID, PMCID or version. Retrieve cited passages and available table rows. Omit private text and personal data.",
  annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false, idempotentHint: true },
  securitySchemes: [{ type: "noauth" }],
}));

export function OPTIONS() {
  return new Response(null, { status: 204, headers });
}

export function GET() {
  return new Response(null, { status: 405, headers: { ...headers, Allow: "POST, OPTIONS" } });
}

export async function POST(request: Request) {
  const parsed = await parseJsonBody(request);
  const body = parsed.ok && isRecord(parsed.data) ? parsed.data : {};
  const { id, method, params } = body;
  const rpc = { jsonrpc: "2.0", id: typeof id === "string" || typeof id === "number" ? id : null };
  const error = (code: number, message: string, status = 200) =>
    Response.json({ ...rpc, error: { code, message } }, { status, headers });
  const reply = (result: unknown) => Response.json({ ...rpc, result }, { headers });
  if (!parsed.ok) return error(-32700, "Invalid JSON", 400);
  if (body.jsonrpc !== "2.0" || typeof method !== "string") return error(-32600, "Invalid request", 400);
  if (id === undefined && method.startsWith("notifications/")) return new Response(null, { status: 202, headers });
  if (rpc.id === null) return error(-32600, "Missing request ID", 400);
  const input = isRecord(params) ? params : {};
  switch (method) {
    case "initialize": {
      const version = String(input.protocolVersion);
      return reply({
        protocolVersion: protocols.has(version) ? version : "2025-11-25",
        capabilities: { tools: {} },
        serverInfo: { name: "pubbug-library", title: "PubBug", version: "1.0.0", websiteUrl: "https://pubbug.org/library" },
        instructions: LIBRARY_INSTRUCTIONS,
      });
    }
    case "ping":
      return reply({});
    case "tools/list":
      return reply({ tools });
    case "tools/call": {
      if (input.name !== "read_library") return error(-32602, "Only read_library is available.");
      const args = input.arguments === undefined ? {} : input.arguments;
      if (!isRecord(args)) return error(-32602, "Supply an object of library parameters.");
      const result = await libraryRequest(args);
      return reply({ isError: result.status !== 200, content: [{ type: "text", text: JSON.stringify(result.body) }] });
    }
    default:
      return error(-32601, "Method not found");
  }
}
