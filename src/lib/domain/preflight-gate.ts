import { checkNumbers } from "../forensics/numbers";
import { runGrimSummary } from "../forensics/grim";
import { runStatCheckSummary } from "../forensics/statcheck";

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
): { consistent: number; findings: PreflightFinding[]; tablesExtracted: number } {
  const segments = extractJatsTextSegments(xml);
  let consistent = 0;
  const findings: PreflightFinding[] = [];
  const tablesExtracted = segments.filter((s) => s.location !== "Article body").length;

  for (const seg of segments) {
    for (const c of checkNumbers(seg.text)) {
      if (c.mismatch) {
        findings.push({
          file: filename,
          kind: "jats-xml",
          severity: "HIGH",
          location: `${seg.location}: ${c.excerpt.slice(0, 120)}`,
          detail: `${c.proof.method}: computed ${c.result} vs printed ${c.proof.reported}`,
          ruleId: `jats.${c.proof.method}`,
        });
      } else {
        consistent += 1;
      }
    }
    const statSummary = runStatCheckSummary(seg.text);
    const grimSummary = runGrimSummary(seg.text);
    consistent += statSummary.consistent + grimSummary.consistent;
    for (const s of statSummary.findings) {
      findings.push({
        file: filename,
        kind: "jats-xml",
        severity: s.severity === "HIGH" ? "HIGH" : "MEDIUM",
        location: `${seg.location}: ${s.rawMatch}`,
        detail: s.explanation,
        ruleId: "jats.statcheck",
      });
    }
    for (const g of grimSummary.findings) {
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

  return { consistent, findings, tablesExtracted };
}

export function buildPreflightReceipt(input: {
  targetPath: string;
  files: PreflightFileHash[];
  findings: PreflightFinding[];
  consistent: number;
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
          message: { text: `${f.location} — ${f.detail}` },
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
