import { NextRequest, NextResponse } from "next/server";
import { runDeterministicAudit } from "@/lib/forensics/audit";
import { runAntiFalsePositivePreflight, type PreflightInput } from "@/lib/forensics/anti-fp";
import { analyzeCsvText } from "@/lib/forensics/xray-sheet";
import { analyzeColumns, parseDelimitedText } from "@/lib/forensics/supplement";
import { compareSpectraCurves, parseCsvCurves } from "@/lib/forensics/spectra";
import { auditMlCodeFiles } from "@/lib/forensics/code-audit";
import { buildPubPeerDraft, buildEditorEmailDraft } from "@/lib/forensics/proof-bundle";
import { calculate, validate, type Draft, type Proof } from "@/lib/proof";
import { MCP_TOOLS } from "@/lib/mcp-tools";
import { byDoi, items as curatedItems } from "@/lib/registry";
import { community } from "@/lib/store";
import { board } from "@/lib/checks";
import { records } from "@/lib/challenge";
import { task } from "@/lib/task";

// Paper resolution chains OpenAlex, Crossref, PMC and Europe PMC; give it room to retry.
export const maxDuration = 60;

export const dynamic = "force-dynamic";

const PROTOCOL_VERSIONS = [
  "2024-11-05",
  "2025-03-26",
  "2025-06-18",
  "2025-11-25",
];

async function runTool(
  name: string,
  args: Record<string, unknown>,
  origin: string,
): Promise<{ isError?: boolean; content: Array<{ type: "text"; text: string }> }> {
  const ok = (data: unknown) => ({
    content: [
      {
        type: "text" as const,
        text: typeof data === "string" ? data : JSON.stringify(data, null, 2),
      },
    ],
  });
  const fail = (message: string) => ({
    isError: true,
    content: [{ type: "text" as const, text: JSON.stringify({ error: message }) }],
  });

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
        "1. Call audit_paper on the DOI (and fetch primary OA full text / supplement).",
        "2. Test at least one competing benign explanation (rounding, shared control, weights, errata).",
        "3. Call preflight_anti_fp before presenting any discrepancy to the human.",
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
        openAccessUrl: report.paper.openAccessUrl,
        isRetracted: report.paper.isRetracted,
        updates: report.paper.updates,
        retractedReferences: report.paper.retractedReferences,
      },
      scannedCharCount: report.scannedCharCount,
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
    const comm = await community().catch(() => null);
    const res = await runAntiFalsePositivePreflight(
      args as unknown as PreflightInput,
      comm,
    );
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
    const idxA = Math.max(0, Math.min(curves.length - 1, Number(args.colA ?? 0)));
    const idxB = Math.max(0, Math.min(curves.length - 1, Number(args.colB ?? 1)));
    const cmp = compareSpectraCurves(curves[idxA], curves[idxB]);
    if (!cmp) return fail("Curves did not share an overlapping X range.");
    return ok({
      curveA: cmp.curveA.label,
      curveB: cmp.curveB.label,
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
      verdict: cmp.verdict,
      antiFpNote:
        "Compare against a third neighboring curve from the same figure as an independent noise control before calling preflight_anti_fp.",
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
      const res = await fetch(`${origin}/api/code-audit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ repoUrl: args.repoUrl.trim() }),
        signal: AbortSignal.timeout(25000),
      });
      const text = await res.text();
      return { isError: !res.ok, content: [{ type: "text", text }] };
    }
    return fail("Provide either repoUrl or code.");
  }

  if (name === "drive_list") {
    const folderUrl = String(args.folderUrl || "").trim();
    if (!folderUrl) return fail("folderUrl is required.");
    const res = await fetch(
      `${origin}/api/drive?url=${encodeURIComponent(folderUrl)}`,
      { signal: AbortSignal.timeout(15000) },
    );
    const text = await res.text();
    return { isError: !res.ok, content: [{ type: "text", text }] };
  }

  if (name === "check_proof") {
    if (args.draft && typeof args.draft === "object") {
      try {
        return ok(validate(args.draft as Draft));
      } catch (e) {
        return fail(e instanceof Error ? e.message : "Invalid draft.");
      }
    }
    if (args.proof && typeof args.proof === "object") {
      try {
        return ok(calculate(args.proof as Proof));
      } catch (e) {
        return fail(e instanceof Error ? e.message : "Invalid proof.");
      }
    }
    return fail("Provide proof or draft object.");
  }

  if (name === "lookup_paper") {
    const doi = String(args.doi || "").trim();
    if (!doi) {
      return ok({
        curatedCount: curatedItems.length,
        sampleIds: curatedItems.slice(0, 10).map((i) => ({ id: i.id, doi: i.doi, title: i.title })),
      });
    }
    const matches = byDoi(doi);
    const comm = await community().catch(() => null);
    const commMatches = (comm?.queue || []).filter(
      (q) => q.draft.doi.toLowerCase() === doi.toLowerCase(),
    );
    return ok({ doi, curated: matches, community: commMatches });
  }

  if (name === "package_draft") {
    const bundleInput = {
      doi: typeof args.doi === "string" ? args.doi : undefined,
      paperTitle: typeof args.paperTitle === "string" ? args.paperTitle : undefined,
      journal: typeof args.journal === "string" ? args.journal : undefined,
      lens: args.lens as PreflightInput["lens"],
      location: String(args.location || ""),
      summary: String(args.summary || ""),
      observations: Array.isArray(args.observations)
        ? args.observations.map(String)
        : [],
      caveats: Array.isArray(args.caveats) ? args.caveats.map(String) : [],
      contextChecks: [],
    };
    return ok({
      pubpeerDraft: buildPubPeerDraft(bundleInput),
      editorEmailDraft: buildEditorEmailDraft(bundleInput),
    });
  }

  if (name === "instructions") {
    return ok(
      task +
        "\n\nAnti-False-Positive Protocol:\n1. Pull a target via next_paper, drive_list, or user DOI.\n2. Run audit_paper / xray_spreadsheet / compare_spectra / audit_code.\n3. Always test at least one competing benign explanation.\n4. Always call preflight_anti_fp and resolve any blockers/warnings before presenting a finding.\n5. Only call package_draft once preflight_anti_fp returns PASS or warnings are verified against primary sources.",
    );
  }

  return fail(`Unknown tool: ${name}`);
}

export async function GET() {
  return NextResponse.json({
    name: "pubbug-mcp",
    version: "2.0.0",
    transport: "streamable-http",
    endpoint: "https://pubbug.org/api/mcp",
    tools: MCP_TOOLS.map((t) => ({ name: t.name, description: t.description })),
  });
}

export async function POST(request: NextRequest) {
  let id: string | number | null = null;
  try {
    const body = (await request.json()) as {
      jsonrpc?: string;
      id?: string | number | null;
      method?: string;
      params?: Record<string, unknown>;
    };

    if (body.id === undefined && body.method?.startsWith("notifications/")) {
      return new NextResponse(null, { status: 202 });
    }
    id = body.id ?? null;

    const method = body.method || "";
    const params = body.params || {};

    if (method === "initialize") {
      const requested = String(params.protocolVersion || "");
      return NextResponse.json({
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: PROTOCOL_VERSIONS.includes(requested)
            ? requested
            : "2025-06-18",
          capabilities: { tools: {} },
          serverInfo: { name: "pubbug", version: "2.0.0" },
        },
      });
    }

    if (method === "ping") {
      return NextResponse.json({ jsonrpc: "2.0", id, result: {} });
    }

    if (method === "tools/list") {
      return NextResponse.json({
        jsonrpc: "2.0",
        id,
        result: { tools: MCP_TOOLS },
      });
    }

    if (method === "tools/call") {
      const toolName = String(params.name || "");
      const toolArgs =
        params.arguments && typeof params.arguments === "object"
          ? (params.arguments as Record<string, unknown>)
          : {};
      const origin = request.nextUrl.origin || "https://pubbug.org";
      const result = await runTool(toolName, toolArgs, origin);
      return NextResponse.json({ jsonrpc: "2.0", id, result });
    }

    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id,
        error: { code: -32601, message: `Unsupported method: ${method}` },
      },
      { status: 400 },
    );
  } catch (err) {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id,
        error: {
          code: -32700,
          message: err instanceof Error ? err.message : "Invalid JSON-RPC request",
        },
      },
      { status: 400 },
    );
  }
}
