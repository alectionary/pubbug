import manifest from "../../server.json";

export const MCP_IDENTITY = {
  name: manifest.name,
  title: manifest.title,
  description: manifest.description,
  version: manifest.version,
  websiteUrl: manifest.websiteUrl,
};

const cardType = "application/mcp-server-card+json";
const [namespace, server] = manifest.name.split("/");
const endpoint = manifest.remotes[0]?.url;
if (!namespace || !server || !endpoint) throw new Error("Missing MCP name or endpoint");
export const MCP_CARD = {
  ...manifest,
  $schema: "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json",
};
export const AI_CATALOG = {
  specVersion: "1.0",
  host: { displayName: "PubBug", documentationUrl: manifest.websiteUrl },
  entries: [{
    identifier: `urn:air:${namespace.split(".").toReversed().join(".")}:mcp:${server}`,
    type: cardType,
    url: endpoint + "/server-card",
  }],
};

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, If-None-Match",
};

export function discoveryOptions() {
  return new Response(null, { status: 204, headers: cors });
}

export function discoveryResponse(document: typeof MCP_CARD | typeof AI_CATALOG) {
  return Response.json(document, {
    headers: {
      ...cors,
      "Content-Type": document === MCP_CARD ? cardType : "application/ai-catalog+json",
      "Cache-Control": "public, max-age=300",
    },
  });
}
