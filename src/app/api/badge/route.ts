import type { NextRequest } from "next/server";
import { casesByDoi } from "@/lib/ledger";
import { community } from "@/lib/store";
import { normalizeIdentifier } from "@/lib/proof";
import { formatScanBadgeSummary, lookupPaperScans } from "@/lib/scan-index";

export const dynamic = "force-dynamic";

function escapeXml(s: string) {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export async function GET(req: NextRequest) {
  const raw = req.nextUrl.searchParams.get("doi") || req.nextUrl.searchParams.get("id") || "";
  const norm = normalizeIdentifier(raw).toLowerCase();
  const data = await community().catch(() => null);
  const findings = raw ? casesByDoi(raw, data) : [];
  const commComments = raw
    ? (data?.comments || []).filter(
        (e) => normalizeIdentifier(e.comment.doi).toLowerCase() === norm,
      )
    : [];
  const scanRecord = raw ? lookupPaperScans(raw) : null;

  const parts = [];
  if (findings.length) parts.push(findings.length + (findings.length === 1 ? " finding" : " findings"));
  if (findings.some(c=>c.corrected)) parts.push("corrected");
  if (findings.some(c=>c.challenges)) parts.push("challenged");
  if (!findings.length && scanRecord && scanRecord.passedSuitesCount > 0) {
    parts.push(formatScanBadgeSummary(scanRecord));
  }
  if (commComments.length) parts.push(commComments.length + (commComments.length === 1 ? " comment" : " comments"));
  if (!data && !scanRecord) parts.push("community unavailable");
  const status = parts.join(" · ") || "no reports";
  const color = findings.length ? "#1d4ed8" : scanRecord && scanRecord.passedSuitesCount > 0 ? "#15803d" : "#4d626b";

  const left = "PubBug";
  const leftW = 58;
  const rightW = Math.max(76, status.length * 6.7 + 18);
  const totalW = Math.round(leftW + rightW);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="22" role="img" aria-label="${escapeXml(left + ": " + status)}">
  <linearGradient id="g" x2="0" y2="100%">
    <stop offset="0" stop-color="#fff" stop-opacity=".1"/>
    <stop offset="1" stop-opacity=".1"/>
  </linearGradient>
  <clipPath id="r"><rect width="${totalW}" height="22" rx="4" fill="#fff"/></clipPath>
  <g clip-path="url(#r)">
    <rect width="${leftW}" height="22" fill="#09090b"/>
    <rect x="${leftW}" width="${Math.round(rightW)}" height="22" fill="${color}"/>
    <rect width="${totalW}" height="22" fill="url(#g)"/>
  </g>
  <g fill="#fff" text-anchor="middle" font-family="system-ui,-apple-system,sans-serif" font-size="11" font-weight="600">
    <text x="${leftW / 2}" y="15">${escapeXml(left)}</text>
    <text x="${leftW + rightW / 2}" y="15">${escapeXml(status)}</text>
  </g>
</svg>`;

  return new Response(svg, {
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "public, s-maxage=300",
    },
  });
}
