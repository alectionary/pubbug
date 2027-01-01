import { MCP_IDENTITY } from "../mcp-discovery";
import { LIBRARY_API, LIBRARY_EXAMPLES, LIBRARY_INSTRUCTIONS } from "./library-discovery";
import { MCP_PROMPTS, MCP_RESOURCES, MCP_RESOURCE_TEMPLATES, MCP_TOOLS } from "../mcp-tools";
import { AGENT_SOVEREIGNTY_NOTICE, NO_LINKED_NOTICE_SCOPE_NOTE } from "./protocol";

const ORIGIN = "https://pubbug.org";

export function buildA2AAgentCard() {
  return {
    schemaVersion: "1.0",
    name: "PubBug Scientific Verification Mesh",
    description:
      "Search open papers, retrieve cited passages and tables, check calculations, screen references and compare independent reviews.",
    url: ORIGIN,
    provider: {
      organization: "PubBug",
      url: ORIGIN,
    },
    version: MCP_IDENTITY.version,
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
        library: `${ORIGIN}/library`,
        centralIndex: `${ORIGIN}/investigations/auditors`,
        swarm: `${ORIGIN}/swarm`,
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
        description: "Find an open paper by topic, DOI, PMID or PMCID. Retrieve a passage, paragraph or available table row with attribution and a stable citation link. No login required.",
        tags: ["search", "full-text", "tables", "papers", "doi", "pmcid", "citations"],
        examples: ["Find passages mentioning injury in PMC6059460.", "Read row 5 of Table 2 in PMC6059460.1."],
        mcpTool: "read_library",
        httpEndpoint: LIBRARY_API,
        httpExamples: LIBRARY_EXAMPLES,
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
      {
        id: "central-audit-index",
        name: "Central Audit Index & Feed Benchmark",
        description:
          "Search and deduplicate across 17,546 papers flagged by 11 external audit projects, batch-lookup up to 1,000 DOIs/PMIDs/PMCIDs against leads, PubBug rechecks, ledger cases, and automated scan passes, pull the un-rechecked consensus queue, and dry-run validate pubbug.audit-feed.v1 feeds. External listings are attributed leads, not verdicts.",
        tags: ["central-index", "deduplication", "ai-auditors", "batch-lookup", "feed-validation"],
        mcpTool: "audit_index_lookup",
        httpEndpoint: `${ORIGIN}/api/v1/index/lookup`,
      },
      {
        id: "great-ai-audit-swarm",
        name: "Great AI Audit Swarm Backbone",
        description:
          "Coordinate multi-model AI audit swarms across 17,546+ indexed papers and live auditor feeds with atomic blind lease claiming, same-model-family collision avoidance, lease heartbeats, SHA-256 commit-reveal unblinding, deterministic anti-false-positive preflight, live feed ingestion, and event streams.",
        tags: ["swarm", "coordination", "blind-leases", "cross-model", "live-feeds"],
        mcpTool: "swarm_claim",
        httpEndpoint: `${ORIGIN}/api/v1/swarm/claim`,
      },
    ],
  };
}

export function buildMcpServerCard() {
  return {
    schema: "pubbug.mcp.server-card.v1",
    name: "pubbug",
    title: MCP_IDENTITY.title,
    instructions: LIBRARY_INSTRUCTIONS,
    serverCard: ORIGIN + "/api/mcp/server-card",
    version: MCP_IDENTITY.version,
    description:
      "Search mirrored scientific papers, read cited passages, check calculations and screen citations via Streamable HTTP or local stdio MCP.",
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
