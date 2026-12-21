import { reviewCalculations, type CalculationReview } from "./calculation-review";
export const PREFLIGHT_SCHEMA = "pubbug.preflight.v1" as const;
export const PREFLIGHT_RULE_PACK_VERSION = "1.0.0" as const;
export const PREFLIGHT_ISOLATION_GUARANTEE =
  "zero-retention-no-public-ledger-write" as const;

export type PreflightPrivacyMode = "local-browser" | "local-cli" | "journal-ci";

export type PreflightFinding = {
  file: string;
  kind: "spreadsheet" | "prng" | "jats-xml" | "arithmetic" | "statcheck" | "grim" | "code";
  severity: "HIGH" | "MEDIUM" | "LOW";
  location: string;
  detail: string;
  ruleId?: string;
};

export type PreflightFileHash = {
  file: string;
  sha256: string;
  bytes: number;
};

export type PreflightReceipt = {
  schema: typeof PREFLIGHT_SCHEMA;
  rulePackVersion: typeof PREFLIGHT_RULE_PACK_VERSION;
  checkedAtUtc: string;
  privacyMode: PreflightPrivacyMode;
  isolationGuarantee: typeof PREFLIGHT_ISOLATION_GUARANTEE;
  targetPath: string;
  filesScanned: number;
  files: PreflightFileHash[];
  consistent: number;
  inconclusive: number;
  numericalChecks: "matches_found" | "inconclusive" | "none_confirmed";
  flagged: number;
  status: "clean" | "needs_review";
  bibIdentifierCount: number;
  findings: PreflightFinding[];
};

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#x0*2212;|&minus;/g, "-")
    .replace(/&#x0*b1;|&plusmn;/g, "±")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function extractJatsTextSegments(xml: string): Array<{ location: string; text: string }> {
  const segments: Array<{ location: string; text: string }> = [];
  const tableRe = /<table-wrap\b[^>]*>([\s\S]*?)<\/table-wrap>/gi;
  let idx = 0;
  for (const match of xml.matchAll(tableRe)) {
    idx += 1;
    const block = match[1] || "";
    const labelMatch = block.match(/<label[^>]*>([\s\S]*?)<\/label>/i);
    const label = labelMatch ? decodeXmlEntities(labelMatch[1] || "") : `Table ${idx}`;
    const text = decodeXmlEntities(block);
    if (text) segments.push({ location: label, text });
  }
  const stripped = xml.replace(tableRe, " ");
  const bodyMatch = stripped.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  const bodyText = decodeXmlEntities(bodyMatch ? bodyMatch[1] || "" : stripped);
  if (bodyText) {
    segments.push({ location: "Article body", text: bodyText.slice(0, 200000) });
  }
  return segments;
}

export function screenJatsXml(
  xml: string,
  filename: string,
) {
  const segments = extractJatsTextSegments(xml);
  const review: CalculationReview = { matches: [], inconclusive: 0 };
  const findings: PreflightFinding[] = [];
  const tablesExtracted = segments.filter((s) => s.location !== "Article body").length;

  for (const seg of segments) {
    const { numbers, statChecks, grimChecks, calculationReview } = reviewCalculations(seg.text);
    review.inconclusive += calculationReview.inconclusive;
    for (const match of calculationReview.matches) review.matches.push({ ...match, where: seg.location });
    for (const c of numbers) {
      if (c.mismatch) {
        findings.push({
          file: filename,
          kind: "jats-xml",
          severity: "HIGH",
          location: `${seg.location}: ${c.excerpt.slice(0, 120)}`,
          detail: `${c.proof.method}: computed ${c.result} vs printed ${c.proof.reported}`,
          ruleId: `jats.${c.proof.method}`,
        });
      }
    }
    for (const s of statChecks) {
      findings.push({
        file: filename,
        kind: "jats-xml",
        severity: s.severity === "HIGH" ? "HIGH" : "MEDIUM",
        location: `${seg.location}: ${s.rawMatch}`,
        detail: s.explanation,
        ruleId: "jats.statcheck",
      });
    }
    for (const g of grimChecks) {
      findings.push({
        file: filename,
        kind: "jats-xml",
        severity: g.severity === "HIGH" ? "HIGH" : "MEDIUM",
        location: `${seg.location}: ${g.rawMatch}`,
        detail: g.explanation,
        ruleId: "jats.grim",
      });
    }
  }

  const limit = segments.some(segment => segment.location === "Article body" && segment.text.length >= 200000)
    ? "This check covers the first 200,000 characters of the article body and the extracted tables."
    : undefined;
  return { consistent: review.matches.length, review, findings, tablesExtracted, limit };
}

export function buildPreflightReceipt(input: {
  targetPath: string;
  files: PreflightFileHash[];
  findings: PreflightFinding[];
  consistent: number;
  inconclusive?: number;
  bibIdentifierCount?: number;
  privacyMode: PreflightPrivacyMode;
  checkedAtUtc?: string;
}): PreflightReceipt {
  const flagged = input.findings.length;
  return {
    schema: PREFLIGHT_SCHEMA,
    rulePackVersion: PREFLIGHT_RULE_PACK_VERSION,
    checkedAtUtc: input.checkedAtUtc || new Date().toISOString(),
    privacyMode: input.privacyMode,
    isolationGuarantee: PREFLIGHT_ISOLATION_GUARANTEE,
    targetPath: input.targetPath,
    filesScanned: input.files.length,
    files: input.files,
    consistent: input.consistent,
    inconclusive: input.inconclusive ?? 0,
    numericalChecks: input.inconclusive ? "inconclusive" : input.consistent ? "matches_found" : "none_confirmed",
    flagged,
    status: flagged === 0 ? "clean" : "needs_review",
    bibIdentifierCount: input.bibIdentifierCount ?? 0,
    findings: input.findings,
  };
}

export function toSarif(receipt: PreflightReceipt) {
  return {
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    version: "2.1.0",
    runs: [
      {
        tool: {
          driver: {
            name: "PubBug Pre-Publication Gate",
            version: receipt.rulePackVersion,
            informationUri: "https://pubbug.org/preflight",
          },
        },
        results: receipt.findings.map((f) => ({
          ruleId: f.ruleId || `pubbug.${f.kind}`,
          level: f.severity === "HIGH" ? "error" : f.severity === "MEDIUM" ? "warning" : "note",
          message: { text: `${f.location}: ${f.detail}` },
          locations: [
            {
              physicalLocation: {
                artifactLocation: { uri: f.file },
              },
            },
          ],
        })),
      },
    ],
  };
}
