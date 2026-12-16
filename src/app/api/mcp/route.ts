import { PreflightSchema } from "@/lib/forensics/preflight-schema";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getErrorMessage, isRecord, parseJsonBody } from "@/lib/guards";
import { runDeterministicAudit } from "@/lib/forensics/audit";
import {
  runAntiFalsePositivePreflight,
  validatePreflightProof,
  type PreflightLens,
} from "@/lib/forensics/anti-fp";
import { analyzeCsvText } from "@/lib/forensics/xray-sheet";
import { analyzeColumns, parseDelimitedText } from "@/lib/forensics/supplement";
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
  normalizeIdentifier,
  ProofSchema,
  validate,
} from "@/lib/proof";
import { MCP_TOOLS } from "@/lib/mcp-tools";
import { byDoi, items as curatedItems } from "@/lib/registry";
import { community } from "@/lib/store";
import { board } from "@/lib/checks";
import { records } from "@/lib/challenge";
import { task } from "@/lib/task";

const JsonRpcRequestSchema = z.object({
  jsonrpc: z.string().optional(),
  id: z.union([z.string(), z.number(), z.null()]).optional(),
  method: z.string().optional(),
  params: z.record(z.unknown()).optional(),
});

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
  "Access-Control-Allow-Headers": "Content-Type, Mcp-Session-Id, MCP-Protocol-Version",
};

function mcpOk(data: unknown): {
  content: Array<{ type: "text"; text: string }>;
} {
  return {
    content: [
      {
        type: "text" as const,
        text: typeof data === "string" ? data : JSON.stringify(data, null, 2),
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

async function runTool(
  name: string,
  args: Record<string, unknown>,
): Promise<{ isError?: boolean; content: Array<{ type: "text"; text: string }> }> {
  const ok = mcpOk;
  const fail = mcpFail;

  if (name === "next_paper") {
    const comm = await community().catch(() => null);
    const topic = String(args.topic || "").trim().toLowerCase();
    const answered = comm
      ? new Set(
          records(comm)
            .filter((r) => r.outcome === "Verify" || r.outcome === "Challenge")
            .map((r) => r.key),
        )
      : new Set<string>();
    const available = board(comm).filter(
      (c) =>
        !answered.has("slug" in c ? c.slug : c.id) &&
        [c.group, c.title, c.question, c.location, c.doi, c.journal]
          .join(" ")
          .toLowerCase()
          .includes(topic),
    );
    if (!available.length) {
      return ok({
        task: null,
        message: "No unanswered match for that topic. Omit topic or try another filter.",
      });
    }
    const picked = available[Math.floor(Math.random() * available.length)];
    return ok({
      task: picked,
      remainingInTopic: available.length,
      workflow: [
        "1. Call audit_paper on the DOI and fetch primary OA full text, Source Data, rendered PDF figures, and (for whole-figure checks) OA HTML figure assets.",
        "2. Sweep all sibling panels/blocks in the workbook and related figures (reporting clean internal negative controls alongside flagged items) to establish the instrument's empirical noise floor and check clean-row identities and missingness-invariant bounds.",
        "3. Test competing operational explanations separately for each sub-finding (starting with your own extraction/reading), check PubPeer alongside Crossref for existing author replies, scope claim impact in both directions (noting both affected claims and clean/unaffected headline numbers), pin exact artifact scope with each inspected file's SHA-256, and name the single raw artifact that would settle open causes.",
        "4. Call preflight_anti_fp (passing sibling control metrics when checking spectra) before presenting any discrepancy to the human.",
      ],
    });
  }

  if (name === "audit_paper") {
    const input = String(args.input || "").trim();
    if (input.length < 3) return fail("audit_paper requires a non-empty input string.");
    const comm = await community().catch(() => null);
    const report = await runDeterministicAudit(
      input,
      typeof args.extraText === "string" ? args.extraText : undefined,
      comm?.queue || [],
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
      scannedCharCount: report.scannedCharCount,
      coverage: report.coverage,
      totalFlags: report.totalFlags,
      existingFindings: report.existingFindings,
      contextGuardrails: report.contextGuardrails,
      advancedChecks: report.advancedChecks,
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
    const csvText = String(args.csvText || "");
    if (!csvText.trim()) return fail("csvText is required.");
    const filename = String(args.filename || "source_data.csv");
    const xray = analyzeCsvText(csvText, filename);
    const prng = analyzeColumns(parseDelimitedText(csvText, filename), {
      fileName: filename,
      sheetCount: 1,
    });
    return ok({
      filename,
      summary: xray.summary,
      anomalies: xray.anomalies,
      partialMatches: xray.partialMatches,
      prngHits: prng.prngHits,
      pairHits: prng.pairHits,
    });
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
    if (isRecord(args.draft)) {
      const parsed = DraftSchema.safeParse(args.draft);
      if (!parsed.success) {
        return fail(parsed.error.issues[0]?.message ?? "Invalid draft.");
      }
      try {
        return ok(validate(parsed.data));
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
        return ok(calculate(parsed.data));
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
    return ok({ doi: normDoi, curated: matches, community: commMatches, openChecks });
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
    return ok({
      pubpeerDraft: buildPubPeerDraft(bundleInput),
      editorEmailDraft: buildEditorEmailDraft(bundleInput),
    });
  }

  if (name === "instructions") {
    return ok(
      task +
        "\n\nAnti-False-Positive Protocol:\n1. Pull a target via next_paper, drive_list, or user DOI.\n2. Run audit_paper / xray_spreadsheet / compare_spectra / audit_code on primary full text and Source Data. Check coverage.scope and coverage.tablesParsed — never treat an abstract-only scan as a clean full-paper screen.\n3. Full-design sibling sweep & multiplicity: sweep all sibling panels/blocks in the workbook and related main-text/supplementary workbooks (not just one control curve) to establish the instrument's empirical noise floor (secondDiffR and relMaxResidual), verify literal cells (no formulas) plus before/after boundary disagreement for partial splices, and report clean internal negative controls alongside flagged items.\n4. Image, cross-figure, cross-format, direction & sensitivity checks: challenge candidate image matches on source pixels against displaced shift controls (±4 px, ±12 px) and all 4 quadrants (rejecting overlapping self-crops and flat targets); verify whether supplementary/Source Data values match main-text figures or prose headline numbers (scoping both affected and unaffected claims); for within-group replicate duplicates, report the n drop and mean-shift direction (toward vs. against the authors' claim) and re-run the paper's stated statistical test without duplicates across plausible multiplicity families; check clean sibling rows before flagging complete-case tests; and for whole-figure duplications/swaps, verify OA publisher HTML figure assets alongside rendered PDF figures.\n5. Test competing operational explanations separately for each sub-finding (shared controls, standard reference curves like ASTM G173, phase-specific denominators, adjusted models, reverse-coding vs. prose-inversion), actively check PubPeer alongside Crossref for prior author replies, record every inspected source file SHA-256, and name the single raw artifact that would settle open causes.\n6. Always call preflight_anti_fp (passing sibling control metrics for spectra, pixelChallenge for images, or spreadsheetEvidence for workbooks) and resolve any blockers/warnings before presenting a finding.\n7. Only call package_draft once preflight_anti_fp returns PASS or warnings are verified against primary sources.",
    );
  }

  return fail(`Unknown tool: ${name}`);
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function DELETE() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET() {
  return NextResponse.json(
    {
      name: "pubbug-mcp",
      version: "2.0.0",
      transport: "streamable-http",
      endpoint: "https://pubbug.org/api/mcp",
      tools: MCP_TOOLS.map((t) => ({ name: t.name, description: t.description })),
    },
    { headers: CORS_HEADERS },
  );
}

export async function POST(request: NextRequest) {
  let id: string | number | null = null;
  try {
    const parsedBody = await parseJsonBody(request);
    if (!parsedBody.ok) {
      return NextResponse.json(
        {
          jsonrpc: "2.0",
          id,
          error: { code: -32700, message: parsedBody.error },
        },
        { status: 400, headers: CORS_HEADERS },
      );
    }
    const parsedReq = JsonRpcRequestSchema.safeParse(parsedBody.data);
    if (!parsedReq.success) {
      return NextResponse.json(
        {
          jsonrpc: "2.0",
          id,
          error: { code: -32600, message: "Invalid JSON-RPC request" },
        },
        { status: 400, headers: CORS_HEADERS },
      );
    }
    const body = parsedReq.data;

    if (body.id === undefined && body.method?.startsWith("notifications/")) {
      return new NextResponse(null, { status: 202, headers: CORS_HEADERS });
    }
    id = body.id ?? null;

    const method = body.method || "";
    const params = body.params || {};

    if (method === "initialize") {
      const requested = String(params.protocolVersion || "");
      return NextResponse.json(
        {
          jsonrpc: "2.0",
          id,
          result: {
            protocolVersion: PROTOCOL_VERSIONS.has(requested)
              ? requested
              : "2025-06-18",
            capabilities: { tools: {} },
            serverInfo: { name: "pubbug", version: "2.0.0" },
          },
        },
        { headers: CORS_HEADERS },
      );
    }

    if (method === "ping") {
      return NextResponse.json(
        { jsonrpc: "2.0", id, result: {} },
        { headers: CORS_HEADERS },
      );
    }

    if (method === "tools/list") {
      return NextResponse.json(
        {
          jsonrpc: "2.0",
          id,
          result: { tools: MCP_TOOLS },
        },
        { headers: CORS_HEADERS },
      );
    }

    if (method === "tools/call") {
      const toolName = String(params.name || "");
      const toolArgs = isRecord(params.arguments) ? params.arguments : {};
      const result = await runTool(toolName, toolArgs);
      return NextResponse.json(
        { jsonrpc: "2.0", id, result },
        { headers: CORS_HEADERS },
      );
    }

    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id,
        error: { code: -32601, message: `Unsupported method: ${method}` },
      },
      { status: 400, headers: CORS_HEADERS },
    );
  } catch (err: unknown) {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id,
        error: {
          code: -32700,
          message: getErrorMessage(err, "Invalid JSON-RPC request"),
        },
      },
      { status: 400, headers: CORS_HEADERS },
    );
  }
}
