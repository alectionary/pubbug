/**
 * PubBug DOI normalization, 1-click pre-filled Contribute/Studio handoff URL builder,
 * and citation-ID-only `/screen` reference screener handoff (ZERO `node:*` imports).
 */
import type { CheckFinding, DisagreementEntry, WorkspaceStore } from "./types";
import { scanOutboundEgress } from "./gates-core";
import { toBase64UrlUtf8 } from "./workspace-store";

const DOI_RE = /^10\.\d{4,9}\/[-._;()/:a-z0-9]+$/i;
const MAX_ENCODED_CHARS = 24_000;
const REFERENCE_FILE_EXTS = new Set([".bib", ".ris", ".tex", ".md", ".qmd", ".rmd", ".txt"]);
const MAX_SCREEN_URL_CHARS = 3_500;

export interface TypedProof {
  method: string;
  inputs: number[];
  operator: "=" | "<" | ">" | "<=" | ">=";
  reported: string;
}

export interface PubBugHandoffResult {
  eligible: boolean;
  kind?: "contribute" | "studio" | undefined;
  doi: string;
  url?: string | undefined;
  draft?: Record<string, unknown> | undefined;
  studioPayload?: Record<string, unknown> | undefined;
  sourceId?: string | undefined;
  reason?: string | undefined;
}

export interface ReferenceExtractionResult {
  identifiers: string[];
  totalFound: number;
  truncated: boolean;
  sources: Array<{ path: string; count: number }>;
}

export interface PubBugScreenHandoffResult {
  eligible: boolean;
  kind: "screen";
  count: number;
  identifiers: string[];
  url?: string | undefined;
  urlCount?: number | undefined;
  truncatedInUrl?: boolean | undefined;
  copyPayload?: string | undefined;
  privacyNote?: string | undefined;
  reason?: string | undefined;
}

function redactOutbound(text: unknown): string {
  const raw = String(text || "");
  if (!raw) return "";
  const scan = scanOutboundEgress(raw);
  return scan.clean ? raw : scan.redactedText;
}

export function normalizeDoi(raw: unknown): string {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "";

  const untArk = trimmed.match(/ark:\/67531\/(metadc\d+)/i);
  if (untArk?.[1]) {
    return `10.12794/${untArk[1].toLowerCase()}`;
  }

  const cleaned = trimmed
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "")
    .replace(/^doi:\s*/i, "")
    .replace(/[.,;)\]]+$/, "")
    .trim();
  if (DOI_RE.test(cleaned)) {
    return cleaned;
  }
  return trimmed;
}

export function isValidPubBugDoi(raw: unknown): boolean {
  const norm = normalizeDoi(raw);
  return DOI_RE.test(norm);
}

export function extractDoiFromUrl(inputUrl: unknown, htmlText = ""): string {
  const urlStr = String(inputUrl || "").trim();
  const fromUrlArk = urlStr.match(/ark:\/67531\/(metadc\d+)/i);
  if (fromUrlArk?.[1]) return `10.12794/${fromUrlArk[1].toLowerCase()}`;

  const fromUrlDoi = urlStr.match(/(10\.\d{4,9}\/[-._;()/:a-z0-9]+)/i);
  if (fromUrlDoi?.[1]) {
    const candidate = fromUrlDoi[1]
      .replace(/\/(?:full|download|pdf|content|view)(?:\.pdf)?$/i, "")
      .replace(/\.pdf$/i, "")
      .replace(/\/+$/, "");
    if (isValidPubBugDoi(candidate)) {
      return normalizeDoi(candidate);
    }
  }

  if (htmlText) {
    const metaPatterns = [
      /<meta[^>]+name=["']citation_doi["'][^>]+content=["']([^"']+)["']/i,
      /<meta[^>]+content=["']([^"']+)["'][^>]+name=["']citation_doi["']/i,
      /<meta[^>]+name=["']DC\.Identifier(?:\.DOI)?["'][^>]+content=["']([^"']+)["']/i,
    ];
    for (const re of metaPatterns) {
      const m = htmlText.match(re);
      if (m?.[1] && isValidPubBugDoi(m[1])) {
        return normalizeDoi(m[1]);
      }
    }
  }
  return "";
}

function normalizeOp(op: unknown): "=" | "<" | ">" | "<=" | ">=" {
  const s = String(op || "=").trim();
  if (s === "≤" || s === "<=") return "<=";
  if (s === "≥" || s === ">=") return ">=";
  if (s === "<" || s === ">" || s === "=") return s;
  return "=";
}

function normalizeReportedDecimal(raw: unknown): string {
  const s = String(raw || "").trim();
  if (!s) return "";
  if (s.startsWith(".")) return `0${s}`;
  if (s.startsWith("-.")) return `-0${s.slice(1)}`;
  return s;
}

/**
 * Parses a verified statcheck or arithmetic finding into a PubBug typed Proof.
 */
export function buildTypedProofFromFinding(finding: unknown): TypedProof | null {
  if (!finding || typeof finding !== "object") return null;
  const f = finding as Record<string, unknown>;

  if (f.proof && typeof f.proof === "object") {
    const p = f.proof as Record<string, unknown>;
    if (
      typeof p.method === "string" &&
      Array.isArray(p.inputs) &&
      p.inputs.length >= 1 &&
      p.inputs.length <= 6 &&
      typeof p.reported === "string"
    ) {
      const nums = p.inputs.map(Number);
      if (nums.every(Number.isFinite)) {
        return {
          method: p.method,
          inputs: nums,
          operator: normalizeOp(p.operator),
          reported: normalizeReportedDecimal(p.reported),
        };
      }
    }
  }

  const text = String(f.excerpt || f.rawMatch || f.reported || "").trim();
  if (!text) return null;

  const fMatch = text.match(
    /\bF\s*[[(]\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*[\])]\s*=\s*(-?\d*\.?\d+)\s*[,;]\s*p\s*(=|<|>|<=|>=|≤|≥)\s*(0?\.\d+)/i,
  );
  if (fMatch?.[1] && fMatch[2] && fMatch[3] && fMatch[4] && fMatch[5]) {
    return {
      method: "F",
      inputs: [Number(fMatch[3]), Number(fMatch[1]), Number(fMatch[2])],
      operator: normalizeOp(fMatch[4]),
      reported: normalizeReportedDecimal(fMatch[5]),
    };
  }

  const tMatch = text.match(
    /\bt\s*[[(]\s*(\d+(?:\.\d+)?)\s*[\])]\s*=\s*(-?\d*\.?\d+)\s*[,;]\s*p\s*(=|<|>|<=|>=|≤|≥)\s*(0?\.\d+)/i,
  );
  if (tMatch?.[1] && tMatch[2] && tMatch[3] && tMatch[4]) {
    return {
      method: "t",
      inputs: [Number(tMatch[2]), Number(tMatch[1])],
      operator: normalizeOp(tMatch[3]),
      reported: normalizeReportedDecimal(tMatch[4]),
    };
  }

  const chiMatch = text.match(
    /(?:χ\s*[2²]|chi[- ]?(?:2|square))\s*[[(]\s*(\d+(?:\.\d+)?)\s*[\])]\s*=\s*(\d*\.?\d+)\s*[,;]\s*p\s*(=|<|>|<=|>=|≤|≥)\s*(0?\.\d+)/i,
  );
  if (chiMatch?.[1] && chiMatch[2] && chiMatch[3] && chiMatch[4]) {
    return {
      method: "chi2",
      inputs: [Number(chiMatch[2]), Number(chiMatch[1])],
      operator: normalizeOp(chiMatch[3]),
      reported: normalizeReportedDecimal(chiMatch[4]),
    };
  }

  const rMatch = text.match(
    /\br\s*[[(]\s*(\d+(?:\.\d+)?)\s*[\])]\s*=\s*(-?\d*\.?\d+)\s*[,;]\s*p\s*(=|<|>|<=|>=|≤|≥)\s*(0?\.\d+)/i,
  );
  if (rMatch?.[1] && rMatch[2] && rMatch[3] && rMatch[4]) {
    return {
      method: "r",
      inputs: [Number(rMatch[2]), Number(rMatch[1])],
      operator: normalizeOp(rMatch[3]),
      reported: normalizeReportedDecimal(rMatch[4]),
    };
  }

  const zMatch = text.match(
    /\bz\s*=\s*(-?\d*\.?\d+)\s*[,;]\s*p\s*(=|<|>|<=|>=|≤|≥)\s*(0?\.\d+)/i,
  );
  if (zMatch?.[1] && zMatch[2] && zMatch[3]) {
    return {
      method: "z",
      inputs: [Number(zMatch[1])],
      operator: normalizeOp(zMatch[2]),
      reported: normalizeReportedDecimal(zMatch[3]),
    };
  }

  return null;
}

function resolveSafePubBugOrigin(origin: unknown): string | null {
  const raw = String(origin ?? "").trim();
  if (!raw) return "https://pubbug.org";
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

/**
 * Builds a 1-click pre-filled PubBug submission handoff URL for a confirmed
 * finding or disagreement on a dissertation that has a valid DOI.
 */
export function buildPubBugHandoff({
  doi = "",
  title = "",
  finding = null,
  disagreement = null,
  origin = "https://pubbug.org",
  agent = "thesis-workbench",
}: {
  doi?: string | undefined;
  title?: string | undefined;
  finding?: Partial<CheckFinding> | null | undefined;
  disagreement?: Partial<DisagreementEntry> | null | undefined;
  origin?: string | undefined;
  agent?: string | undefined;
} = {}): PubBugHandoffResult {
  const normDoi = normalizeDoi(doi);
  if (!isValidPubBugDoi(normDoi)) {
    return {
      eligible: false,
      doi: normDoi,
      reason:
        "A valid published DOI (e.g. 10.12794/metadc1833419) is required to submit to PubBug. Unpublished or non-DOI theses stay local.",
    };
  }

  const baseOrigin = resolveSafePubBugOrigin(origin);
  if (!baseOrigin) {
    return {
      eligible: false,
      doi: normDoi,
      reason: "Invalid PubBug origin URL: only http:// and https:// origins are allowed.",
    };
  }

  const sourceItem = (disagreement || finding || {}) as { id?: string | undefined };
  const proof = buildTypedProofFromFinding(finding) || buildTypedProofFromFinding(disagreement);

  const location = redactOutbound(
    disagreement?.exhibit ||
      (finding?.page
        ? `${finding.chapterId || "Dissertation"}, p. ${finding.page}`
        : finding?.chapterId || "Dissertation"),
  )
    .trim()
    .slice(0, 120);

  const excerpt = redactOutbound(
    disagreement?.reported || finding?.excerpt || finding?.rawMatch || finding?.label || "",
  )
    .trim()
    .slice(0, 400);

  const assumption = redactOutbound(
    finding?.assumption ||
      disagreement?.hypotheses?.find((h) => String(h.side || "").toLowerCase() === "ours")
        ?.outcome ||
      "Two-sided test with exact printed degrees of freedom and no unstated adjustment.",
  )
    .trim()
    .slice(0, 320);

  if (proof && excerpt.length >= 8 && location.length >= 3) {
    const draft = {
      doi: normDoi.slice(0, 120),
      location,
      excerpt,
      assumption: assumption.length >= 8 ? assumption : "Standard two-sided calculation from printed values.",
      agent: String(agent || "thesis-workbench").slice(0, 60),
      proof,
    };
    const encoded = toBase64UrlUtf8(JSON.stringify(draft));
    const url =
      encoded.length <= MAX_ENCODED_CHARS
        ? `${baseOrigin}/contribute#draft=${encoded}`
        : `${baseOrigin}/contribute?doi=${encodeURIComponent(normDoi)}`;
    return {
      eligible: true,
      kind: "contribute",
      doi: normDoi,
      url,
      draft,
    };
  }

  const fallbackLabel = disagreement?.exhibit || finding?.label || "Finding";
  const computedText = String(disagreement?.computed || finding?.explanation || "").trim();
  const fallbackSummary = [
    `${fallbackLabel}:`,
    excerpt ? `printed "${excerpt}"` : "",
    excerpt && computedText ? "vs" : "",
    computedText ? `computed "${computedText}"` : "",
  ]
    .filter(Boolean)
    .join(" ");

  const cleanResolution = String(disagreement?.resolution || "")
    .replace(/\s*\[Gate:[^\]]*\]/g, "")
    .trim();
  const summary = redactOutbound(cleanResolution || fallbackSummary)
    .trim()
    .slice(0, 4000);

  const evidenceLines: string[] = [];
  if (location) evidenceLines.push(`Location: ${location}`);
  if (excerpt) evidenceLines.push(`Printed: ${excerpt}`);
  if (disagreement?.computed) evidenceLines.push(`Computed: ${disagreement.computed}`);
  if (finding?.explanation) evidenceLines.push(`Check: ${finding.explanation}`);
  for (const h of disagreement?.hypotheses || []) {
    if (h.statement) {
      evidenceLines.push(
        `${String(h.side || "").toLowerCase() === "ours" ? "H1 (ours)" : "H2 (source)"}: ${h.statement}${h.outcome ? ` -> ${h.outcome}` : ""}`,
      );
    }
  }
  const cleanEvidence = redactOutbound(evidenceLines.join("\n")).slice(0, 8000);
  const cleanTitle = title ? redactOutbound(title).slice(0, 300) : "";

  const studioPayload = {
    doi: normDoi.slice(0, 120),
    ...(cleanTitle ? { title: cleanTitle } : {}),
    summary: summary || "Verified discrepancy from Thesis Workbench.",
    evidence: cleanEvidence,
    limitations:
      "Audited from published dissertation PDF and printed summary statistics via Thesis Workbench; human review required before publishing.",
    verdict: "discrepancy",
    agent: String(agent || "thesis-workbench").slice(0, 80),
  };

  const encoded = toBase64UrlUtf8(JSON.stringify(studioPayload));
  const url =
    encoded.length <= MAX_ENCODED_CHARS
      ? `${baseOrigin}/studio#import=${encoded}`
      : `${baseOrigin}/studio?q=${encodeURIComponent(normDoi)}#load`;

  return {
    eligible: true,
    kind: "studio",
    doi: normDoi,
    url,
    studioPayload,
    sourceId: sourceItem.id || "",
  };
}

function trimCitationId(value: string): string {
  let id = String(value || "").replace(/[.,;:]+$/, "");
  let balance = 0;
  for (const ch of id) {
    if (ch === "(") balance++;
    if (ch === ")") balance--;
  }
  while (balance < 0 && id.endsWith(")")) {
    id = id.slice(0, -1);
    balance++;
  }
  return id.replace(/[.,;:]+$/, "");
}

/**
 * Extracts unique published citation identifiers (DOIs, PMIDs, arXiv IDs) from
 * BibTeX, RIS, or manuscript reference text. Returns ONLY public identifiers —
 * never draft prose, titles, or local paths.
 */
export function extractReferenceIdentifiers(
  rawText: unknown,
  {
    maxIds = 100,
    allowBareNumericPmids = false,
  }: { maxIds?: number | undefined; allowBareNumericPmids?: boolean | undefined } = {},
): string[] {
  const unique = new Map<string, string>();
  const limit = Number.isFinite(maxIds) && maxIds > 0 ? Math.floor(maxIds) : 100;
  const add = (id: string): void => {
    const key = id.toLowerCase();
    if (id && !unique.has(key) && unique.size < limit) {
      unique.set(key, id);
    }
  };
  const text = String(rawText || "")
    .replace(/%2f/gi, "/")
    .replace(/%28/gi, "(")
    .replace(/%29/gi, ")");
  const pattern = allowBareNumericPmids
    ? /\b(10\.\d{4,9}\/[-._;()/:a-z0-9]+)|\b(?:pmid\s*[:=]?\s*|pubmed\.ncbi\.nlm\.nih\.gov\/)(\d{5,9})\b|\b(?:arxiv\s*[:=]\s*|arxiv\.org\/(?:abs|pdf|html)\/)(\d{4}\.\d{4,5})(?:v\d+)?\b|^\s*(\d{5,9})\s*$/gim
    : /\b(10\.\d{4,9}\/[-._;()/:a-z0-9]+)|\b(?:pmid\s*[:=]?\s*|pubmed\.ncbi\.nlm\.nih\.gov\/)(\d{5,9})\b|\b(?:arxiv\s*[:=]\s*|arxiv\.org\/(?:abs|pdf|html)\/)(\d{4}\.\d{4,5})(?:v\d+)?\b/gim;
  for (const match of text.matchAll(pattern)) {
    if (unique.size >= limit) break;
    if (match[1]) {
      const doi = trimCitationId(match[1]);
      if (doi && !doi.endsWith("/")) add(doi);
    } else if (match[3]) {
      add(`10.48550/arXiv.${match[3]}`);
    } else if (match[2] || match[4]) {
      add(`PMID:${match[2] || match[4] || ""}`);
    }
  }
  return [...unique.values()];
}

function refFilePriority(relPath: string): number {
  const lower = String(relPath || "").toLowerCase();
  if (lower.endsWith(".bib") || lower.endsWith(".ris")) return 0;
  return 1;
}

/**
 * Scans a WorkspaceStore for bibliography and text source files and extracts
 * ONLY public reference identifiers (DOIs, PMIDs, arXiv IDs).
 */
export async function extractProjectReferenceIdentifiersFromStore(
  store: WorkspaceStore | null | undefined,
  {
    candidatePaths = null,
    maxIds = 100,
    excludeDoi = "",
  }: {
    candidatePaths?: string[] | null | undefined;
    maxIds?: number | undefined;
    excludeDoi?: string | undefined;
  } = {},
): Promise<ReferenceExtractionResult> {
  const limit = Number.isFinite(maxIds) && maxIds > 0 ? Math.floor(maxIds) : 100;
  const excludeKey = excludeDoi ? normalizeDoi(excludeDoi).toLowerCase() : "";
  const listed = Array.isArray(candidatePaths)
    ? candidatePaths
    : typeof store?.listFiles === "function"
      ? await store.listFiles()
      : [];

  const eligiblePaths = listed
    .map((p) => String(p || "").replace(/\\/g, "/").replace(/^\/+/, ""))
    .filter((rel) => {
      if (
        !rel ||
        rel.startsWith(".thesis-workbench/") ||
        rel.startsWith(".thesis-check/") ||
        rel.startsWith(".git/")
      ) {
        return false;
      }
      const dot = rel.lastIndexOf(".");
      if (dot < 0) return false;
      return REFERENCE_FILE_EXTS.has(rel.slice(dot).toLowerCase());
    })
    .toSorted((a, b) => refFilePriority(a) - refFilePriority(b) || a.localeCompare(b));

  const unique = new Map<string, string>();
  const sources: Array<{ path: string; count: number }> = [];
  let totalFound = 0;

  for (const rel of eligiblePaths) {
    let content: string | null = null;
    try {
      content = store ? await store.readText(rel) : null;
    } catch {
      content = null;
    }
    if (!content) continue;
    const foundInFile = extractReferenceIdentifiers(content, { maxIds: limit * 2 });
    let addedFromFile = 0;
    for (const id of foundInFile) {
      const key = id.toLowerCase();
      if (excludeKey && key === excludeKey) continue;
      if (!unique.has(key)) {
        totalFound++;
        if (unique.size < limit) {
          unique.set(key, id);
          addedFromFile++;
        }
      }
    }
    if (addedFromFile > 0) {
      sources.push({ path: rel, count: addedFromFile });
    }
  }

  const identifiers = [...unique.values()];
  return {
    identifiers,
    totalFound,
    truncated: totalFound > identifiers.length,
    sources,
  };
}

/**
 * Builds an opt-in PubBug `/screen` reference-screening handoff URL containing
 * ONLY public citation identifiers (DOIs, PMIDs, arXiv IDs).
 */
export function buildPubBugScreenHandoff({
  identifiers = [],
  text = "",
  texts = [],
  origin = "https://pubbug.org",
  maxIds = 100,
  maxUrlIds = 40,
}: {
  identifiers?: string[] | undefined;
  text?: string | undefined;
  texts?: string[] | undefined;
  origin?: string | undefined;
  maxIds?: number | undefined;
  maxUrlIds?: number | undefined;
} = {}): PubBugScreenHandoffResult {
  const limit = Number.isFinite(maxIds) && maxIds > 0 ? Math.floor(maxIds) : 100;
  const urlLimit = Number.isFinite(maxUrlIds) && maxUrlIds > 0 ? Math.floor(maxUrlIds) : 40;
  const unique = new Map<string, string>();
  const addFrom = (raw: string, allowBareNumericPmids: boolean): void => {
    for (const id of extractReferenceIdentifiers(raw, { maxIds: limit, allowBareNumericPmids })) {
      const key = id.toLowerCase();
      if (!unique.has(key) && unique.size < limit) unique.set(key, id);
    }
  };
  for (const item of Array.isArray(identifiers) ? identifiers : []) {
    addFrom(String(item || ""), true);
  }
  if (text) addFrom(text, false);
  for (const chunk of Array.isArray(texts) ? texts : []) {
    if (chunk) addFrom(chunk, false);
  }

  const ids = [...unique.values()];
  if (ids.length === 0) {
    return {
      eligible: false,
      kind: "screen",
      count: 0,
      identifiers: [],
      reason:
        "No published reference DOIs, PMIDs, or arXiv IDs were found in .bib, .ris, .tex, or Markdown files. Add a BibTeX (.bib) or RIS (.ris) export to screen references.",
    };
  }

  const baseOrigin = resolveSafePubBugOrigin(origin);
  if (!baseOrigin) {
    return {
      eligible: false,
      kind: "screen",
      count: 0,
      identifiers: [],
      reason: "Invalid PubBug origin URL: only http:// and https:// origins are allowed.",
    };
  }

  const urlIds: string[] = [];
  let url = `${baseOrigin}/screen`;
  for (const id of ids) {
    if (urlIds.length >= urlLimit) break;
    const candidateIds = [...urlIds, id];
    const candidateUrl = `${baseOrigin}/screen?ids=${encodeURIComponent(candidateIds.join("\n"))}`;
    if (candidateUrl.length > MAX_SCREEN_URL_CHARS && urlIds.length > 0) break;
    urlIds.push(id);
    url = candidateUrl;
  }

  return {
    eligible: true,
    kind: "screen",
    count: ids.length,
    identifiers: ids,
    url,
    urlCount: urlIds.length,
    truncatedInUrl: urlIds.length < ids.length,
    copyPayload: ids.join("\n"),
    privacyNote: "Contains only public citation identifiers (DOIs, PMIDs, arXiv IDs); no draft text or local paths.",
  };
}
