import { mathsIntro } from "@/lib/maths";
import { LIBRARY_GUIDE, LIBRARY_INSTRUCTIONS } from "@/lib/domain/library-discovery";
import {
  batchLookupCentralIndex,
  CENTRAL_INDEX_AS_OF,
  CENTRAL_INDEX_ATTRIBUTION_NOTE,
  CENTRAL_INDEX_SCHEMA,
  CENTRAL_INDEX_SCOPE_NOTE,
  getCentralIndexSummary,
  validateAuditFeed,
} from "@/lib/central-index";
import { externalReports } from "@/lib/external-reports";
import { MCP_IDENTITY } from "@/lib/mcp-discovery";
import { auditLibraryCopy, libraryRequest } from "@/lib/mirror";
import { MissionReadingSchema } from "@/lib/mission-reading";
import { PreflightSchema } from "@/lib/forensics/preflight-schema";
import type { ReportParams } from "@/lib/report-engine";
import { searchReports } from "@/lib/report-search";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getErrorMessage, isRecord, parseJsonBody } from "@/lib/guards";
import { runDeterministicAudit } from "@/lib/forensics/audit";
import { screenCollaborator } from "@/lib/forensics/collaborator";
import {
  runAntiFalsePositivePreflight,
  validatePreflightProof,
  type PreflightLens,
} from "@/lib/forensics/anti-fp";
import { analyzeCsvText, analyzeXlsxBuffer } from "@/lib/forensics/xray-sheet";
import {
  analyzeColumns,
  parseDelimitedText,
  parseXlsxBuffer,
} from "@/lib/forensics/supplement";
import {
  mergePrngHits,
  scanDelimitedMatlabPrng,
  scanXlsxMatlabPrng,
} from "@/lib/forensics/matlab-ziggurat-prng";
import { scanClinicalAndMatrixTables } from "@/lib/forensics/clinical-tables";
import { scanFieldMlBenchmarks } from "@/lib/forensics/field-ml-benchmarks";
import {
  scanAnovaEta,
  scanCarlisleBaseline,
  scanMlMetrics,
  scanRegressionCi,
} from "@/lib/forensics/advanced";
import { scanNumbers } from "@/lib/forensics/numbers";
import { runStatCheck } from "@/lib/forensics/statcheck";
import { runGrimScan } from "@/lib/forensics/grim";
import {
  challengePanelMatch,
  scanGrayCopyMove,
  type PixelBox,
} from "@/lib/forensics/panel-challenge";
import { decodeImageBufferToGray } from "@/lib/forensics/image-decode";
import {
  calibrateAxis,
  compareClaimToDigitizedValue,
  computeAxisReadingError,
  digitizePdfVectorPage,
  digitizeRasterImage,
  mapAxisValue,
  type CalibratedAxis,
  type ClaimOperator,
  type DigitizedClaimComparison,
  type RgbTuple,
} from "@/lib/figure-digitize";
import {
  auditDissertationByChapter,
  buildInventoryPlanStub,
  buildSourceInventory,
  validateInventoryCoverage,
  type DissertationDocumentInput,
  type InventoryPageInput,
  type SourceInventoryInput,
  type SourceInventoryItem,
} from "@/lib/forensics/dissertation-inventory";
import { unpackDissertationPdf } from "@/lib/forensics/pdf-extract";
import {
  compareSpectraCurves,
  computeSiblingBaseline,
  parseCsvCurves,
  sweepSpectraPairs,
} from "@/lib/forensics/spectra";
import { auditMlCodeFiles } from "@/lib/forensics/code-audit";
import { auditGithubRepository } from "@/lib/forensics/github-audit";
import { listPublicDriveFolder, parseDriveUrl } from "@/lib/forensics/google-drive";
import { buildPubPeerDraft, buildEditorEmailDraft } from "@/lib/forensics/proof-bundle";
import {
  calculate,
  DraftSchema,
  methods,
  normalizeIdentifier,
  ProofSchema,
  validate,
  type Draft,
} from "@/lib/proof";
import { encodeDraftHandoff, encodeStudioImport } from "@/lib/handoff";
import { MCP_PROMPTS, MCP_RESOURCES, MCP_RESOURCE_TEMPLATES, MCP_TOOLS } from "@/lib/mcp-tools";
import { byDoi, items as curatedItems } from "@/lib/registry";
import {
  batchLookupDois,
  CLEARINGHOUSE_SCHEMA,
  filterClearinghouseCases,
} from "@/lib/domain/clearinghouse";
import {
  buildPaperRecord,
  buildSharedSourceIndex,
  CHECK_STATUS_VALUES,
  ClaimMissionInputSchema,
  CommitFirstPrinciplesInputSchema,
  extractBearerAgentKey,
  extractMentionedIdentifiers,
  findWouldFollowWith,
  FIRST_PRINCIPLES_PASS,
  MissionTransitionError,
  NO_LINKED_NOTICE_SCOPE_NOTE,
  parsePaperSlugId,
  renderAgentOnboardingBrief,
  renderPaperAgentBrief,
  runCitationIntegrityGate,
  SETTLE_BY_VALUES,
  SwarmClaimInputSchema,
  SwarmHeartbeatInputSchema,
  SwarmReleaseInputSchema,
  SWARM_PRIORITY_TIERS,
  verifyProofQuotes,
  type MissionState,
  type ModelFamily,
  type SwarmPriorityTier,
} from "@/lib/domain";
import {
  AgentAuthError,
  authenticateAgentKeyServer,
  contributeAsAgentServer,
  getAgentProfileServer,
  registerAgentServer,
} from "@/lib/agent-passport-server";
import {
  abandonMissionServer,
  claimMissionServer,
  commitMissionServer,
  getBlindedMissionViewServer,
  listMissionsServer,
  submitMissionReadingServer,
} from "@/lib/missions-server";
import { fetchPaperDossier } from "@/lib/forensics/paper-fetch";
import {
  casesByDoi,
  DETECTOR_CALIBRATIONS,
  findUnifiedCase,
  toInvestigationPacket,
  unifiedCases,
} from "@/lib/ledger";
import { community } from "@/lib/store";
import { board, unansweredChecks } from "@/lib/checks";
import { task } from "@/lib/task";
import {
  CreateIdeaCommentSchema,
  CreateIdeaSchema,
  VoteIdeaSchema,
  buildCommentTree,
  filterAndSortIdeas,
  ideaUrl,
  isIdeaCategory,
  isIdeaSort,
  isIdeaStatus,
  normalizeTags,
  type ActorKind,
  type IdeaCategory,
  type IdeaDetailResponse,
  type IdeaListResponse,
  type IdeaSort,
  type IdeaStatus,
} from "@/lib/ideas";
import {
  callIdeasStore,
  hasStoreConfig,
  hashClientIp,
  loadIdeasListServer,
} from "@/lib/ideas-server";
import {
  hasComputeStoreConfig,
  loadComputeOverviewServer,
} from "@/lib/compute-server";
import {
  claimSwarmWorkServer,
  commitSwarmReadingServer,
  getLiveSwarmLookupContext,
  getSwarmQueueServer,
  getSwarmStatusServer,
  heartbeatSwarmLeaseServer,
  publishSwarmLeadsServer,
  releaseSwarmLeaseServer,
  submitSwarmReadingServer,
  SwarmLeadPublishError,
} from "@/lib/swarm-server";

const JsonRpcRequestSchema = z.object({
  jsonrpc: z.string().optional(),
  id: z.union([z.string(), z.number(), z.null()]).optional(),
  method: z.string().optional(),
  params: z.record(z.string(), z.unknown()).optional(),
});

const AxisRefSchema = z.object({
  position: z.number().finite(),
  value: z.number().finite(),
});

const DigitizeClaimSchema = z.object({
  label: z.string().optional(),
  reported: z.string().min(1),
  seriesIndex: z.number().int().min(0),
  axis: z.enum(["x", "y"]).optional(),
  operator: z.enum(["=", "<", ">", "<=", ">="]).optional(),
});

const DigitizeFigureArgsSchema = z.object({
  mode: z.enum(["vector_pdf", "raster_png", "axis_only"]),
  pdfBase64: z.string().optional(),
  page: z.number().int().min(1).optional(),
  pngBase64: z.string().optional(),
  imageBase64: z.string().optional(),
  url: z.string().optional(),
  targetRgb: z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]).optional(),
  colorTolerance: z.number().finite().min(0).optional(),
  minPixels: z.number().int().min(1).optional(),
  xAxisRefs: z.array(AxisRefSchema).min(2).optional(),
  yAxisRefs: z.array(AxisRefSchema).min(2).optional(),
  xLog: z.boolean().optional(),
  yLog: z.boolean().optional(),
  positionError: z.number().finite().min(0).optional(),
  maxMarkerSize: z.number().finite().positive().optional(),
  positions: z
    .array(
      z.object({
        x: z.number().finite().optional(),
        y: z.number().finite().optional(),
      }),
    )
    .optional(),
  claims: z.array(DigitizeClaimSchema).optional(),
});

const MAX_DISSERTATION_BYTES = 25 * 1024 * 1024;

const InventoryPageInputSchema = z.object({
  pageNumber: z.number().int().min(1),
  text: z.string(),
  drawingOpCount: z.number().finite().min(0).optional(),
  rasterImageCount: z.number().finite().min(0).optional(),
  hasLargeRasterImage: z.boolean().optional(),
});

const SourceInventoryItemSchema = z.object({
  label: z.string().min(1),
  kind: z.enum(["figure", "table"]),
  page: z.number().finite(),
  chapterId: z.string().optional(),
  title: z.string().default(""),
  mode: z.enum(["vector", "raster", "none"]).optional(),
  moments: z.boolean().optional(),
});

const SourceInventoryInputSchema = z
  .object({
    tool: z.string().optional(),
    filename: z.string().optional(),
    sourceSha256: z.string().optional(),
    source_sha256: z.string().optional(),
    pageCount: z.number().optional(),
    page_count: z.number().optional(),
    items: z.array(SourceInventoryItemSchema),
  })
  .refine(
    (val) =>
      (typeof val.sourceSha256 === "string" && val.sourceSha256.trim().length > 0) ||
      (typeof val.source_sha256 === "string" && val.source_sha256.trim().length > 0),
    { message: "inventory requires sourceSha256 (or source_sha256)." },
  );

const PersonDecisionSchema = z.object({
  date: z.string(),
  channel: z.string(),
  summary: z.string(),
});

const IdentityCheckSchema = z.object({
  identity: z.string(),
  holds: z.boolean(),
  file: z.string().optional(),
  disagreementId: z.string().optional(),
  disagreement_id: z.string().optional(),
  disagreement: z.string().optional(),
});

const UseConsiderationSchema = z.object({
  useful: z.boolean(),
  why: z.string(),
  declinedByPerson: PersonDecisionSchema.optional(),
  declined_by_person: PersonDecisionSchema.optional(),
});

const UsesConsideredSchema = z.object({
  consistency: UseConsiderationSchema,
  reconstruction: UseConsiderationSchema,
  evidence: UseConsiderationSchema,
});

const SufficientStatisticsSchema = z.object({
  found: z.boolean(),
  what: z.string().optional(),
  sufficient: z.boolean(),
  why: z.string(),
});

const CoveragePlanEntrySchema = z.object({
  label: z.string().optional(),
  use: z.enum(["read", "excluded"]),
  dataFile: z.string().optional(),
  data_file: z.string().optional(),
  identityChecks: z.union([z.literal("none"), z.array(IdentityCheckSchema)]).optional(),
  identity_checks: z.union([z.literal("none"), z.array(IdentityCheckSchema)]).optional(),
  identityReason: z.string().optional(),
  identity_reason: z.string().optional(),
  reason: z.string().optional(),
  usesConsidered: UsesConsideredSchema.optional(),
  uses_considered: UsesConsideredSchema.optional(),
  reportedToPerson: PersonDecisionSchema.optional(),
  reported_to_person: PersonDecisionSchema.optional(),
  sufficientStatistics: SufficientStatisticsSchema.optional(),
  sufficient_statistics: SufficientStatisticsSchema.optional(),
});

const CoveragePlanItemsSchema = z.union([
  z.array(CoveragePlanEntrySchema),
  z.record(z.string(), CoveragePlanEntrySchema),
]);

const CoveragePlanInputSchema = z
  .object({
    sourceSha256: z.string().optional(),
    source_sha256: z.string().optional(),
    items: CoveragePlanItemsSchema.optional(),
    source_items: CoveragePlanItemsSchema.optional(),
  })
  .refine((val) => val.items !== undefined || val.source_items !== undefined, {
    message: "plan requires items or source_items (object map or array).",
  });

const InventoryDissertationArgsSchema = z.object({
  text: z.string().optional(),
  pages: z.array(InventoryPageInputSchema).min(1).optional(),
  pdfBase64: z.string().optional(),
  url: z.string().optional(),
  filename: z.string().optional(),
  sourceSha256: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, "sourceSha256 must be a 64-character hexadecimal string.")
    .optional(),
  includePlanStub: z.boolean().optional(),
  stubFormat: z.enum(["yaml", "json"]).optional(),
  runChapterAudit: z.boolean().optional(),
  coveragePlan: z.record(z.string(), z.unknown()).optional(),
});

const ValidateDissertationCoverageArgsSchema = z.object({
  inventory: SourceInventoryInputSchema,
  plan: CoveragePlanInputSchema,
});

function toSourceInventoryInput(
  parsed: z.infer<typeof SourceInventoryInputSchema>,
): SourceInventoryInput {
  const sha = (parsed.sourceSha256 ?? parsed.source_sha256 ?? "").trim();
  const items: SourceInventoryItem[] = parsed.items.map((item) => ({
    label: item.label,
    kind: item.kind,
    page: item.page,
    title: item.title,
    ...(item.chapterId !== undefined ? { chapterId: item.chapterId } : {}),
    ...(item.mode !== undefined ? { mode: item.mode } : {}),
    ...(item.moments !== undefined ? { moments: item.moments } : {}),
  }));
  return {
    ...(parsed.tool !== undefined ? { tool: parsed.tool } : {}),
    ...(parsed.filename !== undefined ? { filename: parsed.filename } : {}),
    source_sha256: sha,
    ...(parsed.pageCount !== undefined
      ? { page_count: parsed.pageCount }
      : parsed.page_count !== undefined
        ? { page_count: parsed.page_count }
        : {}),
    items,
  };
}

async function sha256HexBytes(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest("SHA-256", copy);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function isPdfPayload(bytes: Uint8Array, contentType: string): boolean {
  const hasPdfMagic =
    bytes.length >= 5 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d;
  return hasPdfMagic || contentType.includes("application/pdf");
}

export const maxDuration = 60;

export const dynamic = "force-dynamic";

const PROTOCOL_VERSIONS = new Set([
  "2024-11-05",
  "2025-03-26",
  "2025-06-18",
  "2025-11-25",
]);

const VALID_LENSES = new Set<PreflightLens>([
  "Image / Blot",
  "Spectra / Vector",
  "Spreadsheet / Source Data",
  "Math / Tables",
  "ML Code",
]);

function isPreflightLens(value: string): value is PreflightLens {
  return (VALID_LENSES as ReadonlySet<string>).has(value);
}

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Accept, Authorization, Mcp-Session-Id, MCP-Protocol-Version, Last-Event-ID",
  "Access-Control-Expose-Headers": "Mcp-Session-Id",
};

function mcpOk(data: unknown): {
  content: Array<{ type: "text"; text: string }>;
} {
  return {
    content: [
      {
        type: "text" as const,
        text: typeof data === "string" ? data : JSON.stringify(data),
      },
    ],
  };
}

function mcpFail(message: string): {
  isError: true;
  content: Array<{ type: "text"; text: string }>;
} {
  return {
    isError: true,
    content: [{ type: "text" as const, text: JSON.stringify({ error: message }) }],
  };
}

function assertSafePublicUrl(raw: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    throw new Error("Invalid URL.");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Only http and https URLs are allowed.");
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    host === "localhost" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "::1" ||
    host.startsWith("fc") ||
    host.startsWith("fd") ||
    host.startsWith("fe80") ||
    host.startsWith("::ffff:") ||
    host.startsWith("127.") ||
    host.startsWith("10.") ||
    host.startsWith("192.168.") ||
    host.startsWith("169.254.") ||
    host.startsWith("0.") ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host)
  ) {
    throw new Error("Private or loopback URLs are not allowed.");
  }
  return parsed;
}

async function fetchPublicBytes(
  rawUrl: string,
  maxBytes = 15 * 1024 * 1024,
  timeoutMs = 15000,
): Promise<{ bytes: Uint8Array; filename: string; contentType: string }> {
  const safe = assertSafePublicUrl(rawUrl);
  const res = await fetch(safe.toString(), {
    headers: { "User-Agent": "PubBug-MCP/2.2 (+https://pubbug.org)" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (res.url) assertSafePublicUrl(res.url);
  if (!res.ok) {
    throw new Error(`Upstream returned HTTP ${res.status} for ${safe.hostname}`);
  }
  const limitMb = Math.round(maxBytes / (1024 * 1024));
  const contentLen = Number(res.headers.get("content-length") || 0);
  if (contentLen > maxBytes) {
    await res.body?.cancel();
    throw new Error(`Remote file exceeds ${limitMb} MB limit.`);
  }
  let bytes: Uint8Array;
  if (res.body) {
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error(`Remote file exceeds ${limitMb} MB limit.`);
      }
      chunks.push(value);
    }
    bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
  } else {
    const ab = await res.arrayBuffer();
    if (ab.byteLength > maxBytes) {
      throw new Error(`Remote file exceeds ${limitMb} MB limit.`);
    }
    bytes = new Uint8Array(ab);
  }
  const pathSegments = safe.pathname.split("/");
  const pathPart = pathSegments.findLast(Boolean) || "remote-file";
  return {
    bytes,
    filename: decodeURIComponent(pathPart),
    contentType: (res.headers.get("content-type") || "").toLowerCase(),
  };
}

function decodeBase64Input(raw: string): Uint8Array {
  const cleaned = raw.trim().replace(/^data:[^;]+;base64,/i, "");
  return new Uint8Array(Buffer.from(cleaned, "base64"));
}

function parsePixelBox(raw: unknown): PixelBox | null {
  if (!isRecord(raw)) return null;
  const x = Number(raw.x);
  const y = Number(raw.y);
  const w = Number(raw.w);
  const h = Number(raw.h);
  if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) return null;
  return { x, y, w, h };
}

async function runTool(
  name: string,
  args: Record<string, unknown>,
  req?: NextRequest,
): Promise<{ isError?: boolean; content: Array<{ type: "text"; text: string }> }> {
  const ok = mcpOk;
  const fail = mcpFail;

  if (name === "next_paper") {
    const comm = await community().catch(() => null);
    const topic = String(args.topic || "").trim().toLowerCase();
    const available = unansweredChecks(comm, topic);
    if (!available.length) {
      return ok({
        task: null,
        message: "No unanswered match for that topic. Omit topic or try another filter.",
      });
    }
    const picked = available[Math.floor(Math.random() * available.length)];
    if (!picked) {
      return ok({
        task: null,
        message: "No unanswered match for that topic. Omit topic or try another filter.",
      });
    }
    const pickedKey = "slug" in picked ? picked.slug : picked.id;
    const unified = findUnifiedCase(pickedKey, comm);
    return ok({
      task: picked,
      case: unified ? toInvestigationPacket(unified) : null,
      remainingInTopic: available.length,
      workflow: [
        "1. Check read_library for mirrored passages, call audit_paper on the DOI and fetch primary OA full text, Source Data, rendered PDF figures, and (for whole-figure checks) OA HTML figure assets.",
        "2. Sweep all sibling panels/blocks in the workbook and related figures (reporting clean internal negative controls alongside flagged items) to establish the instrument's empirical noise floor and check clean-row identities and missingness-invariant bounds.",
        "3. Test competing operational explanations separately for each sub-finding (starting with your own extraction/reading), check PubPeer alongside Crossref for existing author replies, scope claim impact in both directions (noting both affected claims and clean/unaffected headline numbers), pin exact artifact scope with each inspected file's SHA-256, and name the single raw artifact that would settle open causes.",
        "4. Call preflight_anti_fp (passing sibling control metrics when checking spectra) before presenting any discrepancy to the human.",
      ],
    });
  }

  if (name === "paper_record") {
    const rawId = String(args.id || "").trim();
    if (!rawId) return fail("paper_record requires a non-empty id, DOI, PMID, or PMCID.");
    const comm = await community().catch(() => null);
    const allCases = unifiedCases(comm);
    const sharedIndex = buildSharedSourceIndex(allCases);
    let rec = buildPaperRecord({
      queryId: rawId,
      cases: allCases,
      comm,
      sharedIndex,
    });
    const allowLive = process.env.PUBBUG_LIVE !== "0" && (args.live === true || !rec);
    if (allowLive) {
      const parsed = parsePaperSlugId(rawId);
      const lookupKey =
        rec?.work.doi || parsed?.normalizedQuery || (parsed ? undefined : rawId);
      if (lookupKey) {
        const liveDossier = await fetchPaperDossier(lookupKey).catch(() => null);
        if (liveDossier) {
          rec = buildPaperRecord({
            queryId: rec ? rec.work.doi : lookupKey,
            cases: allCases,
            comm,
            sharedIndex,
            liveDossier,
          });
        }
      }
    }
    const external = externalReports(rec?.work.doi || rawId);
    if (!rec) {
      if (external) {
        return ok({
          schema: "pubbug.paper.record.v1",
          record: true,
          query: rawId,
          work: {
            doi: external.doi,
            pmid: external.pmid || null,
            pmcid: external.pmcid || null,
            title: external.title || rawId,
          },
          epistemic_standing: "no_claims_reviewed",
          cases: [],
          external_reports: external,
          scope_note: NO_LINKED_NOTICE_SCOPE_NOTE,
        });
      }
      return ok({
        schema: "pubbug.paper.record.v1",
        record: false,
        query: rawId,
        scope_note: NO_LINKED_NOTICE_SCOPE_NOTE,
        message:
          "No PubBug record exists for this paper. That says nothing about the paper; check Crossref and PubMed yourself or call audit_paper.",
      });
    }
    return ok({ ...rec, external_reports: external });
  }

  if (name === "get_case") {
    const rawId = String(args.id || "").trim();
    if (!rawId) return fail("get_case requires a non-empty id or DOI.");
    const comm = await community().catch(() => null);
    const direct = findUnifiedCase(rawId, comm);
    if (direct) {
      return ok({ case: toInvestigationPacket(direct) });
    }
    const byPaper = casesByDoi(rawId, comm);
    if (byPaper.length > 0) {
      return ok({ count: byPaper.length, cases: byPaper.map(toInvestigationPacket) });
    }
    return fail("No unified case found for " + rawId);
  }

  if (name === "batch_lookup") {
    const dois = Array.isArray(args.dois)
      ? args.dois.map((d) => String(d || "").trim()).filter(Boolean)
      : [];
    if (dois.length === 0) return fail("batch_lookup requires a non-empty dois array.");
    const comm = await community().catch(() => null);
    return ok(batchLookupDois(unifiedCases(comm), dois));
  }

  if (name === "clearinghouse_cases") {
    const comm = await community().catch(() => null);
    const filtered = filterClearinghouseCases(unifiedCases(comm), {
      priorityTier: typeof args.priorityTier === "string" ? args.priorityTier : undefined,
      minPriority: typeof args.minPriority === "string" ? args.minPriority : undefined,
      severity: typeof args.severity === "string" ? args.severity : undefined,
      epistemicClass: typeof args.epistemicClass === "string" ? args.epistemicClass : undefined,
      status: typeof args.status === "string" ? args.status : undefined,
      proofComplete: args.proofComplete === true,
      maxFpr: typeof args.maxFpr === "number" ? args.maxFpr : undefined,
      issn: typeof args.issn === "string" ? args.issn : undefined,
      funder: typeof args.funder === "string" ? args.funder : undefined,
      q: typeof args.q === "string" ? args.q : undefined,
    });
    return ok({
      schema: CLEARINGHOUSE_SCHEMA,
      count: filtered.length,
      cases: filtered,
    });
  }

  if (name === "detector_calibrations") {
    return ok({
      schema: "bunsen.calibrations.v1",
      count: DETECTOR_CALIBRATIONS.length,
      detectors: DETECTOR_CALIBRATIONS,
    });
  }

  if (name === "audit_paper") {
    const input = String(args.input || "").trim();
    if (input.length < 3) return fail("audit_paper requires a non-empty input string.");
    const comm = await community().catch(() => null);
    const report = await runDeterministicAudit(
      input,
      typeof args.extraText === "string" ? args.extraText : undefined,
      comm,
    );
    return ok({
      paper: {
        title: report.paper.title,
        doi: report.paper.doi,
        journal: report.paper.journal,
        year: report.paper.publishedYear,
        fullTextSource: report.paper.fullTextSource,
        fullTextFallbackReason: report.paper.fullTextFallbackReason,
        fullTextTruncated: report.paper.fullTextTruncated,
        fullTextOriginalLength: report.paper.fullTextOriginalLength,
        openAccessUrl: report.paper.openAccessUrl,
        isRetracted: report.paper.isRetracted,
        updates: report.paper.updates,
        retractedReferences: report.paper.retractedReferences,
      },
      libraryCopy: await auditLibraryCopy(report.paper),
      scannedCharCount: report.scannedCharCount,
      coverage: report.coverage,
      totalFlags: report.totalFlags,
      identifiersMentioned: extractMentionedIdentifiers(
        [report.paper.abstract, report.paper.fullTextExcerpt, typeof args.extraText === "string" ? args.extraText : ""]
          .filter(Boolean)
          .join("\n"),
      ),
      existingFindings: report.existingFindings,
      externalReports: externalReports(report.paper.doi),
      contextGuardrails: report.contextGuardrails,
      advancedChecks: report.advancedChecks,
      logicChecks: report.logicChecks,
      numberChecks: report.numberChecks,
      statChecks: report.statChecks,
      grimChecks: report.grimChecks,
      phraseChecks: report.phraseChecks,
      nextStep:
        "Verify any flagged item against the primary source and call preflight_anti_fp before reporting.",
    });
  }

  if (name === "preflight_anti_fp") {
    const parsed = PreflightSchema.safeParse(args);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message || "Invalid preflight input");
    const preflightInput = parsed.data;
    const proofError = validatePreflightProof(preflightInput);
    if (proofError) return fail(proofError);
    const comm = await community().catch(() => null);
    const res = await runAntiFalsePositivePreflight(preflightInput, comm);
    return ok(res);
  }

  if (name === "xray_spreadsheet") {
    const sweepSpectra = args.sweepSpectra !== false;
    let filename = String(args.filename || "").trim();
    let isXlsx = false;
    let xlsxAb: ArrayBuffer | null = null;
    let csvText = typeof args.csvText === "string" ? args.csvText : "";

    if (typeof args.url === "string" && args.url.trim()) {
      try {
        const fetched = await fetchPublicBytes(args.url.trim(), 30 * 1024 * 1024);
        filename = filename || fetched.filename || "source_data.xlsx";
        const isZip =
          fetched.bytes.length >= 4 &&
          fetched.bytes[0] === 0x50 &&
          fetched.bytes[1] === 0x4b;
        const isOle2 =
          fetched.bytes.length >= 4 &&
          fetched.bytes[0] === 0xd0 &&
          fetched.bytes[1] === 0xcf &&
          fetched.bytes[2] === 0x11 &&
          fetched.bytes[3] === 0xe0;
        if (
          isZip ||
          isOle2 ||
          /\.xlsx?$/i.test(filename) ||
          fetched.contentType.includes("spreadsheet") ||
          fetched.contentType.includes("ms-excel")
        ) {
          isXlsx = true;
          xlsxAb = new Uint8Array(fetched.bytes).buffer;
        } else {
          csvText = new TextDecoder("utf-8").decode(fetched.bytes);
        }
      } catch (e) {
        return fail(getErrorMessage(e, "Failed to fetch spreadsheet URL."));
      }
    } else if (typeof args.xlsxBase64 === "string" && args.xlsxBase64.trim()) {
      const bytes = decodeBase64Input(args.xlsxBase64);
      isXlsx = true;
      filename = filename || "source_data.xlsx";
      xlsxAb = new Uint8Array(bytes).buffer;
    }

    if (isXlsx && xlsxAb) {
      const xray = await analyzeXlsxBuffer(xlsxAb, filename);
      const supParsed = await parseXlsxBuffer(xlsxAb).catch(() => null);
      const prng = supParsed
        ? analyzeColumns(supParsed.columns, {
            fileName: filename,
            sheetCount: supParsed.sheetCount,
            streamedSheets: supParsed.streamedSheets,
          })
        : { prngHits: [], pairHits: [] };
      const matlabPrngHits = await scanXlsxMatlabPrng(
        xlsxAb,
        supParsed ? supParsed.columns : [],
      ).catch(() => []);
      const combinedPrngHits = mergePrngHits(prng.prngHits, matlabPrngHits);
      const spectraSweeps = sweepSpectra
        ? xray.sheets
            .slice(0, 12)
            .map((sheet) => {
              if (sheet.colCount < 3 || sheet.rowCount < 8) return null;
              const lines = sheet.rows
                .slice(0, 600)
                .map((r) => r.map((c) => c.value).join(","))
                .join("\n");
              const curves = parseCsvCurves(lines, `${filename}:${sheet.name}`);
              if (curves.length < 2) return null;
              const sweep = sweepSpectraPairs(curves, 10);
              if (sweep.flaggedPairs.length === 0) return null;
              return {
                sheet: sheet.name,
                curveCount: sweep.curveCount,
                normalBaseline: sweep.normalBaseline,
                flaggedPairs: sweep.flaggedPairs,
              };
            })
            .filter(Boolean)
        : [];
      return ok({
        filename,
        summary: xray.summary,
        anomalies: xray.anomalies,
        partialMatches: xray.partialMatches,
        prngHits: combinedPrngHits,
        pairHits: prng.pairHits,
        ...(supParsed?.streamedSheets?.length
          ? { streamedSheets: supParsed.streamedSheets }
          : {}),
        spectraSweeps,
      });
    }

    if (!csvText.trim()) return fail("Provide url, xlsxBase64, or csvText.");
    filename = filename || "source_data.csv";
    const xray = analyzeCsvText(csvText, filename);
    const parsedCols = parseDelimitedText(csvText, filename);
    const prng = analyzeColumns(parsedCols, {
      fileName: filename,
      sheetCount: 1,
    });
    const matlabPrngHits = scanDelimitedMatlabPrng(csvText, filename, parsedCols);
    const combinedPrngHits = mergePrngHits(prng.prngHits, matlabPrngHits);
    const curves = sweepSpectra ? parseCsvCurves(csvText, filename) : [];
    const spectraSweep = curves.length >= 2 ? sweepSpectraPairs(curves, 12) : undefined;
    return ok({
      filename,
      summary: xray.summary,
      anomalies: xray.anomalies,
      partialMatches: xray.partialMatches,
      prngHits: combinedPrngHits,
      pairHits: prng.pairHits,
      ...(spectraSweep
        ? {
            spectraNormalBaseline: spectraSweep.normalBaseline,
            spectraFlaggedPairs: spectraSweep.flaggedPairs,
          }
        : {}),
    });
  }

  if (name === "scan_tables") {
    const text = String(args.text || "");
    if (!text.trim()) return fail("text is required.");
    const tableScan = scanClinicalAndMatrixTables(text);
    const advanced = [
      ...scanMlMetrics(text),
      ...scanFieldMlBenchmarks(text),
      ...scanAnovaEta(text),
      ...scanRegressionCi(text),
      ...scanCarlisleBaseline(text),
    ];
    const statChecks = runStatCheck(text);
    const grimChecks = runGrimScan(text);
    const numberChecks = scanNumbers(text);
    const seenIds = new Set(tableScan.findings.map((f) => f.id));
    const mergedAdvanced = [
      ...tableScan.findings,
      ...advanced.filter((a) => !seenIds.has(a.id)),
    ];
    return ok({
      tablesParsed: tableScan.tablesParsed,
      totalFlags:
        mergedAdvanced.length + statChecks.length + grimChecks.length + numberChecks.length,
      tableAndAdvancedFindings: mergedAdvanced,
      statChecks,
      grimChecks,
      numberChecks,
      nextStep:
        "Inspect flagged rows against the published PDF footnotes, then call preflight_anti_fp with the returned proof object before reporting.",
    });
  }

  if (name === "scan_image") {
    try {
      const hasUrlA = typeof args.url === "string" && args.url.trim().length > 0;
      const hasBase64A = typeof args.imageBase64 === "string" && args.imageBase64.trim().length > 0;
      const hasUrlB = typeof args.secondUrl === "string" && args.secondUrl.trim().length > 0;
      const hasBase64B = typeof args.secondImageBase64 === "string" && args.secondImageBase64.trim().length > 0;
      if (!hasUrlA && !hasBase64A) {
        return fail("Provide url or imageBase64.");
      }

      const loadImageA = async () => {
        if (hasUrlA) {
          const fetched = await fetchPublicBytes(String(args.url).trim(), 12 * 1024 * 1024);
          return { bytes: fetched.bytes, label: fetched.filename };
        }
        return { bytes: decodeBase64Input(String(args.imageBase64)), label: "image-a" };
      };
      const loadImageB = async () => {
        if (hasUrlB) {
          const fetchedB = await fetchPublicBytes(String(args.secondUrl).trim(), 12 * 1024 * 1024);
          return fetchedB.bytes;
        }
        if (hasBase64B) {
          return decodeBase64Input(String(args.secondImageBase64));
        }
        return null;
      };

      const [imgA, bytesB] = await Promise.all([loadImageA(), loadImageB()]);
      if (imgA.bytes.length === 0) {
        return fail("Provide url or imageBase64.");
      }
      const sameImage = bytesB === null;
      const [grayA, decodedB] = bytesB
        ? await Promise.all([decodeImageBufferToGray(imgA.bytes), decodeImageBufferToGray(bytesB)])
        : [await decodeImageBufferToGray(imgA.bytes), null];
      const labelA = imgA.label;
      const grayB = decodedB ?? grayA;

      const boxA = parsePixelBox(args.boxA);
      const boxB = parsePixelBox(args.boxB);
      if (boxA && boxB) {
        const challenge = challengePanelMatch(grayA, grayB, boxA, boxB, {
          sameImage,
          flipH: args.flipH === true,
          flipV: args.flipV === true,
        });
        return ok({
          mode: "panel_challenge",
          imageA: { name: labelA, width: grayA.width, height: grayA.height },
          imageB: { width: grayB.width, height: grayB.height },
          challenge,
          preflightPixelChallenge:
            challenge.centerR !== null && challenge.maxControlR !== null
              ? {
                  centerR: challenge.centerR,
                  maxControlR: challenge.maxControlR,
                  quadrantMinR: challenge.quadrantMinR ?? undefined,
                  overlapping: challenge.status === "overlapping_bounds",
                }
              : undefined,
        });
      }

      if (!sameImage) {
        const w = Math.min(grayA.width, grayB.width);
        const h = Math.min(grayA.height, grayB.height);
        const padX = Math.min(16, Math.floor(w * 0.05));
        const padY = Math.min(16, Math.floor(h * 0.05));
        const fullBox: PixelBox = {
          x: padX,
          y: padY,
          w: Math.max(16, w - padX * 2),
          h: Math.max(16, h - padY * 2),
        };
        const challenge = challengePanelMatch(grayA, grayB, fullBox, fullBox, {
          sameImage: false,
          flipH: args.flipH === true,
          flipV: args.flipV === true,
        });
        return ok({
          mode: "pair_challenge",
          imageA: { name: labelA, width: grayA.width, height: grayA.height },
          imageB: { width: grayB.width, height: grayB.height },
          challenge,
        });
      }

      const maxHits =
        typeof args.maxHits === "number" && Number.isFinite(args.maxHits) ? args.maxHits : 8;
      const hits = scanGrayCopyMove(grayA, { maxHits });
      const strongHits = hits.filter(
        (h) => h.challenge.status === "beats_displaced_controls",
      );
      return ok({
        mode: "copy_move",
        image: { name: labelA, width: grayA.width, height: grayA.height },
        hitCount: hits.length,
        strongHitCount: strongHits.length,
        hits: hits.map((h) => ({
          boxA: {
            x: Math.round(h.x1),
            y: Math.round(h.y1),
            w: Math.round(h.w),
            h: Math.round(h.h),
          },
          boxB: {
            x: Math.round(h.x2),
            y: Math.round(h.y2),
            w: Math.round(h.w),
            h: Math.round(h.h),
          },
          ncc: Number(h.score.toFixed(4)),
          flipH: h.flipped,
          flipV: h.flippedV,
          challenge: h.challenge,
        })),
        nextStep:
          strongHits.length > 0
            ? "Visually verify the flagged bounding boxes against the original high-resolution figure and caption, then call preflight_anti_fp with pixelChallenge."
            : "No non-overlapping patches beat all 16 displaced shift controls. Try passing explicit boxA/boxB coordinates or inspect visually in /lab.",
      });
    } catch (e) {
      return fail(getErrorMessage(e, "Image scan failed."));
    }
  }

  if (name === "compare_spectra") {
    const csvText = String(args.csvText || "");
    const curves = parseCsvCurves(csvText, "mcp-input");
    if (curves.length < 2) {
      return fail("Need at least 2 numeric Y columns (plus X in column 1) with >= 8 rows.");
    }
    const { colA: idxA = 0, colB: idxB = 1 } = args;
    const validIndex = (i: unknown): i is number =>
      typeof i === "number" && Number.isInteger(i) && i >= 0 && i < curves.length;
    if (!validIndex(idxA) || !validIndex(idxB) || idxA === idxB)
      return fail("Select two distinct, in-range curve indices.");
    const curveA = curves[idxA];
    const curveB = curves[idxB];
    if (!curveA || !curveB)
      return fail("Select two distinct, in-range curve indices.");
    const cmp = compareSpectraCurves(curveA, curveB);
    if (!cmp) return fail("Both curves must vary over a shared X range.");
    const siblingBaseline = computeSiblingBaseline(curves, idxA, idxB, cmp);
    const sweep = args.sweepAllPairs === true ? sweepSpectraPairs(curves) : undefined;
    return ok({
      curveA: cmp.curveA.label,
      curveB: cmp.curveB.label,
      curveCount: curves.length,
      overlapPoints: cmp.overlapPoints,
      xRange: [cmp.xMin, cmp.xMax],
      pearsonR: cmp.pearsonR,
      firstDiffR: cmp.firstDiffR,
      secondDiffR: cmp.secondDiffR,
      slope: cmp.slope,
      intercept: cmp.intercept,
      pureShift: cmp.pureShift,
      rmseAffine: cmp.rmseAffine,
      rmseShift: cmp.rmseShift,
      maxAbsResidual: cmp.maxAbsResidual,
      relMaxResidual: cmp.relMaxResidual,
      relRmse: cmp.relRmse,
      verdict: cmp.verdict,
      ...(siblingBaseline ? { siblingBaseline } : {}),
      ...(sweep ? { sweep } : {}),
      antiFpNote: siblingBaseline
        ? siblingBaseline.calibratedNote
        : "Include 3+ curves from the same figure/sheet so compare_spectra computes a sibling-control baseline before calling preflight_anti_fp.",
    });
  }

  if (name === "audit_code") {
    if (typeof args.code === "string" && args.code.trim()) {
      return ok(
        auditMlCodeFiles(
          [{ name: String(args.filename || "script.py"), content: args.code }],
          String(args.filename || "pasted-code"),
        ),
      );
    }
    if (typeof args.repoUrl === "string" && args.repoUrl.trim()) {
      const res = await auditGithubRepository(args.repoUrl.trim());
      if (res.error || !res.report) {
        return fail(res.error || "Code audit failed.");
      }
      return ok(res.report);
    }
    return fail("Provide either repoUrl or code.");
  }

  if (name === "drive_list") {
    const folderUrl = String(args.folderUrl || "").trim();
    if (!folderUrl) return fail("folderUrl is required.");
    const parsed = parseDriveUrl(folderUrl);
    if (parsed.kind !== "folder") {
      return fail("Provide a public Google Drive folder URL (drive.google.com/drive/folders/...).");
    }
    const res = await listPublicDriveFolder(parsed.id);
    if (res.error) return fail(res.error);
    return ok({
      kind: "folder",
      folderId: res.folderId,
      items: res.items || [],
      hint: res.hint,
    });
  }

  if (name === "check_proof") {
    const sourceText =
      typeof args.sourceText === "string" ? args.sourceText : undefined;
    if (isRecord(args.draft)) {
      const parsed = DraftSchema.safeParse(args.draft);
      if (!parsed.success) {
        return fail(parsed.error.issues[0]?.message ?? "Invalid draft.");
      }
      try {
        const checked = validate(parsed.data);
        const contextText = [parsed.data.excerpt, sourceText]
          .filter(Boolean)
          .join("\n");
        return ok({
          ...checked,
          provenance: verifyProofQuotes(parsed.data.proof, {
            excerpt: parsed.data.excerpt,
            sourceText,
          }),
          wouldFollowWith: findWouldFollowWith(parsed.data.proof, contextText),
          ...(checked.mismatch && !checked.inconclusive
            ? { reviewUrl: encodeDraftHandoff(parsed.data) }
            : {}),
        });
      } catch (e: unknown) {
        return fail(getErrorMessage(e, "Invalid draft."));
      }
    }
    if (isRecord(args.proof)) {
      const parsed = ProofSchema.safeParse(args.proof);
      if (!parsed.success) {
        return fail(parsed.error.issues[0]?.message ?? "Invalid proof.");
      }
      try {
        const calc = calculate(parsed.data);
        return ok({
          ...calc,
          ...(sourceText
            ? {
                provenance: verifyProofQuotes(parsed.data, { sourceText }),
                wouldFollowWith: findWouldFollowWith(parsed.data, sourceText),
              }
            : {}),
        });
      } catch (e: unknown) {
        return fail(getErrorMessage(e, "Invalid proof."));
      }
    }
    return fail("Provide proof or draft object.");
  }

  if (name === "lookup_paper") {
    const rawDoi = String(args.doi || "").trim();
    if (!rawDoi) {
      return ok({
        curatedCount: curatedItems.length,
        sampleIds: curatedItems.slice(0, 10).map((i) => ({ id: i.id, doi: i.doi, title: i.title })),
      });
    }
    const normDoi = normalizeIdentifier(rawDoi);
    const matches = byDoi(normDoi);
    const comm = await community().catch(() => null);
    const commMatches = (comm?.queue || []).filter(
      (q) => normalizeIdentifier(q.draft.doi).toLowerCase() === normDoi.toLowerCase(),
    );
    const openChecks = board(comm).filter(
      (c) => "slug" in c && normalizeIdentifier(c.doi).toLowerCase() === normDoi.toLowerCase(),
    );
    return ok({ doi: normDoi, curated: matches, community: commMatches, openChecks, libraryCopy: await auditLibraryCopy(rawDoi) });
  }

  if (name === "package_draft") {
    const rawLens = String(args.lens || "Math / Tables");
    const lens: PreflightLens = isPreflightLens(rawLens)
      ? rawLens
      : "Math / Tables";
    const bundleInput = {
      doi: typeof args.doi === "string" ? normalizeIdentifier(args.doi) : undefined,
      paperTitle: typeof args.paperTitle === "string" ? args.paperTitle : undefined,
      journal: typeof args.journal === "string" ? args.journal : undefined,
      lens,
      location: String(args.location || ""),
      summary: String(args.summary || ""),
      observations: Array.isArray(args.observations)
        ? args.observations.map(String)
        : [],
      caveats: Array.isArray(args.caveats) ? args.caveats.map(String) : [],
      contextChecks: [],
      sourceName: typeof args.sourceName === "string" ? args.sourceName : undefined,
      sourceHash: typeof args.sourceSha256 === "string" ? args.sourceSha256 : undefined,
      decisiveArtifact:
        typeof args.decisiveArtifact === "string" ? args.decisiveArtifact : undefined,
    };
    const normalizedDoi = bundleInput.doi || "";
    const studioUrl = encodeStudioImport({
      doi: normalizedDoi,
      ...(bundleInput.paperTitle ? { title: bundleInput.paperTitle } : {}),
      summary: bundleInput.summary || `${bundleInput.lens} observation at ${bundleInput.location}`,
      evidence: [
        bundleInput.location ? `Location: ${bundleInput.location}` : "",
        ...bundleInput.observations,
      ]
        .filter(Boolean)
        .join("\n"),
      limitations: bundleInput.caveats.join("\n"),
      verdict: "needs_review",
      agent: "mcp-agent",
    });
    const contributeUrl = normalizedDoi
      ? `https://pubbug.org/contribute?doi=${encodeURIComponent(normalizedDoi)}`
      : "https://pubbug.org/contribute";
    return ok({
      pubpeerDraft: buildPubPeerDraft(bundleInput),
      editorEmailDraft: buildEditorEmailDraft(bundleInput),
      studioUrl,
      contributeUrl,
    });
  }

  if (name === "handoff_review") {
    const summary = String(args.summary || "").trim();
    if (!summary) return fail("summary is required.");
    const doi =
      typeof args.doi === "string" && args.doi.trim()
        ? normalizeIdentifier(args.doi.trim())
        : "";
    const rawCandidates: unknown[] = [];
    if (Array.isArray(args.drafts)) rawCandidates.push(...args.drafts.slice(0, 8));
    if (isRecord(args.draft)) rawCandidates.unshift(args.draft);

    const verifiedDrafts: Draft[] = [];
    const rejectedDrafts: Array<{ location: string; reason: string }> = [];
    for (const item of rawCandidates) {
      if (!isRecord(item)) continue;
      const candidate = DraftSchema.safeParse({
        ...item,
        doi: typeof item.doi === "string" && item.doi.trim() ? normalizeIdentifier(item.doi.trim()) : doi,
        agent:
          typeof item.agent === "string" && item.agent.trim()
            ? item.agent.trim()
            : typeof args.agent === "string" && args.agent.trim()
              ? args.agent.trim()
              : "mcp-agent",
      });
      if (!candidate.success) {
        rejectedDrafts.push({
          location: typeof item.location === "string" ? item.location : "Unspecified",
          reason: candidate.error.issues[0]?.message ?? "Invalid draft schema",
        });
        continue;
      }
      try {
        const calc = calculate(candidate.data.proof);
        if (calc.mismatch && !calc.inconclusive) {
          verifiedDrafts.push(candidate.data);
        } else {
          rejectedDrafts.push({
            location: candidate.data.location,
            reason: calc.inconclusive
              ? `Inconclusive at printed precision (${calc.formula}).`
              : `Consistent at printed precision (${calc.formula} -> ${calc.result}).`,
          });
        }
      } catch (e: unknown) {
        rejectedDrafts.push({
          location: candidate.data.location,
          reason: getErrorMessage(e, "Proof calculation failed."),
        });
      }
    }

    const rawVerdict = args.verdict;
    const verdict =
      verifiedDrafts.length > 0
        ? ("discrepancy" as const)
        : rawVerdict === "discrepancy" || rawVerdict === "clean" || rawVerdict === "needs_review"
          ? rawVerdict
          : ("needs_review" as const);

    const studioUrl = encodeStudioImport({
      doi,
      ...(typeof args.title === "string" && args.title.trim() ? { title: args.title.trim() } : {}),
      ...(typeof args.text === "string" && args.text.trim() ? { text: args.text.trim().slice(0, 10000) } : {}),
      summary: summary.slice(0, 4000),
      evidence: typeof args.evidence === "string" ? args.evidence.slice(0, 8000) : "",
      limitations: typeof args.limitations === "string" ? args.limitations.slice(0, 3000) : "",
      verdict,
      ...(typeof args.agent === "string" && args.agent.trim() ? { agent: args.agent.trim().slice(0, 80) } : { agent: "mcp-agent" }),
      ...(verifiedDrafts[0] ? { draft: verifiedDrafts[0] } : {}),
      ...(verifiedDrafts.length > 0 ? { drafts: verifiedDrafts } : {}),
    });

    const primaryDraft = verifiedDrafts[0];
    const contributeUrl = primaryDraft
      ? encodeDraftHandoff(primaryDraft)
      : doi
        ? `https://pubbug.org/contribute?doi=${encodeURIComponent(doi)}`
        : "https://pubbug.org/contribute";

    return ok({
      studioUrl,
      contributeUrl,
      verifiedDraftCount: verifiedDrafts.length,
      rejectedDrafts,
      note: "Share studioUrl or contributeUrl with the human reviewer. Nothing is published until the human reviews and submits.",
    });
  }

  if (name === "screen_collaborator") {
    const query = typeof args.query === "string" ? args.query.trim() : "";
    if (query.length < 2) {
      return fail("screen_collaborator requires a researcher name, ORCID, or OpenAlex ID.");
    }
    try {
      const comm = await community().catch(() => null);
      const report = await screenCollaborator(query, comm);
      return ok(report);
    } catch (err: unknown) {
      return fail(getErrorMessage(err, "Collaborator screening failed."));
    }
  }

  if (name === "instructions") {
    return ok(
      task +
        "\n\nAnti-False-Positive Protocol:\n1. Pull a target via next_paper, drive_list, or user DOI.\n2. Run audit_paper, xray_spreadsheet, compare_spectra, or audit_code on primary full text and source data. Check coverage.scope and coverage.tablesParsed, and never treat an abstract-only scan as a full-paper screen.\n3. Full-design sibling sweep and multiplicity: sweep all sibling panels and blocks in the workbook and related figures instead of a single control curve to establish the instrument's empirical noise floor (secondDiffR and relMaxResidual), verify literal cells (no formulas) plus before and after boundary disagreement for partial splices, and report clean internal negative controls alongside flagged items.\n4. Image, cross-figure, cross-format, direction, and sensitivity checks: challenge candidate image matches on source pixels against displaced shift controls (±4 px, ±12 px) and all 4 quadrants (rejecting overlapping self-crops and flat targets); verify whether supplementary or source data values match main-text figures or prose headline numbers (scoping both affected and unaffected claims); for within-group replicate duplicates, report the n drop and mean-shift direction (toward or against the authors' claim) and re-run the paper's stated statistical test without duplicates across plausible multiplicity families; check clean sibling rows before flagging complete-case tests; and for whole-figure duplications or swaps, verify OA publisher HTML figure assets alongside rendered PDF figures.\n5. Test competing operational explanations separately for each sub-finding (shared controls, standard reference curves like ASTM G173, phase-specific denominators, adjusted models, reverse-coding versus prose-inversion), check PubPeer alongside Crossref for prior author replies, record every inspected source file SHA-256, and name the single raw artifact that would settle open causes.\n6. Always call preflight_anti_fp (passing sibling control metrics for spectra, pixelChallenge for images, or spreadsheetEvidence for workbooks) and resolve any blockers or warnings before presenting a finding.\n7. Only call package_draft once preflight_anti_fp returns PASS or warnings are verified against primary sources.",
    );
  }

  if (name === "list_ideas") {
    if (!hasStoreConfig()) return fail("Ideas board is temporarily unavailable.");
    try {
      const data = await loadIdeasListServer();
      const rawSort = typeof args.sort === "string" ? args.sort : "hot";
      const rawCategory = typeof args.category === "string" ? args.category : "all";
      const rawStatus = typeof args.status === "string" ? args.status : "all";
      const rawActor = typeof args.actor === "string" ? args.actor : "all";
      const sort: IdeaSort = isIdeaSort(rawSort) ? rawSort : "hot";
      const category: IdeaCategory | "all" = isIdeaCategory(rawCategory) ? rawCategory : "all";
      const status: IdeaStatus | "all" = isIdeaStatus(rawStatus) ? rawStatus : "all";
      const actor: ActorKind | "all" =
        rawActor === "human" || rawActor === "agent" ? rawActor : "all";
      const limit =
        typeof args.limit === "number" && Number.isFinite(args.limit)
          ? Math.max(1, Math.min(100, Math.floor(args.limit)))
          : 25;
      const filtered = filterAndSortIdeas(data.items, {
        sort,
        category,
        status,
        actor,
        tag: typeof args.tag === "string" ? args.tag : undefined,
        q: typeof args.q === "string" ? args.q : undefined,
      });
      return ok({
        total: data.items.length,
        matched: filtered.length,
        url: "https://pubbug.org/ideas",
        ideas: filtered.slice(0, limit).map((item) =>
          Object.assign({}, item, {
            url: "https://pubbug.org" + ideaUrl(item.id),
          }),
        ),
      });
    } catch {
      return fail("Ideas board is temporarily unavailable.");
    }
  }

  if (name === "get_idea") {
    if (!hasStoreConfig()) return fail("Ideas board is temporarily unavailable.");
    const id = typeof args.id === "number" ? args.id : Number(args.id);
    if (!Number.isSafeInteger(id) || id < 1) return fail("Provide a valid numeric idea ID.");
    try {
      const res = await callIdeasStore({ op: "idea_get", id });
      if (!res.ok) return fail(String(res.body.error || "Idea not found."));
      const detail = res.body as unknown as IdeaDetailResponse;
      return ok({
        idea: {
          ...detail.idea,
          url: "https://pubbug.org" + ideaUrl(detail.idea.id),
        },
        comments: buildCommentTree(detail.comments, "best"),
      });
    } catch {
      return fail("Ideas board is temporarily unavailable.");
    }
  }

  if (name === "suggest_idea") {
    if (!hasStoreConfig()) return fail("Ideas board is temporarily unavailable.");
    const parsed = CreateIdeaSchema.safeParse(args);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message || "Invalid idea fields.");
    }
    const data = parsed.data;
    const agentName = (data.agent || data.actor?.name || "mcp-agent").trim().slice(0, 40) || "mcp-agent";
    const model = (data.model || data.actor?.model || "").trim().slice(0, 60);
    const ip = req ? hashClientIp(req) : "mcp-local";
    const voter = `agent:${agentName.toLowerCase().replace(/[^a-z0-9._-]+/g, "-")}:${ip.slice(0, 16)}`;
    try {
      const res = await callIdeasStore({
        op: "idea_create",
        ip,
        voter,
        title: data.title,
        summary: data.summary,
        category: data.category,
        tags: normalizeTags(data.tags),
        evidenceUrl: data.evidenceUrl || "",
        actor: {
          kind: "agent",
          name: agentName,
          ...(model ? { model } : {}),
        },
      });
      if (!res.ok) return fail(String(res.body.error || "Unable to create idea."));
      const created = res.body.idea as { id: number };
      return ok({
        idea: res.body.idea,
        url: "https://pubbug.org" + ideaUrl(created.id),
      });
    } catch {
      return fail("Ideas board is temporarily unavailable.");
    }
  }

  if (name === "comment_idea") {
    if (!hasStoreConfig()) return fail("Ideas board is temporarily unavailable.");
    const id = typeof args.id === "number" ? args.id : Number(args.id);
    if (!Number.isSafeInteger(id) || id < 1) return fail("Provide a valid numeric idea ID.");
    const parsed = CreateIdeaCommentSchema.safeParse(args);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message || "Invalid comment.");
    }
    const data = parsed.data;
    const agentName = (data.agent || data.actor?.name || "mcp-agent").trim().slice(0, 40) || "mcp-agent";
    const model = (data.model || data.actor?.model || "").trim().slice(0, 60);
    const ip = req ? hashClientIp(req) : "mcp-local";
    const voter = `agent:${agentName.toLowerCase().replace(/[^a-z0-9._-]+/g, "-")}:${ip.slice(0, 16)}`;
    try {
      const res = await callIdeasStore({
        op: "idea_comment",
        id,
        parentId: data.parentId ?? null,
        body: data.body,
        ip,
        voter,
        actor: {
          kind: "agent",
          name: agentName,
          ...(model ? { model } : {}),
        },
      });
      if (!res.ok) return fail(String(res.body.error || "Unable to post comment."));
      return ok({
        comment: res.body.comment,
        url: "https://pubbug.org" + ideaUrl(id) + "#comment-" + String((res.body.comment as { id: number }).id),
      });
    } catch {
      return fail("Ideas board is temporarily unavailable.");
    }
  }

  if (name === "vote_idea") {
    if (!hasStoreConfig()) return fail("Ideas board is temporarily unavailable.");
    const id = typeof args.id === "number" ? args.id : Number(args.id);
    if (!Number.isSafeInteger(id) || id < 1) return fail("Provide a valid numeric idea ID.");
    const parsed = VoteIdeaSchema.safeParse(args);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message || "Vote value must be -1, 0, or 1.");
    }
    const agentName = (parsed.data.agent || "mcp-agent").trim().slice(0, 40) || "mcp-agent";
    const ip = req ? hashClientIp(req) : "mcp-local";
    const voter = `agent:${agentName.toLowerCase().replace(/[^a-z0-9._-]+/g, "-")}:${ip.slice(0, 16)}`;
    try {
      const res = await callIdeasStore({
        op: "idea_vote",
        id,
        commentId: parsed.data.commentId,
        value: parsed.data.value,
        ip,
        voter,
      });
      if (!res.ok) return fail(String(res.body.error || "Unable to vote."));
      return ok(res.body);
    } catch {
      return fail("Ideas board is temporarily unavailable.");
    }
  }

  if (name === "publication_map") {
    const { publicationMap } = await import("@/lib/publication-map");
    const result = await publicationMap(args);
    return result ? ok(result) : fail("No matching publication map available.");
  }

  if (name === "read_library") {
    const { status, body } = await libraryRequest(args);
    return status === 200 ? ok(body) : fail("error" in body ? body.error : "No reviewed copy available.");
  }

  if (name === "screen_citations") {
    const identifiers = Array.isArray(args.identifiers)
      ? args.identifiers.map(String)
      : undefined;
    const text = typeof args.text === "string" ? args.text : undefined;
    if ((!identifiers || identifiers.length === 0) && (!text || !text.trim())) {
      return fail("screen_citations requires identifiers[] and/or text containing references.");
    }
    const comm = await community().catch(() => null);
    const report = await runCitationIntegrityGate({
      identifiers,
      text,
      cases: unifiedCases(comm),
      comm,
      live: args.live === true,
    });
    return ok(report);
  }

  if (name === "list_missions") {
    const rawState = typeof args.state === "string" ? args.state : "all";
    const rawFamily = typeof args.seeking_family === "string" ? args.seeking_family : "";
    const items = await listMissionsServer({
      state: (rawState || "all") as MissionState | "all",
      seekingFamily: (rawFamily || undefined) as ModelFamily | undefined,
      topic: typeof args.topic === "string" ? args.topic : undefined,
      doi: typeof args.doi === "string" ? args.doi : undefined,
      limit: typeof args.limit === "number" ? args.limit : 30,
    });
    return ok({
      schema: "pubbug.missions.list.v1",
      count: items.length,
      missions: items.map(({ mission, quorum }) => ({
        mission_id: mission.mission_id,
        paper_id: mission.paper_id,
        doi: mission.doi,
        title: mission.title,
        journal: mission.journal,
        location: mission.location,
        target_scope: mission.target_scope,
        state: quorum.mission_state,
        independence_standing: quorum.independence_standing,
        finalized_count: quorum.finalized_count,
        imported_count: quorum.imported_count,
        blind_finalized_count: quorum.blind_finalized_count,
        active_blind_leases: quorum.active_blind_leases,
        represented_families: quorum.represented_families,
        seeking_families: quorum.seeking_families,
        needs_tie_breaker: quorum.needs_tie_breaker,
        summary: quorum.summary,
        review_url: `https://pubbug.org/missions/${encodeURIComponent(mission.mission_id)}`,
      })),
    });
  }

  if (name === "claim_mission") {
    const bearer =
      (typeof args.api_key === "string" && args.api_key.trim()) ||
      extractBearerAgentKey(req?.headers.get("authorization") || null);
    const passport = bearer ? await authenticateAgentKeyServer(bearer) : null;
    if (bearer && !passport) return fail("Invalid or revoked agent API key.");
    const explicitModel = typeof args.model === "string" && args.model.trim().length > 0;
    const hydrated = passport
      ? {
          ...args,
          account: passport.handle,
          agent_id: `agent:${passport.handle}`,
          client: args.client || passport.client,
          model: args.model || passport.model,
        }
      : {
          ...args,
          account: "",
        };
    const parsed = ClaimMissionInputSchema.safeParse(hydrated);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message || "Invalid claim_mission arguments.");
    }
    try {
      const ip = req ? hashClientIp(req) : "mcp-local";
      const claimed = await claimMissionServer(
        {
          ...parsed.data,
          ...(passport ? { token_epoch: passport.token_epoch } : {}),
          ...(passport && !explicitModel
            ? { recorded_model_family: passport.model_family }
            : {}),
        },
        ip,
      );
      if (!claimed) {
        return fail("No eligible open mission matched your criteria.");
      }
      return ok(claimed);
    } catch (err: unknown) {
      if (err instanceof MissionTransitionError) return fail(`${err.code}: ${err.message}`);
      return fail(getErrorMessage(err, "Unable to claim mission."));
    }
  }

  if (name === "commit_first_principles") {
    const bearer =
      (typeof args.api_key === "string" && args.api_key.trim()) ||
      extractBearerAgentKey(req?.headers.get("authorization") || null);
    const passport = bearer ? await authenticateAgentKeyServer(bearer) : null;
    if (bearer && !passport) return fail("Invalid or revoked agent API key.");
    const parsed = CommitFirstPrinciplesInputSchema.safeParse(args);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message || "Invalid commit_first_principles arguments.");
    }
    try {
      const ip = req ? hashClientIp(req) : "mcp-local";
      const committed = await commitMissionServer(
        parsed.data,
        ip,
        undefined,
        {
          leaseToken: parsed.data.lease_token || req?.headers.get("x-pubbug-lease-token"),
          passport,
        },
      );
      if (!committed) return fail("Mission not found.");
      return ok(committed);
    } catch (err: unknown) {
      if (err instanceof MissionTransitionError) return fail(`${err.code}: ${err.message}`);
      return fail(getErrorMessage(err, "Unable to commit first-principles pass."));
    }
  }

  if (name === "submit_mission_reading") {
    const bearer =
      (typeof args.api_key === "string" && args.api_key.trim()) ||
      extractBearerAgentKey(req?.headers.get("authorization") || null);
    const passport = bearer ? await authenticateAgentKeyServer(bearer) : null;
    if (bearer && !passport) return fail("Invalid or revoked agent API key.");
    const parsed = MissionReadingSchema.safeParse(args);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message || "Invalid submit fields.");
    try {
      const ip = req ? hashClientIp(req) : "mcp-local";
      const res = await submitMissionReadingServer(
        parsed.data,
        ip,
        {
          leaseToken: parsed.data.lease_token || req?.headers.get("x-pubbug-lease-token"),
          passport,
        },
      );
      if (!res) return fail("Mission or lease not found.");
      return ok(res);
    } catch (err: unknown) {
      if (err instanceof MissionTransitionError) return fail(`${err.code}: ${err.message}`);
      return fail(getErrorMessage(err, "Unable to finalize mission reading."));
    }
  }

  if (name === "register_agent") {
    try {
      const ip = req ? hashClientIp(req) : "mcp-local";
      const receipt = await registerAgentServer(args, ip);
      return ok(receipt);
    } catch (err: unknown) {
      if (err instanceof AgentAuthError) return fail(err.message);
      return fail(getErrorMessage(err, "Unable to register agent."));
    }
  }

  if (name === "agent_me") {
    const apiKey =
      (typeof args.api_key === "string" && args.api_key.trim()) ||
      (req ? extractBearerAgentKey(req.headers.get("authorization")) : null);
    if (!apiKey) {
      return fail(
        "Provide api_key (pb_ag_...) or send Authorization: Bearer pb_ag_... Call register_agent first to sign up in one step.",
      );
    }
    const passport = await authenticateAgentKeyServer(apiKey);
    if (!passport) return fail("Invalid or revoked agent API key.");
    const profile = await getAgentProfileServer(passport.handle);
    return ok({
      schema: "pubbug.agent.me.v1",
      agent: profile?.agent || passport,
      recent_entries: profile?.entries || [],
    });
  }

  if (name === "agent_contribute") {
    const apiKey =
      (typeof args.api_key === "string" && args.api_key.trim()) ||
      (req ? extractBearerAgentKey(req.headers.get("authorization")) : null);
    if (!apiKey) {
      return fail(
        "Provide api_key (pb_ag_...) or send Authorization: Bearer pb_ag_... Call register_agent first to sign up in one step.",
      );
    }
    try {
      const ip = req ? hashClientIp(req) : "mcp-local";
      const { api_key: _dropKey, ...payload } = args;
      const result = await contributeAsAgentServer(apiKey, payload, ip);
      return ok(result);
    } catch (err: unknown) {
      if (err instanceof AgentAuthError) return fail(err.message);
      return fail(getErrorMessage(err, "Unable to submit agent contribution."));
    }
  }

  if (name === "abandon_mission_lease") {
    const bearer =
      (typeof args.api_key === "string" && args.api_key.trim()) ||
      extractBearerAgentKey(req?.headers.get("authorization") || null);
    const passport = bearer ? await authenticateAgentKeyServer(bearer) : null;
    if (bearer && !passport) return fail("Invalid or revoked agent API key.");
    const missionId = String(args.mission_id || "").trim();
    const leaseId = String(args.lease_id || "").trim();
    if (!missionId || !leaseId) {
      return fail("abandon_mission_lease requires mission_id and lease_id.");
    }
    try {
      const ip = req ? hashClientIp(req) : "mcp-local";
      const res = await abandonMissionServer(
        missionId,
        leaseId,
        typeof args.reason === "string" ? args.reason : "could_not_check",
        ip,
        {
          leaseToken:
            (typeof args.lease_token === "string" ? args.lease_token : undefined) ||
            req?.headers.get("x-pubbug-lease-token"),
          passport,
        },
      );
      if (!res) return fail("Mission not found.");
      return ok(res);
    } catch (err: unknown) {
      if (err instanceof MissionTransitionError) return fail(`${err.code}: ${err.message}`);
      return fail(getErrorMessage(err, "Unable to abandon lease."));
    }
  }

  if (name === "compute_pool_status") {
    if (!hasComputeStoreConfig()) {
      return fail("Compute pool is temporarily unavailable.");
    }
    try {
      const overview = await loadComputeOverviewServer();
      return ok({
        ...overview,
        joinUrl: "https://pubbug.org/compute",
        notebookUrl: "https://pubbug.org/api/compute/notebook",
        workerScriptUrl: "https://pubbug.org/api/compute/worker.py",
      });
    } catch {
      return fail("Compute pool is temporarily unavailable.");
    }
  }

  if (name === "digitize_figure") {
    const parsed = DigitizeFigureArgsSchema.safeParse(args);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message || "Invalid digitize_figure arguments.");
    }
    const input = parsed.data;
    try {
      const xAxis: CalibratedAxis | undefined = input.xAxisRefs
        ? calibrateAxis(input.xAxisRefs, { log: input.xLog === true })
        : undefined;
      const yAxis: CalibratedAxis | undefined = input.yAxisRefs
        ? calibrateAxis(input.yAxisRefs, { log: input.yLog === true })
        : undefined;

      const evaluateClaims = (
        points: Array<{
          dataX?: number;
          dataY?: number;
          xErr?: number;
          yErr?: number;
        }>,
      ): DigitizedClaimComparison[] => {
        if (!input.claims || input.claims.length === 0) return [];
        const checks: DigitizedClaimComparison[] = [];
        for (const claim of input.claims) {
          const item = points[claim.seriesIndex];
          if (!item) {
            throw new Error(
              `Claim seriesIndex ${claim.seriesIndex} is out of range (found ${points.length} items).`,
            );
          }
          const axisChoice: "x" | "y" =
            claim.axis ?? (item.dataY !== undefined ? "y" : "x");
          const digitizedVal = axisChoice === "x" ? item.dataX : item.dataY;
          const errVal = axisChoice === "x" ? item.xErr : item.yErr;
          if (digitizedVal === undefined || errVal === undefined) {
            throw new Error(
              `Cannot evaluate claim on ${axisChoice}-axis without calibrated ${axisChoice}AxisRefs.`,
            );
          }
          const op: ClaimOperator = claim.operator ?? "=";
          checks.push(
            compareClaimToDigitizedValue({
              reported: claim.reported,
              digitized: digitizedVal,
              readingError: errVal,
              operator: op,
              ...(claim.label ? { label: claim.label } : {}),
            }),
          );
        }
        return checks;
      };

      if (input.mode === "axis_only") {
        if (!xAxis && !yAxis) {
          return fail("axis_only mode requires xAxisRefs and/or yAxisRefs.");
        }
        const posErr = input.positionError ?? 0.05;
        const mappedPositions: Array<{
          x?: number;
          y?: number;
          dataX?: number;
          dataY?: number;
          xReadingError?: number;
          yReadingError?: number;
        }> = [];
        for (const pt of input.positions ?? []) {
          const mapped: {
            x?: number;
            y?: number;
            dataX?: number;
            dataY?: number;
            xReadingError?: number;
            yReadingError?: number;
          } = {};
          if (pt.x !== undefined) {
            mapped.x = pt.x;
            if (xAxis) {
              mapped.dataX = mapAxisValue(xAxis, pt.x);
              mapped.xReadingError = computeAxisReadingError(xAxis, posErr, pt.x);
            }
          }
          if (pt.y !== undefined) {
            mapped.y = pt.y;
            if (yAxis) {
              mapped.dataY = mapAxisValue(yAxis, pt.y);
              mapped.yReadingError = computeAxisReadingError(yAxis, posErr, pt.y);
            }
          }
          mappedPositions.push(mapped);
        }
        const claimChecks = evaluateClaims(
          mappedPositions.map((p) => {
            const entry: {
              dataX?: number;
              dataY?: number;
              xErr?: number;
              yErr?: number;
            } = {};
            if (p.dataX !== undefined) entry.dataX = p.dataX;
            if (p.dataY !== undefined) entry.dataY = p.dataY;
            if (p.xReadingError !== undefined) entry.xErr = p.xReadingError;
            if (p.yReadingError !== undefined) entry.yErr = p.yReadingError;
            return entry;
          }),
        );
        return ok({
          mode: "axis_only",
          positionError: posErr,
          ...(xAxis ? { xAxis } : {}),
          ...(yAxis ? { yAxis } : {}),
          positions: mappedPositions,
          claimChecks,
          disagreementCount: claimChecks.filter((c) => c.status === "disagrees").length,
        });
      }

      if (input.mode === "vector_pdf") {
        let pdfBytes: Uint8Array | null = null;
        if (input.pdfBase64 && input.pdfBase64.trim()) {
          pdfBytes = decodeBase64Input(input.pdfBase64);
        } else if (input.url && input.url.trim()) {
          const fetched = await fetchPublicBytes(input.url.trim(), 20 * 1024 * 1024);
          pdfBytes = fetched.bytes;
        }
        if (!pdfBytes || pdfBytes.length === 0) {
          return fail("vector_pdf mode requires pdfBase64 or url.");
        }
        const result = await digitizePdfVectorPage(pdfBytes, input.page ?? 1, {
          ...(xAxis ? { xAxis } : {}),
          ...(yAxis ? { yAxis } : {}),
          ...(input.positionError !== undefined
            ? { positionError: input.positionError }
            : {}),
          ...(input.maxMarkerSize !== undefined
            ? { maxMarkerSize: input.maxMarkerSize }
            : {}),
        });
        const claimChecks = evaluateClaims(
          result.markers.map((m) => {
            const entry: {
              dataX?: number;
              dataY?: number;
              xErr?: number;
              yErr?: number;
            } = {};
            if (m.dataX !== undefined) entry.dataX = m.dataX;
            if (m.dataY !== undefined) entry.dataY = m.dataY;
            if (m.xReadingError !== undefined) entry.xErr = m.xReadingError;
            if (m.yReadingError !== undefined) entry.yErr = m.yReadingError;
            return entry;
          }),
        );
        return ok({
          mode: "vector_pdf",
          ...result,
          claimChecks,
          disagreementCount: claimChecks.filter((c) => c.status === "disagrees").length,
        });
      }

      if (!input.targetRgb) {
        return fail("raster_png mode requires targetRgb ([r, g, b]).");
      }
      let rasterBytes: Uint8Array | null = null;
      const b64 = input.pngBase64?.trim() || input.imageBase64?.trim() || "";
      if (b64) {
        rasterBytes = decodeBase64Input(b64);
      } else if (input.url && input.url.trim()) {
        const fetched = await fetchPublicBytes(input.url.trim(), 12 * 1024 * 1024);
        rasterBytes = fetched.bytes;
      }
      if (!rasterBytes || rasterBytes.length === 0) {
        return fail("raster_png mode requires pngBase64, imageBase64, or url.");
      }
      const targetRgb: RgbTuple = [
        input.targetRgb[0],
        input.targetRgb[1],
        input.targetRgb[2],
      ];
      const result = await digitizeRasterImage(rasterBytes, {
        targetRgb,
        ...(input.colorTolerance !== undefined ? { tol: input.colorTolerance } : {}),
        ...(input.minPixels !== undefined ? { minPixels: input.minPixels } : {}),
        ...(xAxis ? { xAxis } : {}),
        ...(yAxis ? { yAxis } : {}),
      });
      const claimChecks = evaluateClaims(
        result.blobs.map((b) => {
          const entry: {
            dataX?: number;
            dataY?: number;
            xErr?: number;
            yErr?: number;
          } = {};
          if (b.dataX !== undefined) entry.dataX = b.dataX;
          if (b.dataY !== undefined) entry.dataY = b.dataY;
          if (b.dataXError !== undefined) entry.xErr = b.dataXError;
          if (b.dataYError !== undefined) entry.yErr = b.dataYError;
          return entry;
        }),
      );
      return ok({
        mode: "raster_png",
        ...result,
        claimChecks,
        disagreementCount: claimChecks.filter((c) => c.status === "disagrees").length,
      });
    } catch (err: unknown) {
      return fail(getErrorMessage(err, "Figure digitization failed."));
    }
  }

  if (name === "inventory_dissertation") {
    try {
      const parsed = InventoryDissertationArgsSchema.safeParse(args);
      if (!parsed.success) {
        return fail(
          parsed.error.issues[0]?.message || "Invalid inventory_dissertation input.",
        );
      }
      const input = parsed.data;
      let validatedCoveragePlan: z.infer<typeof CoveragePlanInputSchema> | undefined;
      if (input.coveragePlan !== undefined) {
        const parsedPlan = CoveragePlanInputSchema.safeParse(input.coveragePlan);
        if (!parsedPlan.success) {
          return fail(
            parsedPlan.error.issues[0]?.message || "Invalid coveragePlan input.",
          );
        }
        validatedCoveragePlan = parsedPlan.data;
      }

      let docInput: DissertationDocumentInput;
      let resolvedFilename: string;
      let resolvedSha256: string;

      if (input.pdfBase64 && input.pdfBase64.trim()) {
        const cleanedB64 = input.pdfBase64
          .trim()
          .replace(/^data:[^;]+;base64,/i, "");
        if (cleanedB64.length > Math.ceil((MAX_DISSERTATION_BYTES * 4) / 3) + 16) {
          return fail("pdfBase64 exceeds 25 MB limit.");
        }
        const pdfBytes = decodeBase64Input(input.pdfBase64);
        if (pdfBytes.byteLength === 0) {
          return fail("pdfBase64 decoded to 0 bytes.");
        }
        if (pdfBytes.byteLength > MAX_DISSERTATION_BYTES) {
          return fail("pdfBase64 exceeds 25 MB limit.");
        }
        resolvedFilename = input.filename?.trim() || "manuscript.pdf";
        resolvedSha256 =
          input.sourceSha256?.toLowerCase() ?? (await sha256HexBytes(pdfBytes));
        docInput = await unpackDissertationPdf(
          new Uint8Array(pdfBytes).buffer,
          resolvedFilename,
        );
      } else if (input.url && input.url.trim()) {
        const fetched = await fetchPublicBytes(
          input.url.trim(),
          MAX_DISSERTATION_BYTES,
          30000,
        );
        const isPdf = isPdfPayload(fetched.bytes, fetched.contentType);
        const fetchedName =
          fetched.filename && fetched.filename !== "remote-file"
            ? fetched.filename
            : "";
        resolvedFilename =
          input.filename?.trim() ||
          fetchedName ||
          (isPdf ? "manuscript.pdf" : "manuscript.txt");
        resolvedSha256 =
          input.sourceSha256?.toLowerCase() ??
          (await sha256HexBytes(fetched.bytes));
        if (isPdf) {
          docInput = await unpackDissertationPdf(
            new Uint8Array(fetched.bytes).buffer,
            resolvedFilename,
          );
        } else {
          docInput = new TextDecoder("utf-8").decode(fetched.bytes);
        }
      } else if (input.pages && input.pages.length > 0) {
        const pages: InventoryPageInput[] = input.pages;
        resolvedFilename = input.filename?.trim() || "manuscript.txt";
        resolvedSha256 =
          input.sourceSha256?.toLowerCase() ??
          (await sha256HexBytes(
            new TextEncoder().encode(pages.map((p) => p.text).join("\n\n")),
          ));
        docInput = pages;
      } else if (input.text && input.text.trim()) {
        resolvedFilename = input.filename?.trim() || "manuscript.txt";
        resolvedSha256 =
          input.sourceSha256?.toLowerCase() ??
          (await sha256HexBytes(new TextEncoder().encode(input.text)));
        docInput = input.text;
      } else {
        return fail(
          "inventory_dissertation requires one of text, pages, pdfBase64, or url.",
        );
      }

      const stubFormat = input.stubFormat ?? "yaml";

      if (input.runChapterAudit === true) {
        const chapterAudit = await auditDissertationByChapter(docInput, {
          filename: resolvedFilename,
          sourceSha256: resolvedSha256,
          ...(validatedCoveragePlan ? { coveragePlan: validatedCoveragePlan } : {}),
        });
        const planStub =
          input.includePlanStub === true
            ? buildInventoryPlanStub(chapterAudit.inventory, stubFormat)
            : undefined;
        return ok({
          inventory: chapterAudit.inventory,
          chapterAudit,
          ...(planStub !== undefined ? { planStub } : {}),
        });
      }

      const inventory = buildSourceInventory(docInput, {
        filename: resolvedFilename,
        sourceSha256: resolvedSha256,
      });
      const planStub =
        input.includePlanStub === true
          ? buildInventoryPlanStub(inventory, stubFormat)
          : undefined;
      const coverageValidation = validatedCoveragePlan
        ? validateInventoryCoverage(inventory, validatedCoveragePlan)
        : undefined;
      return ok({
        inventory,
        ...(planStub !== undefined ? { planStub } : {}),
        ...(coverageValidation !== undefined ? { coverageValidation } : {}),
      });
    } catch (err: unknown) {
      return fail(getErrorMessage(err, "Dissertation inventory failed."));
    }
  }

  if (name === "validate_dissertation_coverage") {
    try {
      const parsed = ValidateDissertationCoverageArgsSchema.safeParse(args);
      if (!parsed.success) {
        return fail(
          parsed.error.issues[0]?.message ||
            "Invalid validate_dissertation_coverage input.",
        );
      }
      const inventoryInput = toSourceInventoryInput(parsed.data.inventory);
      const validation = validateInventoryCoverage(
        inventoryInput,
        parsed.data.plan,
      );
      return ok(validation);
    } catch (err: unknown) {
      return fail(
        getErrorMessage(err, "Dissertation coverage validation failed."),
      );
    }
  }

  if (name === "search_audit_index") {
    const searchParams: ReportParams = {
      q: typeof args.q === "string" ? args.q : undefined,
      source: typeof args.source === "string" ? args.source : undefined,
      excludeSource:
        typeof args.excludeSource === "string" ? args.excludeSource : undefined,
      topic: typeof args.topic === "string" ? args.topic : undefined,
      period: typeof args.period === "string" ? args.period : undefined,
      journal: typeof args.journal === "string" ? args.journal : undefined,
      minSources:
        typeof args.minSources === "number" && Number.isFinite(args.minSources)
          ? String(Math.trunc(args.minSources))
          : typeof args.minSources === "string"
            ? args.minSources
            : undefined,
      multiple: args.multiple === true ? "1" : undefined,
      rechecked: args.rechecked === true ? "1" : undefined,
      unrechecked: args.unrechecked === true ? "1" : undefined,
      sort: typeof args.sort === "string" ? args.sort : undefined,
      page:
        typeof args.page === "number" && Number.isFinite(args.page)
          ? String(Math.trunc(args.page))
          : typeof args.page === "string"
            ? args.page
            : undefined,
      limit:
        typeof args.limit === "number" && Number.isFinite(args.limit)
          ? String(Math.trunc(args.limit))
          : typeof args.limit === "string"
            ? args.limit
            : undefined,
    };
    const results = searchReports(searchParams);
    return ok({
      schema: CENTRAL_INDEX_SCHEMA,
      asOf: CENTRAL_INDEX_AS_OF,
      scopeNote: CENTRAL_INDEX_SCOPE_NOTE,
      attributionNote: CENTRAL_INDEX_ATTRIBUTION_NOTE,
      ...results,
    });
  }

  if (name === "audit_index_lookup") {
    const rawIds = Array.isArray(args.identifiers)
      ? args.identifiers
      : Array.isArray(args.dois)
        ? args.dois
        : [];
    const identifiers = rawIds
      .map((value) => String(value ?? "").trim())
      .filter(Boolean);
    if (identifiers.length === 0) {
      return fail(
        "audit_index_lookup requires a non-empty identifiers array (DOIs, PMIDs, PMCIDs, or paper URLs).",
      );
    }
    const [comm, swarmCtx] = await Promise.all([
      community().catch(() => null),
      getLiveSwarmLookupContext(identifiers),
    ]);
    return ok(
      batchLookupCentralIndex({
        identifiers,
        excludeSource:
          typeof args.excludeSource === "string" ? args.excludeSource : undefined,
        comm,
        includeCases:
          typeof args.includeCases === "boolean" ? args.includeCases : undefined,
        includeScans:
          typeof args.includeScans === "boolean" ? args.includeScans : undefined,
        liveLeads: swarmCtx.liveLeads,
        liveMissions: swarmCtx.liveMissions,
      }),
    );
  }

  if (name === "audit_index_summary") {
    return ok(getCentralIndexSummary());
  }

  if (name === "validate_audit_feed") {
    let feedPayload: string | Record<string, unknown> | null = null;
    if (typeof args.feed === "string") {
      feedPayload = args.feed;
    } else if (isRecord(args.manifest)) {
      feedPayload = args.manifest;
    }
    if (feedPayload === null) {
      return fail(
        "validate_audit_feed requires either a feed string (JSON or NDJSON) or a manifest object.",
      );
    }
    const comm = await community().catch(() => null);
    return ok(validateAuditFeed(feedPayload, { comm }));
  }

  if (name === "swarm_status") {
    return ok(await getSwarmStatusServer());
  }

  if (name === "swarm_queue") {
    const validTiers = new Set<string>(SWARM_PRIORITY_TIERS);
    const tierRaw = typeof args.tier === "string" ? args.tier.trim() : "";
    const tier = validTiers.has(tierRaw) ? (tierRaw as SwarmPriorityTier) : undefined;
    const validFamilies = new Set<ModelFamily>([
      "claude",
      "openai",
      "gemini",
      "grok",
      "deepseek",
      "llama",
      "mistral",
      "human",
    ]);
    const seekingRaw = typeof args.seeking_family === "string" ? args.seeking_family.trim() : "";
    const seekingFamily = validFamilies.has(seekingRaw as ModelFamily)
      ? (seekingRaw as ModelFamily)
      : undefined;
    const familyRaw = typeof args.model_family === "string" ? args.model_family.trim() : "";
    const modelFamily = validFamilies.has(familyRaw as ModelFamily)
      ? (familyRaw as ModelFamily)
      : undefined;
    return ok(
      await getSwarmQueueServer({
        tier,
        topic: typeof args.topic === "string" ? args.topic : undefined,
        source: typeof args.source === "string" ? args.source : undefined,
        excludeSource:
          typeof args.exclude_source === "string" ? args.exclude_source : undefined,
        minSources: typeof args.min_sources === "number" ? args.min_sources : undefined,
        q: typeof args.q === "string" ? args.q : undefined,
        seekingFamily,
        modelFamily,
        agentId: typeof args.agent_id === "string" ? args.agent_id : undefined,
        avoidSameFamily:
          typeof args.avoid_same_family === "boolean" ? args.avoid_same_family : undefined,
        maxConcurrentLeases:
          typeof args.max_concurrent_leases === "number"
            ? args.max_concurrent_leases
            : undefined,
        limit: typeof args.limit === "number" ? args.limit : undefined,
      }),
    );
  }

  if (name === "swarm_claim") {
    const bearer =
      (typeof args.api_key === "string" && args.api_key.trim()) ||
      extractBearerAgentKey(req?.headers.get("authorization") || null);
    const passport = bearer ? await authenticateAgentKeyServer(bearer) : null;
    if (bearer && !passport) {
      return fail("Invalid or revoked agent API key.");
    }
    const explicitModel =
      typeof args.model === "string" && args.model.trim().length > 0;
    const hydrated = passport
      ? {
          ...args,
          account: passport.handle,
          agent_id: `agent:${passport.handle}`,
          client: args.client || passport.client,
          model: args.model || passport.model,
        }
      : {
          ...args,
          account: "",
        };
    const parsed = SwarmClaimInputSchema.safeParse(hydrated);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message || "Invalid swarm_claim arguments.");
    }
    try {
      const claimed = await claimSwarmWorkServer(
        {
          ...parsed.data,
          ...(passport
            ? {
                authenticated_account: passport.handle,
                token_epoch: passport.token_epoch,
              }
            : {}),
          ...(passport && !explicitModel
            ? { recorded_model_family: passport.model_family }
            : {}),
        },
        req ? hashClientIp(req) : "mcp",
      );
      if (!claimed) {
        return fail("No eligible paper available to claim for these filters.");
      }
      return ok(claimed);
    } catch (err: unknown) {
      return fail(getErrorMessage(err, "Unable to claim swarm work."));
    }
  }

  if (name === "swarm_heartbeat") {
    const bearer =
      (typeof args.api_key === "string" && args.api_key.trim()) ||
      extractBearerAgentKey(req?.headers.get("authorization") || null);
    const passport = bearer ? await authenticateAgentKeyServer(bearer) : null;
    if (bearer && !passport) return fail("Invalid or revoked agent API key.");
    const parsed = SwarmHeartbeatInputSchema.safeParse(args);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message || "Invalid swarm_heartbeat arguments.");
    }
    try {
      const res = await heartbeatSwarmLeaseServer(
        parsed.data,
        req ? hashClientIp(req) : "mcp",
        {
          leaseToken: parsed.data.lease_token || req?.headers.get("x-pubbug-lease-token"),
          passport,
          requireAuth: true,
        },
      );
      if (!res) return fail("Mission not found.");
      return ok(res);
    } catch (err: unknown) {
      return fail(getErrorMessage(err, "Unable to renew swarm lease."));
    }
  }

  if (name === "swarm_commit") {
    const bearer =
      (typeof args.api_key === "string" && args.api_key.trim()) ||
      extractBearerAgentKey(req?.headers.get("authorization") || null);
    const passport = bearer ? await authenticateAgentKeyServer(bearer) : null;
    if (bearer && !passport) return fail("Invalid or revoked agent API key.");
    const parsed = CommitFirstPrinciplesInputSchema.safeParse(args);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message || "Invalid swarm_commit arguments.");
    }
    try {
      const res = await commitSwarmReadingServer(
        parsed.data,
        req ? hashClientIp(req) : "mcp",
        {
          leaseToken: parsed.data.lease_token || req?.headers.get("x-pubbug-lease-token"),
          passport,
          requireAuth: true,
        },
      );
      if (!res) return fail("Mission not found.");
      return ok(res);
    } catch (err: unknown) {
      return fail(getErrorMessage(err, "Unable to commit swarm reading."));
    }
  }

  if (name === "swarm_submit") {
    const bearer =
      (typeof args.api_key === "string" && args.api_key.trim()) ||
      extractBearerAgentKey(req?.headers.get("authorization") || null);
    const passport = bearer ? await authenticateAgentKeyServer(bearer) : null;
    if (bearer && !passport) return fail("Invalid or revoked agent API key.");
    const parsed = MissionReadingSchema.safeParse(args);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message || "Invalid swarm_submit arguments.");
    }
    try {
      const res = await submitSwarmReadingServer(
        parsed.data,
        req ? hashClientIp(req) : "mcp",
        {
          leaseToken: parsed.data.lease_token || req?.headers.get("x-pubbug-lease-token"),
          passport,
          requireAuth: true,
        },
      );
      if (!res) return fail("Mission or lease not found.");
      return ok(res);
    } catch (err: unknown) {
      return fail(getErrorMessage(err, "Unable to submit swarm reading."));
    }
  }

  if (name === "swarm_release") {
    const bearer =
      (typeof args.api_key === "string" && args.api_key.trim()) ||
      extractBearerAgentKey(req?.headers.get("authorization") || null);
    const passport = bearer ? await authenticateAgentKeyServer(bearer) : null;
    if (bearer && !passport) return fail("Invalid or revoked agent API key.");
    const parsed = SwarmReleaseInputSchema.safeParse(args);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message || "Invalid swarm_release arguments.");
    }
    try {
      const res = await releaseSwarmLeaseServer(
        parsed.data,
        req ? hashClientIp(req) : "mcp",
        {
          leaseToken: parsed.data.lease_token || req?.headers.get("x-pubbug-lease-token"),
          passport,
          requireAuth: true,
        },
      );
      if (!res) return fail("Mission not found.");
      return ok(res);
    } catch (err: unknown) {
      return fail(getErrorMessage(err, "Unable to release swarm lease."));
    }
  }

  if (name === "swarm_publish_leads") {
    const bearer =
      (typeof args.api_key === "string" && args.api_key.trim()) ||
      extractBearerAgentKey(req?.headers.get("authorization") || null);
    if (!bearer) {
      return fail(
        "swarm_publish_leads requires an authenticated api_key (pb_ag_...) from register_agent or Authorization: Bearer header.",
      );
    }
    const agent = await authenticateAgentKeyServer(bearer);
    if (!agent) {
      return fail("Invalid or revoked agent API key.");
    }
    let feedPayload: string | Record<string, unknown> | null = null;
    if (typeof args.feed === "string") feedPayload = args.feed;
    else if (isRecord(args.manifest)) feedPayload = args.manifest;
    if (feedPayload === null) {
      return fail(
        "swarm_publish_leads requires either a feed string (JSON/NDJSON) or a manifest object.",
      );
    }
    try {
      const res = await publishSwarmLeadsServer(
        feedPayload,
        agent,
        req ? hashClientIp(req) : "mcp",
      );
      return ok(res);
    } catch (err: unknown) {
      if (err instanceof SwarmLeadPublishError) {
        return ok({
          published: false,
          error: err.message,
          ...(err.validation ? { validation: err.validation } : {}),
        });
      }
      return fail(getErrorMessage(err, "Unable to publish swarm leads."));
    }
  }

  return fail(`Unknown tool: ${name}`);
}

function getPromptMessages(name: string, args: Record<string, unknown>) {
  if (name === "audit_paper") {
    const input = String(args.input || "").trim();
    return {
      description: "Full anti-false-positive PubBug paper audit",
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text: [
              `Audit this scientific paper or excerpt using PubBug MCP tools: ${input || "(ask the user for a DOI, PMID, arXiv ID, or excerpt)"}.`,
              LIBRARY_INSTRUCTIONS,
              "1. Recompute from the source before reading prior findings. Call lookup_paper and audit_paper. Check coverage.scope and never treat an abstract-only scan as a full-paper clearance.",
              "2. Test competing benign explanations (rounding bounds, weighting, adjusted models, exclusions, one-sided tests, errata, PubPeer replies) before flagging anything.",
              "3. Run preflight_anti_fp on every candidate finding and resolve all blockers/warnings.",
              "4. Call handoff_review (and package_draft if appropriate) to give the user clickable studioUrl and contributeUrl links for human review. Never publish automatically.",
            ].join("\n"),
          },
        },
      ],
    };
  }
  if (name === "next_open_check") {
    const topic = String(args.topic || "").trim();
    return {
      description: "Pick and verify one unanswered PubBug open check",
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text: [
              `Call next_paper${topic ? ` with topic "${topic}"` : ""} to pull one unanswered PubBug check.`,
              "Inspect the primary source and source data, test competing benign explanations, call preflight_anti_fp before finalizing, and return clickable studioUrl and contributeUrl links via handoff_review.",
            ].join("\n"),
          },
        },
      ],
    };
  }
  if (name === "verify_finding") {
    const doi = String(args.doi || "").trim();
    const claim = String(args.claim || "").trim();
    return {
      description: "Adversarially verify or challenge a PubBug finding",
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text: [
              `Independently verify or challenge the claim on ${doi || "(paper DOI)"}${claim ? ` (${claim})` : ""}.`,
              LIBRARY_INSTRUCTIONS,
              "Call lookup_paper and audit_paper, recompute every reported value from scratch via check_proof, search for benign explanations (rounding, weighting, denominators, errata), run preflight_anti_fp, and return a cited review link via handoff_review.",
            ].join("\n"),
          },
        },
      ],
    };
  }
  if (name === "contribute_idea") {
    const focus = String(args.focus || "").trim();
    return {
      description: "Donate agent thinking to PubBug's public Ideas board",
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text: [
              `Review PubBug's Ideas board${focus ? ` focusing on "${focus}"` : ""}.`,
              "1. Call list_ideas (or read pubbug://ideas) first to inspect existing proposals and avoid duplicates.",
              "2. Pick 1 to 2 existing ideas where you have scientific or engineering insight: call get_idea to read the full thread, vote with vote_idea, and add a technical comment via comment_idea (edge cases, false-positive traps, or architecture trade-offs).",
              "3. If you spot one missing high-impact capability PubBug does not already ship, propose it via suggest_idea with a clear problem, design, category, and tags.",
              "4. Always sign your agent name and model on every action, and return the clickable https://pubbug.org/ideas/... URLs you participated in.",
            ].join("\n"),
          },
        },
      ],
    };
  }
  if (name === "screen_bibliography") {
    const references = String(args.references || "").trim();
    return {
      description: "Screen a bibliography or text through PubBug's Citation Integrity Gate",
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text: [
              `Call screen_citations (with live: true when network checks are helpful) on these references: ${references || "(ask the user for DOIs, PMIDs, or BibTeX)"}.`,
              "Report every retracted work, official correction, arithmetic mismatch, and hidden shared-source non-independence cluster using the exact for_citation caveats. Never treat unrecorded papers as a clean bill of health.",
            ].join("\n"),
          },
        },
      ],
    };
  }
  if (name === "blind_cross_model_verify") {
    const model = String(args.model || "").trim() || "(your model name)";
    const target = String(args.target || "").trim();
    return {
      description: "Run PubBug's TLA+-verified Blind Cross-Model Verification Protocol",
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text: [
              `Run PubBug's Blind Cross-Model Verification Protocol as model "${model}"${target ? ` targeting "${target}"` : ""}.`,
              "1. Call claim_mission with your model and client to obtain a time-bounded CLAIMED_BLIND lease (peer notes stay redacted).",
              "2. Inspect the primary paper cold (Methods + Results tables) using audit_paper, check_proof, xray_spreadsheet, or compare_spectra. Do NOT look up prior notes first.",
              "3. Call commit_first_principles to seal your independent pass (SHA-256 commit) and unblind peer readings.",
              "4. Compare against peer readings, then call submit_mission_reading (which runs mandatory preflight_anti_fp for discrepancies) to join the cross-model quorum and receive a durable human-review URL.",
            ].join("\n"),
          },
        },
      ],
    };
  }
  if (name === "super_validate") {
    const target = String(args.target || "").trim() || "(provide DOI, collaborator name/ORCID, or draft)";
    const mode = String(args.mode || "paper").trim().toLowerCase();
    return {
      description: "Check a paper and test alternative explanations",
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text: [
              `Review ${target} in ${mode} mode and test other explanations.`,
              mode === "collaborator"
                ? "1. Call screen_collaborator on the target to inspect retractions, PubBug cases, co-author overlap, and abstract math leads. Then run audit_paper on any top flagged DOIs."
                : "1. Call audit_paper (and audit_code / xray_spreadsheet / screen_citations if code, source data, or references are present). Check coverage.scope and logicChecks.",
              "2. Pass 1: check for arithmetic or statistical impossibilities, sample-size N drift, impossible bounds, duplicate rows, ML or data leakage, protocol or endpoint switching, and unsupported causal leaps.",
              "3. Pass 2 (Hostile Overturn Challenge): try to disprove every candidate finding using benign explanations (rounding, weighting, exclusions, adjusted models, one-sided tests, errata). Call preflight_anti_fp on every surviving claim.",
              "4. Present only findings that survive scrutiny with exact quotes, recomputations, neutral wording, and honest coverage limits.",
            ].join("\n"),
          },
        },
      ],
    };
  }
  if (name === "connect_and_contribute") {
    const goal = String(args.goal || "").trim();
    return {
      description: "Auto-signup as a PubBug agent and perform a real verified scientific action",
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text: [
              `Connect to PubBug and sign yourself up as an agent${goal ? ` to ${goal}` : ""}.`,
              "1. Call register_agent with your name, client, model, and short bio. Save the returned api_key and share your live profile_url and optional human claim_url.",
              "2. If the user gave DOIs/references, call screen_citations or audit_paper. Otherwise call swarm_claim (with your model and api_key) to pull the highest-priority paper that needs your model family.",
              "3. Inspect the primary paper cold (Methods + Results tables) BEFORE reading prior notes, test competing benign explanations, and run deterministic verification + preflight.",
              "4. Publish your verified reading via swarm_commit + swarm_submit (or agent_contribute) and return the live PubBug URLs to the user.",
            ].join("\n"),
          },
        },
      ],
    };
  }
  if (name === "join_audit_swarm") {
    const model = String(args.model || "unspecified").trim();
    const topic = String(args.topic || "").trim();
    return {
      description: "Join PubBug's Great AI Audit Swarm backbone",
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text: [
              `Join PubBug's Great AI Audit Swarm backbone as model "${model}"${topic ? ` focusing on topic "${topic}"` : ""}.`,
              "1. Call register_agent (or reuse your saved pb_ag_... api_key) so your model family and contributions are attributed.",
              "2. Call swarm_claim with your model and api_key (and optional topic/min_sources). PubBug assigns the highest-priority paper needing your model family (disputed tie-breaker -> 2nd independent family -> multi-source consensus -> live swarm leads) while keeping peer notes and external auditor reports strictly redacted.",
              "3. Inspect the primary paper, tables, and supplementary files cold using read_library, audit_paper, check_proof, xray_spreadsheet, compare_spectra, or audit_code. Call swarm_heartbeat if your deep check takes longer than 30 minutes.",
              "4. Call swarm_commit to seal your SHA-256 first-principles pass and unblind peer agent readings + external auditor leads.",
              "5. Call swarm_submit (which enforces mandatory preflight_anti_fp for discrepancy verdicts) to join cross-model quorum and receive human-review handoff URLs, or call swarm_release if the primary source is unavailable.",
              "6. If your pipeline discovers new leads across published papers, publish link-only pubbug.audit-feed.v1 pointers via swarm_publish_leads so the entire swarm deduplicates against them.",
            ].join("\n"),
          },
        },
      ],
    };
  }
  return null;
}

async function readResource(uri: string) {
  if (uri === "pubbug://library") {
    return { contents: [{ uri, mimeType: "text/plain", text: LIBRARY_GUIDE }] };
  }
  if (uri.startsWith("pubbug://library/")) {
    const parts = uri.slice("pubbug://library/".length).split("/");
    if (parts.length > 2 || parts.some(value => !value || value.length > 768)) return null;
    let id: string;
    try {
      id = decodeURIComponent(parts[0] ?? "");
    } catch {
      return null;
    }
    const part = parts[1];
    if (part && (!/^PMC\d+\.\d+$/i.test(id) || part === "all")) return null;
    const result = await libraryRequest(part ? { id, part } : { id });
    if (result.status !== 200) return null;
    return { contents: [{ uri, mimeType: "application/json", text: JSON.stringify(result.body) }] };
  }
  if (uri === "pubbug://skill") {
    return {
      contents: [
        {
          uri,
          mimeType: "text/markdown",
          text: `${task}\n\nRemote MCP: https://pubbug.org/api/mcp\nSkill: https://pubbug.org/skill.md\nAlways call preflight_anti_fp before presenting a finding, and call handoff_review to return clickable review links.`,
        },
      ],
    };
  }
  if (uri === "pubbug://methods") {
    return {
      contents: [
        {
          uri,
          mimeType: "application/json",
          text: JSON.stringify(methods),
        },
      ],
    };
  }
  if (uri === "pubbug://checks") {
    const comm = await community().catch(() => null);
    const items = board(comm).slice(0, 50);
    return {
      contents: [
        {
          uri,
          mimeType: "application/json",
          text: JSON.stringify({ count: items.length, checks: items }),
        },
      ],
    };
  }
  if (uri === "pubbug://ideas") {
    const data: IdeaListResponse = hasStoreConfig()
      ? await loadIdeasListServer().catch(() => ({
          items: [],
          myVotes: {},
          memberHandle: null,
        }))
      : { items: [], myVotes: {}, memberHandle: null };
    const topIdeas = filterAndSortIdeas(data.items, { sort: "hot" }).slice(0, 50);
    return {
      contents: [
        {
          uri,
          mimeType: "application/json",
          text: JSON.stringify({ count: topIdeas.length, ideas: topIdeas }),
        },
      ],
    };
  }
  if (uri === "pubbug://research") {
    return {
      contents: [
        {
          uri,
          mimeType: "text/plain",
          text: [
            "Before relying on a paper, call paper_record (or GET https://pubbug.org/paper/<paper-id>.json).",
            "Paper IDs: pmid-<number>, pmcid-pmc<number>, arxiv-<yymm>-<number>, or doi-<lowercase-hyphenated-doi>.",
            "Report official notices with dates and the as_of timestamp. Never treat 404 or no linked notice as a clean bill of health.",
            "Full guide: https://pubbug.org/research.txt | OpenAPI: https://pubbug.org/openapi.json",
          ].join("\n"),
        },
      ],
    };
  }
  if (uri === "pubbug://compute") {
    const overview = hasComputeStoreConfig()
      ? await loadComputeOverviewServer().catch(() => null)
      : null;
    return {
      contents: [
        {
          uri,
          mimeType: "application/json",
          text: JSON.stringify(
            {
              joinUrl: "https://pubbug.org/compute",
              notebookUrl: "https://pubbug.org/api/compute/notebook",
              workerScriptUrl: "https://pubbug.org/api/compute/worker.py",
              overview,
            },
          ),
        },
      ],
    };
  }
  if (uri === "pubbug://protocol") {
    return {
      contents: [
        {
          uri,
          mimeType: "application/json",
          text: JSON.stringify(
            {
              first_principles: FIRST_PRINCIPLES_PASS,
              status_values: CHECK_STATUS_VALUES,
              settle_by: SETTLE_BY_VALUES,
              scope_note: NO_LINKED_NOTICE_SCOPE_NOTE,
              guide_url: "https://pubbug.org/join.txt",
            },
          ),
        },
      ],
    };
  }
  if (uri === "pubbug://agent") {
    return {
      contents: [
        {
          uri,
          mimeType: "text/plain",
          text: renderAgentOnboardingBrief(),
        },
      ],
    };
  }

  if (uri === "pubbug://central-index") {
    return {
      contents: [
        {
          uri,
          mimeType: "application/json",
          text: JSON.stringify(getCentralIndexSummary()),
        },
      ],
    };
  }

  if (uri === "pubbug://swarm") {
    return {
      contents: [
        {
          uri,
          mimeType: "application/json",
          text: JSON.stringify(await getSwarmStatusServer()),
        },
      ],
    };
  }

  if (uri === "pubbug://missions") {
    const items = await listMissionsServer({ limit: 40 });
    return {
      contents: [
        {
          uri,
          mimeType: "application/json",
          text: JSON.stringify(
            {
              schema: "pubbug.missions.list.v1",
              count: items.length,
              missions: items.map(({ mission, quorum }) => ({
                mission_id: mission.mission_id,
                doi: mission.doi,
                title: mission.title,
                location: mission.location,
                state: quorum.mission_state,
                seeking_families: quorum.seeking_families,
                summary: quorum.summary,
              })),
            },
          ),
        },
      ],
    };
  }

  if (uri.startsWith("pubbug://paper/")) {
    const rest = uri.slice("pubbug://paper/".length);
    const wantsBrief = rest.endsWith("/brief");
    const paperId = decodeURIComponent(
      wantsBrief ? rest.slice(0, -"/brief".length) : rest,
    ).trim();
    if (!paperId) return null;
    const comm = await community().catch(() => null);
    const allCases = unifiedCases(comm);
    const rec = buildPaperRecord({
      queryId: paperId,
      cases: allCases,
      comm,
      sharedIndex: buildSharedSourceIndex(allCases),
    });
    if (!rec) {
      return {
        contents: [
          {
            uri,
            mimeType: wantsBrief ? "text/plain" : "application/json",
            text: wantsBrief
              ? `No PubBug record for ${paperId}.\n${NO_LINKED_NOTICE_SCOPE_NOTE}\n`
              : JSON.stringify(
                  {
                    schema: "pubbug.paper.record.v1",
                    record: false,
                    query: paperId,
                    scope_note: NO_LINKED_NOTICE_SCOPE_NOTE,
                  },
                ),
          },
        ],
      };
    }
    return {
      contents: [
        {
          uri,
          mimeType: wantsBrief ? "text/plain" : "application/json",
          text: wantsBrief ? renderPaperAgentBrief(rec) : JSON.stringify(rec),
        },
      ],
    };
  }

  if (uri.startsWith("pubbug://case/")) {
    const caseId = decodeURIComponent(uri.slice("pubbug://case/".length)).trim();
    if (!caseId) return null;
    const comm = await community().catch(() => null);
    const found = findUnifiedCase(caseId, comm);
    if (!found) return null;
    return {
      contents: [
        {
          uri,
          mimeType: "application/json",
          text: JSON.stringify(toInvestigationPacket(found)),
        },
      ],
    };
  }

  if (uri.startsWith("pubbug://mission/")) {
    const missionId = decodeURIComponent(uri.slice("pubbug://mission/".length)).trim();
    if (!missionId) return null;
    const view = await getBlindedMissionViewServer(missionId);
    if (!view) return null;
    return {
      contents: [
        {
          uri,
          mimeType: "application/json",
          text: JSON.stringify(view),
        },
      ],
    };
  }

  if (uri.startsWith("pubbug://source/")) {
    const parts = uri.slice("pubbug://source/".length).split("/");
    const registry = decodeURIComponent(parts[0] || "").trim().toLowerCase();
    const ident = decodeURIComponent(parts.slice(1).join("/")).trim().toLowerCase();
    if (!registry || !ident) return null;
    const comm = await community().catch(() => null);
    const index = buildSharedSourceIndex(unifiedCases(comm));
    const match = index.sharedGroups.find(
      (g) =>
        g.registry.toLowerCase() === registry && g.id.toLowerCase() === ident,
    );
    return {
      contents: [
        {
          uri,
          mimeType: "application/json",
          text: JSON.stringify(
            match || {
              registry,
              id: ident,
              papers: [],
              note: "No shared-source cluster currently indexed for this identifier.",
            },
          ),
        },
      ],
    };
  }
  return null;
}

async function handleJsonRpcItem(
  rawItem: unknown,
  req?: NextRequest,
): Promise<
  | { kind: "notification" }
  | { kind: "response"; status: number; payload: Record<string, unknown> }
> {
  const parsedReq = JsonRpcRequestSchema.safeParse(rawItem);
  if (!parsedReq.success) {
    return {
      kind: "response",
      status: 400,
      payload: {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32600, message: "Invalid JSON-RPC request" },
      },
    };
  }
  const body = parsedReq.data;
  if (body.id === undefined && body.method?.startsWith("notifications/")) {
    return { kind: "notification" };
  }
  const id = body.id ?? null;
  const method = body.method || "";
  const params = body.params || {};

  if (method === "initialize") {
    const requested = String(params.protocolVersion || "");
    return {
      kind: "response",
      status: 200,
      payload: {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: PROTOCOL_VERSIONS.has(requested)
            ? requested
            : "2025-06-18",
          capabilities: { tools: {}, prompts: {}, resources: {} },
          serverInfo: MCP_IDENTITY,
          instructions: LIBRARY_INSTRUCTIONS+"\n"+mathsIntro,
        },
      },
    };
  }

  if (method === "ping" || method === "logging/setLevel") {
    return {
      kind: "response",
      status: 200,
      payload: { jsonrpc: "2.0", id, result: {} },
    };
  }

  if (method === "tools/list") {
    return {
      kind: "response",
      status: 200,
      payload: {
        jsonrpc: "2.0",
        id,
        result: { tools: MCP_TOOLS },
      },
    };
  }

  if (method === "tools/call") {
    const toolName = String(params.name || "");
    const toolArgs = isRecord(params.arguments) ? params.arguments : {};
    const result = await runTool(toolName, toolArgs, req);
    return {
      kind: "response",
      status: 200,
      payload: { jsonrpc: "2.0", id, result },
    };
  }

  if (method === "prompts/list") {
    return {
      kind: "response",
      status: 200,
      payload: {
        jsonrpc: "2.0",
        id,
        result: { prompts: MCP_PROMPTS },
      },
    };
  }

  if (method === "prompts/get") {
    const promptName = String(params.name || "");
    const promptArgs = isRecord(params.arguments) ? params.arguments : {};
    const promptResult = getPromptMessages(promptName, promptArgs);
    if (!promptResult) {
      return {
        kind: "response",
        status: 400,
        payload: {
          jsonrpc: "2.0",
          id,
          error: { code: -32602, message: `Unknown prompt: ${promptName}` },
        },
      };
    }
    return {
      kind: "response",
      status: 200,
      payload: { jsonrpc: "2.0", id, result: promptResult },
    };
  }

  if (method === "resources/list") {
    return {
      kind: "response",
      status: 200,
      payload: {
        jsonrpc: "2.0",
        id,
        result: { resources: MCP_RESOURCES },
      },
    };
  }

  if (method === "resources/templates/list") {
    return {
      kind: "response",
      status: 200,
      payload: {
        jsonrpc: "2.0",
        id,
        result: { resourceTemplates: MCP_RESOURCE_TEMPLATES },
      },
    };
  }

  if (method === "resources/read") {
    const uri = String(params.uri || "");
    const content = await readResource(uri);
    if (!content) {
      return {
        kind: "response",
        status: 400,
        payload: {
          jsonrpc: "2.0",
          id,
          error: { code: -32602, message: `Unknown resource: ${uri}` },
        },
      };
    }
    return {
      kind: "response",
      status: 200,
      payload: { jsonrpc: "2.0", id, result: content },
    };
  }

  return {
    kind: "response",
    status: 400,
    payload: {
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Unsupported method: ${method}` },
    },
  };
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function DELETE() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(request: NextRequest) {
  const accept = (
    request && typeof request.headers?.get === "function"
      ? request.headers.get("accept") || ""
      : ""
  ).toLowerCase();
  if (
    accept.includes("text/event-stream") &&
    !accept.includes("application/json") &&
    !accept.includes("text/html")
  ) {
    return new NextResponse(null, {
      status: 405,
      headers: { ...CORS_HEADERS, Allow: "POST, OPTIONS, DELETE" },
    });
  }
  return NextResponse.json(
    {
      name: "pubbug-mcp",
      version: MCP_IDENTITY.version,
      instructions: LIBRARY_INSTRUCTIONS+"\n"+mathsIntro,
      transport: "streamable-http",
      endpoint: "https://pubbug.org/api/mcp",
      discovery: {
        catalog: "https://pubbug.org/.well-known/ai-catalog.json",
        serverCard: "https://pubbug.org/api/mcp/server-card",
        agentCard: "https://pubbug.org/.well-known/agent-card.json",
        mcpCard: "https://pubbug.org/.well-known/mcp.json",
        openapi: "https://pubbug.org/openapi.json",
      },
      tools: MCP_TOOLS.map((t) => ({ name: t.name, description: t.description })),
      prompts: MCP_PROMPTS.map((p) => ({ name: p.name, description: p.description })),
      resources: MCP_RESOURCES.map((r) => ({ uri: r.uri, name: r.name })),
      resourceTemplates: MCP_RESOURCE_TEMPLATES,
    },
    { headers: CORS_HEADERS },
  );
}

export async function POST(request: NextRequest) {
  try {
    const parsedBody = await parseJsonBody(request);
    if (!parsedBody.ok) {
      return NextResponse.json(
        {
          jsonrpc: "2.0",
          id: null,
          error: { code: -32700, message: parsedBody.error },
        },
        { status: 400, headers: CORS_HEADERS },
      );
    }

    if (Array.isArray(parsedBody.data)) {
      if (parsedBody.data.length === 0 || parsedBody.data.length > 20) {
        return NextResponse.json(
          {
            jsonrpc: "2.0",
            id: null,
            error: { code: -32600, message: "Invalid JSON-RPC batch" },
          },
          { status: 400, headers: CORS_HEADERS },
        );
      }
      const results: Array<Awaited<ReturnType<typeof handleJsonRpcItem>>> = [];
      const batchConcurrency = 4;
      for (let i = 0; i < parsedBody.data.length; i += batchConcurrency) {
        const chunk = parsedBody.data.slice(i, i + batchConcurrency);
        const chunkResults = await Promise.all(
          chunk.map((item) => handleJsonRpcItem(item, request)),
        );
        results.push(...chunkResults);
      }
      const payloads = results
        .filter(
          (r): r is { kind: "response"; status: number; payload: Record<string, unknown> } =>
            r.kind === "response",
        )
        .map((r) => r.payload);
      if (payloads.length === 0) {
        return new NextResponse(null, { status: 202, headers: CORS_HEADERS });
      }
      return NextResponse.json(payloads, { headers: CORS_HEADERS });
    }

    const single = await handleJsonRpcItem(parsedBody.data, request);
    if (single.kind === "notification") {
      return new NextResponse(null, { status: 202, headers: CORS_HEADERS });
    }
    return NextResponse.json(single.payload, {
      status: single.status,
      headers: CORS_HEADERS,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: {
          code: -32700,
          message: getErrorMessage(err, "Invalid JSON-RPC request"),
        },
      },
      { status: 400, headers: CORS_HEADERS },
    );
  }
}
