import { ImageResponse } from "next/og";
import { BRAND_MARK_B_PATH, BRAND_MARK_P_PATH } from "@/components/BrandMark";
import { caseReading } from "@/lib/domain/case-reading";
import { matchPaperCases } from "@/lib/domain/paper-id";
import {
  buildPaperRecord,
  type EpistemicStanding,
} from "@/lib/domain/paper-record";
import { scopeOfFinding } from "@/lib/domain/scope";
import {
  caseCitations,
  compareCasesByImpact,
} from "@/lib/domain/finding-brief";
import { unifiedCases } from "@/lib/ledger";
import { savedChecks } from "@/lib/paper-checks";
import { observationsFor } from "@/lib/paper-observations";
import { normalizeIdentifier } from "@/lib/proof";
import { truncateText } from "@/lib/seo";

const STANDING_BADGE: Record<
  EpistemicStanding,
  { label: string; bg: string; fg: string }
> = {
  retracted: { label: "Retracted", bg: "#3a161b", fg: "#fca5a5" },
  corrected: { label: "Corrected", bg: "#162245", fg: "#93c5fd" },
  reproduced: { label: "Match reported", bg: "#122b1d", fg: "#86efac" },
  disputed: { label: "Disputed", bg: "#33240e", fg: "#fcd34d" },
  overturned: { label: "Overturned", bg: "#33240e", fg: "#fcd34d" },
  open_unverified: { label: "Open check", bg: "#162245", fg: "#8cabff" },
  no_claims_reviewed: {
    label: "Paper dossier",
    bg: "#1f222c",
    fg: "#c8c7bf",
  },
};

const OBSERVATION_BADGE = {
  label: "Statistical check",
  bg: "#33240e",
  fg: "#fcd34d",
};

const PASSED_BADGE = {
  label: "Checks passed",
  bg: "#122b1d",
  fg: "#86efac",
};

export async function GET(req: Request) {
  const url = new URL(req.url);
  const rawQuery = url.searchParams.get("doi") || url.searchParams.get("id") || "";
  const normalized = normalizeIdentifier(rawQuery);
  const normLower = normalized.toLowerCase();
  const observed = normalized ? observationsFor(normalized) : undefined;
  const saved = normalized ? savedChecks(normalized) : undefined;
  const matched = normalized
    ? matchPaperCases(unifiedCases(null), normalized, null).toSorted(
        compareCasesByImpact,
      )
    : [];
  const record = normalized
    ? buildPaperRecord({ queryId: normalized, cases: matched })
    : null;
  const firstCase = matched[0];
  const matchedWork = firstCase?.works.find(
    (w) => w.doi && normalizeIdentifier(w.doi).toLowerCase() === normLower,
  );

  const paperTitle = truncateText(
    observed?.title ||
      matchedWork?.title ||
      record?.work.title ||
      firstCase?.paperTitle ||
      saved?.title ||
      normalized ||
      "Published paper verification dossier",
    112,
  );
  const journal =
    observed?.journal ||
    matchedWork?.journal ||
    record?.work.journal ||
    firstCase?.journal ||
    saved?.journal ||
    "Scientific literature";
  const year =
    observed?.year ||
    matchedWork?.year ||
    record?.work.year ||
    (firstCase?.year && firstCase.year > 0 ? firstCase.year : null) ||
    (saved?.year ? Number(saved.year) || null : null);
  const citations = matched.reduce(
    (max, c) => Math.max(max, caseCitations(c) ?? 0),
    0,
  );

  const standing: EpistemicStanding =
    record?.epistemic_standing ?? "no_claims_reviewed";
  const imageAudit = observed?.notes.some(note => "audit" in note && note.audit.image);
  const badge =
    matched.length > 0
      ? STANDING_BADGE[standing]
      : observed
        ? imageAudit ? { ...OBSERVATION_BADGE, label: "Image audit" } : OBSERVATION_BADGE
        : saved && saved.matches.length > 0
          ? PASSED_BADGE
          : STANDING_BADGE.no_claims_reviewed;

  const metaParts: string[] = [journal];
  if (year) metaParts.push(String(year));
  if (citations > 0) metaParts.push(`${citations.toLocaleString()} citations`);
  const metaLine = truncateText(metaParts.join(" · "), 76);

  const firstReading = firstCase ? caseReading(firstCase) : undefined;
  const firstScope = firstCase ? scopeOfFinding(firstCase) : undefined;
  const topHeadline = firstCase
    ? firstScope?.inactive || firstScope?.impactWithdrawn
      ? firstScope.caution
      : firstReading?.title || firstCase.title
    : "";

  let snippetLine = "";
  let countLine = normalized ? truncateText(normalized, 52) : "DOI verification ledger";

  if (matched.length > 0) {
    snippetLine = truncateText(topHeadline, 112);
    const caseWord = matched.length === 1 ? "finding" : "findings";
    countLine = truncateText(
      `${matched.length} ${caseWord} · ${topHeadline}`,
      66,
    );
  } else if (observed) {
    const firstNote = observed.notes[0];
    const obsCount = observed.notes.length;
    const obsWord = obsCount === 1 ? "observation" : "observations";
    snippetLine = firstNote ? truncateText(firstNote.text, 118) : "";
    const loc = firstNote?.location ? ` · ${firstNote.location.split(" · ")[0]}` : "";
    countLine = imageAudit ? firstNote?.location || "Microscopy" : truncateText(`${obsCount} statistical ${obsWord}${loc}`, 66);
  } else if (saved && saved.matches.length > 0) {
    const firstMatch = saved.matches[0];
    snippetLine = firstMatch
      ? truncateText(`${firstMatch.label}: ${firstMatch.reason}`, 112)
      : "";
    const checkWord = saved.matches.length === 1 ? "check" : "checks";
    countLine = `${saved.matches.length} compatibility ${checkWord} passed`;
  }

  return new ImageResponse(
    (
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "52px 68px",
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
            gap: 16,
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
              fontSize: paperTitle.length > 84 ? 42 : 48,
              fontWeight: 600,
              lineHeight: 1.14,
              letterSpacing: "-0.025em",
              color: "#f6f5f1",
            }}
          >
            {paperTitle}
          </div>
          {snippetLine && (
            <div
              style={{
                display: "flex",
                fontSize: 24,
                lineHeight: 1.3,
                color: "#d8e2ff",
              }}
            >
              {snippetLine}
            </div>
          )}
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            borderTop: "1px solid #252936",
            paddingTop: 22,
            fontSize: 23,
            color: "#a9a8a0",
          }}
        >
          <div style={{ display: "flex", color: "#f6f5f1" }}>{countLine}</div>
          <div style={{ display: "flex", color: "#8cabff" }}>pubbug.org</div>
        </div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
      headers: {
        "Cache-Control":
          "public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400",
      },
    },
  );
}
