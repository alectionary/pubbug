import type { NextRequest } from "next/server";
import { byDoi } from "@/lib/registry";
import { leads } from "@/lib/checks";
import { community } from "@/lib/store";
import { normalizeIdentifier } from "@/lib/proof";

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
  const curated = raw ? byDoi(raw) : [];
  const data = await community().catch(() => null);
  const commFindings = raw
    ? (data?.queue || []).filter(
        (e) => normalizeIdentifier(e.draft.doi).toLowerCase() === norm,
      )
    : [];
  const commComments = raw
    ? (data?.comments || []).filter(
        (e) => normalizeIdentifier(e.comment.doi).toLowerCase() === norm,
      )
    : [];

  const openChecks = raw
    ? leads.filter((c) => normalizeIdentifier(c.doi).toLowerCase() === norm)
    : [];
  const totalFindings = curated.length + commFindings.length;
  const totalChecks = openChecks.length;
  const totalComments = commComments.length;
  const corrected = curated.some((c) => c.corrected);

  let status = "no reports";
  let color = "#4d626b";
  if (totalFindings > 0 && totalComments > 0) {
    status = `${totalFindings} finding${totalFindings === 1 ? "" : "s"} · ${totalComments} comment${totalComments === 1 ? "" : "s"}`;
    color = corrected ? "#1d4ed8" : "#b45309";
  } else if (totalFindings > 0) {
    status = corrected
      ? `${totalFindings} finding${totalFindings === 1 ? "" : "s"} (corrected)`
      : `${totalFindings} reproducible finding${totalFindings === 1 ? "" : "s"}`;
    color = corrected ? "#1d4ed8" : "#b45309";
  } else if (totalChecks > 0 && totalComments > 0) {
    status = `${totalChecks} open check${totalChecks === 1 ? "" : "s"} · ${totalComments} comment${totalComments === 1 ? "" : "s"}`;
    color = "#b45309";
  } else if (totalChecks > 0) {
    status = `${totalChecks} open check${totalChecks === 1 ? "" : "s"}`;
    color = "#b45309";
  } else if (totalComments > 0) {
    status = `${totalComments} community comment${totalComments === 1 ? "" : "s"}`;
    color = "#006553";
  }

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
