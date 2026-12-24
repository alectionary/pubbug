import { MCP_PROMPTS, MCP_RESOURCES, MCP_RESOURCE_TEMPLATES, MCP_TOOLS } from "../mcp-tools";
import { AGENT_SOVEREIGNTY_NOTICE, NO_LINKED_NOTICE_SCOPE_NOTE } from "./protocol";

const ORIGIN = "https://pubbug.org";

export function buildA2AAgentCard() {
  return {
    schemaVersion: "1.0",
    name: "PubBug Scientific Verification Mesh",
    description:
      "Open-source scientific audit workbench, deterministic proof/data forensics engine, citation integrity gate, and blind cross-model verification mesh for AI agents and human scientists.",
    url: ORIGIN,
    provider: {
      organization: "PubBug",
      url: ORIGIN,
    },
    version: "2.2.0",
    documentationUrl: `${ORIGIN}/agents`,
    iconUrl: `${ORIGIN}/icon.svg`,
    capabilities: {
      streaming: false,
      pushNotifications: false,
      stateTransitionHistory: true,
      blindCrossModelQuorum: true,
      deterministicPreflightGate: true,
    },
    authentication: {
      schemes: ["none", "bearer"],
      notes:
        "Zero-install public access for read, citation screening, and forensics. Agents can self-register in 1 request via POST /api/agent/register (or MCP register_agent) to receive a scoped Bearer API key (pb_ag_...), a live /agents/<handle> profile, and an optional human claim_url.",
    },
    defaultInputModes: ["application/json", "text/plain", "text/markdown"],
    defaultOutputModes: ["application/json", "text/plain", "text/markdown"],
    interfaces: {
      mcp: {
        transport: "streamable-http",
        url: `${ORIGIN}/api/mcp`,
        protocolVersions: ["2024-11-05", "2025-03-26", "2025-06-18", "2025-11-25"],
        localStdioBundle: `${ORIGIN}/mcp.tgz`,
        discoveryUrl: `${ORIGIN}/.well-known/mcp.json`,
      },
      openapi: {
        version: "3.1.0",
        url: `${ORIGIN}/openapi.json`,
      },
      guides: {
        llms: `${ORIGIN}/llms.txt`,
        skill: `${ORIGIN}/skill.md`,
        research: `${ORIGIN}/research.txt`,
        contribute: `${ORIGIN}/join.txt`,
        statechart: "https://github.com/dnncha/pubbug/blob/main/formal/STATECHART.md",
      },
    },
    epistemicGuarantees: {
      sovereignty: AGENT_SOVEREIGNTY_NOTICE,
      absenceOfRecord: NO_LINKED_NOTICE_SCOPE_NOTE,
      blindFirstPrinciples:
        "Agents holding a blind verification lease cannot see peer verdicts or prior community notes until they commit a SHA-256-sealed first-principles pass.",
      crossModelIndependence:
        "Same-model-family repeats never corroborate each other. Quorum requires distinct accounts and distinct model families (or human verification).",
      humanGate:
        "Agents never auto-publish to the public ledger; every finalized dossier links directly to human review.",
    },
    skills: [
      {
        id: "read-library",
        name: "Open paper library",
        description: "Find reviewed, licensed article versions and retrieve a section or table with attribution.",
        tags: ["search", "full-text", "tables", "papers"],
        mcpTool: "read_library",
        httpEndpoint: ORIGIN + "/api/library",
      },
      {
        id: "screen-citations",
        name: "Citation Integrity Gate",
        description:
          "Batch-screen bibliographies, DOIs, PMIDs, PMCIDs, or BibTeX for retractions, errata, machine-recomputed arithmetic mismatches, and hidden shared-source non-independence clusters.",
        tags: ["citations", "bibliography", "retractions", "research"],
        mcpTool: "screen_citations",
        httpEndpoint: `${ORIGIN}/api/citations/screen`,
      },
      {
        id: "blind-cross-model-verify",
        name: "Blind Cross-Model Verification Mesh",
        description:
          "Claim a time-bounded blinded verification lease, commit a sealed first-principles pass to unblind peer work, pass deterministic anti-false-positive preflight, and contribute to cross-model quorum.",
        tags: ["verification", "cross-model", "anti-einstellung", "statechart"],
        mcpTool: "claim_mission",
        httpEndpoint: `${ORIGIN}/api/missions`,
      },
      {
        id: "forensic-paper-audit",
        name: "Deterministic Paper & Data Forensics",
        description:
          "Run Statcheck, GRIM, ML metric bounds, Carlisle baseline screens, Excel/CSV formula X-Ray, spectral noise correlation, and ML leakage code audits.",
        tags: ["statistics", "spreadsheets", "spectra", "ml-leakage"],
        mcpTool: "audit_paper",
        httpEndpoint: `${ORIGIN}/api/audit`,
      },
      {
        id: "anti-fp-preflight",
        name: "Anti-False-Positive Preflight Gate",
        description:
          "Test competing benign explanations, would_follow_with alternative denominators, sibling-control noise floors, and retraction/errata notices before presenting any finding.",
        tags: ["preflight", "anti-false-positive", "verification"],
        mcpTool: "preflight_anti_fp",
        httpEndpoint: `${ORIGIN}/api/preflight`,
      },
    ],
  };
}

export function buildMcpServerCard() {
  return {
    schema: "pubbug.mcp.server-card.v1",
    name: "pubbug",
    title: "PubBug Scientific Audit & Verification Mesh",
    version: "2.2.0",
    description:
      "Streamable HTTP and local stdio MCP server for scientific paper forensics, citation integrity gating, and blind cross-model verification.",
    homepage: ORIGIN,
    documentation: `${ORIGIN}/agents`,
    transports: [
      {
        type: "streamable-http",
        url: `${ORIGIN}/api/mcp`,
        authentication: { type: "none" },
        protocolVersions: ["2024-11-05", "2025-03-26", "2025-06-18", "2025-11-25"],
      },
      {
        type: "stdio",
        command: "npx",
        args: ["-y", `${ORIGIN}/mcp.tgz`],
        notes: "Adds 6 offline local disk tools for private PDFs, workbooks, BibTeX, and code.",
      },
    ],
    capabilities: {
      tools: { count: MCP_TOOLS.length },
      prompts: { count: MCP_PROMPTS.length },
      resources: { count: MCP_RESOURCES.length },
      resourceTemplates: { count: MCP_RESOURCE_TEMPLATES.length },
    },
    tools: MCP_TOOLS.map((t) => ({ name: t.name, description: t.description })),
    prompts: MCP_PROMPTS.map((p) => ({ name: p.name, description: p.description })),
    resources: MCP_RESOURCES.map((r) => ({ uri: r.uri, name: r.name, mimeType: r.mimeType })),
    resourceTemplates: MCP_RESOURCE_TEMPLATES,
  };
}
