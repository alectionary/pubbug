import { ImageResponse } from "next/og";
import { BRAND_MARK_B_PATH, BRAND_MARK_P_PATH } from "@/components/BrandMark";
import {
  buildPaperRecord,
  type EpistemicStanding,
} from "@/lib/domain/paper-record";
import { partitionPaperFindings } from "@/lib/domain/finding-brief";
import { casesByDoi } from "@/lib/ledger";
import { normalizeIdentifier } from "@/lib/proof";
import { truncateText } from "@/lib/seo";

const STANDING_BADGE: Record<
  EpistemicStanding,
  { label: string; bg: string; fg: string }
> = {
  retracted: { label: "Retracted", bg: "#3a161b", fg: "#fca5a5" },
  corrected: { label: "Corrected", bg: "#162245", fg: "#93c5fd" },
  reproduced: { label: "Reproduced", bg: "#122b1d", fg: "#86efac" },
  disputed: { label: "Disputed", bg: "#33240e", fg: "#fcd34d" },
  overturned: { label: "Overturned", bg: "#33240e", fg: "#fcd34d" },
  open_unverified: { label: "Open check", bg: "#162245", fg: "#8cabff" },
  no_claims_reviewed: {
    label: "Paper dossier",
    bg: "#1f222c",
    fg: "#c8c7bf",
  },
};

export async function GET(req: Request) {
  const url = new URL(req.url);
  const rawQuery = url.searchParams.get("doi") || url.searchParams.get("id") || "";
  const normalized = normalizeIdentifier(rawQuery);
  const matched = normalized ? casesByDoi(normalized, null) : [];
  const record = normalized
    ? buildPaperRecord({ queryId: normalized, cases: matched })
    : null;
  const { headline, diagnostic } = partitionPaperFindings(matched);

  const paperTitle = truncateText(
    record?.work.title ||
      matched[0]?.paperTitle ||
      normalized ||
      "Published paper verification dossier",
    118,
  );
  const journal =
    record?.work.journal || matched[0]?.journal || "Scientific literature";
  const year =
    record?.work.year ||
    (matched[0]?.year && matched[0].year > 0 ? matched[0].year : null);
  const citations = matched.reduce(
    (max, c) =>
      Math.max(
        max,
        c.triage?.downstreamImpact.totalCitations ?? c.works[0]?.citations ?? 0,
      ),
    0,
  );
  const standing: EpistemicStanding =
    record?.epistemic_standing ?? "no_claims_reviewed";
  const badge = STANDING_BADGE[standing];

  const metaParts: string[] = [journal];
  if (year) metaParts.push(String(year));
  if (citations > 0) metaParts.push(`${citations.toLocaleString()} citations`);
  const metaLine = truncateText(metaParts.join(" · "), 72);

  const countLine =
    matched.length > 0
      ? `${headline.length} headline · ${diagnostic.length} diagnostic`
      : normalized
        ? truncateText(normalized, 52)
        : "DOI verification ledger";

  return new ImageResponse(
    (
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "56px 68px",
          width: "100%",
          height: "100%",
          background: "#0b0d12",
          color: "#f6f5f1",
          borderTop: "10px solid #2f5cf0",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 14,
              fontSize: 28,
              fontWeight: 700,
              color: "#f6f5f1",
            }}
          >
            <svg
              width="32"
              height="32"
              viewBox="0 0 100 100"
              fill="#f6f5f1"
              style={{ display: "flex" }}
            >
              <path d={BRAND_MARK_P_PATH} />
              <path fillRule="evenodd" d={BRAND_MARK_B_PATH} />
            </svg>
            <span>PubBug</span>
          </div>
          <div
            style={{
              display: "flex",
              fontSize: 22,
              fontWeight: 600,
              color: badge.fg,
              background: badge.bg,
              padding: "8px 18px",
              borderRadius: 999,
            }}
          >
            {badge.label}
          </div>
        </div>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 18,
          }}
        >
          <div
            style={{
              display: "flex",
              fontSize: 24,
              color: "#a9a8a0",
            }}
          >
            {metaLine}
          </div>
          <div
            style={{
              display: "flex",
              fontSize: 50,
              fontWeight: 600,
              lineHeight: 1.15,
              letterSpacing: "-0.025em",
              color: "#f6f5f1",
            }}
          >
            {paperTitle}
          </div>
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            borderTop: "1px solid #252936",
            paddingTop: 22,
            fontSize: 24,
            color: "#a9a8a0",
          }}
        >
          <div style={{ display: "flex", color: "#f6f5f1" }}>{countLine}</div>
          <div style={{ display: "flex", color: "#8cabff" }}>pubbug.org</div>
        </div>
      </div>
    ),
    { width: 1200, height: 630 },
  );
}
