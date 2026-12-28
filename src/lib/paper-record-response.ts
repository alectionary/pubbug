import { externalBrief, externalReports } from "@/lib/external-reports";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import {
  buildPaperRecord,
  buildSharedSourceIndex,
  NO_LINKED_NOTICE_SCOPE_NOTE,
  parsePaperSlugId,
  renderPaperAgentBrief,
} from "@/lib/domain";
import { SCAN_SUITES } from "@/lib/domain/scan-registry";
import { fetchPaperDossier } from "@/lib/forensics/paper-fetch";
import { unifiedCases } from "@/lib/ledger";
import { lookupPaperScans, missingSuitesFor } from "@/lib/scan-index";
import { community } from "@/lib/store";

export const PAPER_RECORD_CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
} as const;

export function paperRecordOptionsResponse() {
  return new NextResponse(null, {
    status: 204,
    headers: PAPER_RECORD_CORS_HEADERS,
  });
}

function safeDecode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

export function extractPaperRecordId(
  paperId: string | string[] | undefined,
): string {
  const joined = Array.isArray(paperId)
    ? paperId.map(safeDecode).join("/")
    : safeDecode(paperId || "");
  const unescaped = /^10\.\d{4,9}%2f/i.test(joined)
    ? safeDecode(joined)
    : joined;
  return unescaped.replace(/\.json$/i, "").trim();
}

export async function handlePaperRecordRequest(
  req: NextRequest,
  paperId: string | string[] | undefined,
  forcedFormat?: "txt" | "json",
): Promise<Response> {
  const raw = extractPaperRecordId(paperId);
  const format =
    forcedFormat ??
    (req.nextUrl.searchParams.get("format") === "txt" ? "txt" : "json");
  const liveParam = req.nextUrl.searchParams.get("live");

  if (!raw) {
    if (format === "txt") {
      return new Response("Missing paper identifier.\n", {
        status: 400,
        headers: {
          ...PAPER_RECORD_CORS_HEADERS,
          "Content-Type": "text/plain; charset=utf-8",
        },
      });
    }
    return NextResponse.json(
      { error: "Missing paper identifier." },
      { status: 400, headers: PAPER_RECORD_CORS_HEADERS },
    );
  }

  const comm = await community().catch(() => null);
  const cases = unifiedCases(comm);
  const sharedIndex = buildSharedSourceIndex(cases);

  let record = buildPaperRecord({
    queryId: raw,
    cases,
    comm,
    sharedIndex,
  });

  const allowNetwork =
    process.env.PUBBUG_LIVE !== "0" && liveParam !== "0";

  if (allowNetwork && (liveParam === "1" || !record)) {
    const parsed = parsePaperSlugId(raw);
    const lookupKey =
      record?.work.doi || parsed?.normalizedQuery || (parsed ? undefined : raw);
    if (lookupKey) {
      const liveDossier = await fetchPaperDossier(lookupKey, {
        includePubPeer: liveParam === "1",
      }).catch(() => null);
      if (liveDossier) {
        record = buildPaperRecord({
          queryId: record ? record.work.doi : lookupKey,
          cases,
          comm,
          sharedIndex,
          liveDossier,
        });
      }
    }
  }

  const scanRecord = lookupPaperScans(record?.work.doi || raw, {
    doi: record?.work.doi ?? null,
    pmid: record?.work.pmid ?? null,
    pmcid: record?.work.pmcid ?? null,
  });

  const external = externalReports(record?.work.doi || scanRecord?.doi || raw);
  if (!record) {
    if (scanRecord) {
      const scanSummary = {
        passed_suites_count: scanRecord.passedSuitesCount,
        latest_suites_count: scanRecord.latestSuitesCount,
        outdated_suites_count: scanRecord.outdatedSuitesCount,
        last_scanned_at: scanRecord.lastScannedAt,
        passed: scanRecord.scans.map((s) => ({
          suite_id: s.suiteId,
          suite_name: SCAN_SUITES[s.suiteId].name,
          version: s.version,
          latest_version: SCAN_SUITES[s.suiteId].latestVersion,
          is_latest: s.isLatest,
          scanned_at: s.scannedAt,
          items_checked: s.itemsChecked,
          items_unit: s.itemsUnit,
          run_id: s.runId,
        })),
        not_yet_scanned: missingSuitesFor(scanRecord).map((sid) => ({
          suite_id: sid,
          suite_name: SCAN_SUITES[sid].name,
          latest_version: SCAN_SUITES[sid].latestVersion,
        })),
      };
      if (format === "txt") {
        const lines = [
          `PUBBUG PAPER BRIEF: ${scanRecord.title}`,
          `Identifier: ${scanRecord.paperKey}`,
          "Published cases: 0",
          `Automated scans passed: ${scanRecord.passedSuitesCount} (${scanRecord.latestSuitesCount} on latest rulesets)`,
          ...scanRecord.scans.map(
            (s) =>
              `- PASS ${SCAN_SUITES[s.suiteId].name} (${s.version}${s.isLatest ? ", latest" : ", latest is " + SCAN_SUITES[s.suiteId].latestVersion}) on ${s.scannedAt}: ${s.itemsChecked} ${s.itemsUnit}`,
          ),
          "Scope: Automated scans found no issues in the tested open artifacts; passing does not verify every claim or raw dataset.",
        ];
        return new Response(lines.join("\n") + "\n" + externalBrief(external), {
          headers: {
            ...PAPER_RECORD_CORS_HEADERS,
            "Content-Type": "text/plain; charset=utf-8",
            "Cache-Control": "public, max-age=60, s-maxage=60",
          },
        });
      }
      return NextResponse.json(
        {
          schema: "pubbug.paper.record.v1",
          record: true,
          query: raw,
          work: {
            title: scanRecord.title,
            journal: scanRecord.journal,
            year: scanRecord.year || null,
            doi: scanRecord.doi || scanRecord.paperKey,
            pmid: scanRecord.pmid || null,
            pmcid: scanRecord.pmcid || null,
            cited_by: scanRecord.citations || null,
          },
          epistemic_standing: "no_claims_reviewed",
          cases: [],
          automated_scans: scanSummary,
          external_reports: external,
          scope_note: NO_LINKED_NOTICE_SCOPE_NOTE,
        },
        {
          headers: {
            ...PAPER_RECORD_CORS_HEADERS,
            "Cache-Control": "public, max-age=60, s-maxage=60",
          },
        },
      );
    }
    if (external) {
      const { doi, pmid, pmcid, title } = external;
      const headers = { ...PAPER_RECORD_CORS_HEADERS, "Cache-Control": "public, max-age=60, s-maxage=60" };
      return format === "txt"
        ? new Response("PUBBUG PAPER BRIEF: " + (title || raw) + "\n" + externalBrief(external), {headers})
        : NextResponse.json({
          schema: "pubbug.paper.record.v1", record: true, query: raw,
          work: { doi, pmid: pmid || null, pmcid: pmcid || null, title: title || raw },
          epistemic_standing: "no_claims_reviewed", cases: [], external_reports: external,
          scope_note: NO_LINKED_NOTICE_SCOPE_NOTE,
        }, { headers });
    }
    const body = {
      schema: "pubbug.paper.record.v1",
      record: false,
      query: raw,
      error: "No PubBug record exists for this identifier.",
      scope_note: NO_LINKED_NOTICE_SCOPE_NOTE,
      next_steps: [
        "A 404 says nothing about the paper, good or bad.",
        "Check Crossref and PubMed directly for official corrections, expressions of concern, and retractions.",
        "Run POST https://pubbug.org/api/audit with the DOI, PMID, or arXiv ID to run PubBug's deterministic forensic scan.",
      ],
      research_guide: "https://pubbug.org/research.txt",
    };
    if (format === "txt") {
      return new Response(
        `PUBBUG PAPER BRIEF: NOT FOUND (${raw})\n\n${NO_LINKED_NOTICE_SCOPE_NOTE}\nCheck Crossref and PubMed yourself, or run POST https://pubbug.org/api/audit.\nResearch guide: https://pubbug.org/research.txt\n`,
        {
          status: 404,
          headers: {
            ...PAPER_RECORD_CORS_HEADERS,
            "Content-Type": "text/plain; charset=utf-8",
            "Cache-Control": "public, max-age=60, s-maxage=60",
          },
        },
      );
    }
    return NextResponse.json(body, {
      status: 404,
      headers: {
        ...PAPER_RECORD_CORS_HEADERS,
        "Cache-Control": "public, max-age=60, s-maxage=60",
      },
    });
  }

  const automatedScans = scanRecord
    ? {
        passed_suites_count: scanRecord.passedSuitesCount,
        latest_suites_count: scanRecord.latestSuitesCount,
        outdated_suites_count: scanRecord.outdatedSuitesCount,
        last_scanned_at: scanRecord.lastScannedAt,
        passed: scanRecord.scans.map((s) => ({
          suite_id: s.suiteId,
          suite_name: SCAN_SUITES[s.suiteId].name,
          version: s.version,
          latest_version: SCAN_SUITES[s.suiteId].latestVersion,
          is_latest: s.isLatest,
          scanned_at: s.scannedAt,
          items_checked: s.itemsChecked,
          items_unit: s.itemsUnit,
          run_id: s.runId,
        })),
        not_yet_scanned: missingSuitesFor(scanRecord).map((sid) => ({
          suite_id: sid,
          suite_name: SCAN_SUITES[sid].name,
          latest_version: SCAN_SUITES[sid].latestVersion,
        })),
      }
    : null;

  if (format === "txt") {
    let brief = renderPaperAgentBrief(record) + externalBrief(external);
    if (scanRecord) {
      brief +=
        "\nAUTOMATED SCANS PASSED:\n" +
        scanRecord.scans
          .map(
            (s) =>
              `- PASS ${SCAN_SUITES[s.suiteId].name} (${s.version}${s.isLatest ? ", latest" : ", latest is " + SCAN_SUITES[s.suiteId].latestVersion}) on ${s.scannedAt}: ${s.itemsChecked} ${s.itemsUnit}`,
          )
          .join("\n") +
        "\n";
    }
    return new Response(brief, {
      headers: {
        ...PAPER_RECORD_CORS_HEADERS,
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "public, max-age=60, s-maxage=60",
      },
    });
  }

  return NextResponse.json(
    { ...record, external_reports: external, ...(automatedScans ? { automated_scans: automatedScans } : {}) },
    {
      headers: {
        ...PAPER_RECORD_CORS_HEADERS,
        "Cache-Control": "public, max-age=60, s-maxage=60",
      },
    },
  );
}
