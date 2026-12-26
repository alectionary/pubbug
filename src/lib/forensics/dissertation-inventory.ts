import type { CommunitySnapshot } from "../ledger";
import { runDeterministicAudit, type PaperAuditReport } from "./audit";
import type { ExtractedPdfPageMeta, UnpackedPdf } from "./pdf-extract";

export type ExhibitKind = "figure" | "table";
export type FigureMode = "vector" | "raster" | "none";

export interface InventoryLineInput {
  text: string;
  bold?: boolean | undefined;
  fontSize?: number | undefined;
  rotated?: boolean | undefined;
}

export interface InventoryPageInput {
  pageNumber: number;
  text: string;
  lines?: readonly InventoryLineInput[] | undefined;
  drawingOpCount?: number | undefined;
  rasterImageCount?: number | undefined;
  hasLargeRasterImage?: boolean | undefined;
}

export type DissertationDocumentInput =
  | string
  | readonly InventoryPageInput[]
  | UnpackedPdf;

export interface SourceInventoryItem {
  label: string;
  kind: ExhibitKind;
  page: number;
  chapterId?: string | undefined;
  title: string;
  mode?: FigureMode | undefined;
  moments?: boolean | undefined;
}

export type StatementKind =
  | "Theorem"
  | "Lemma"
  | "Proposition"
  | "Corollary"
  | "Definition"
  | "Conjecture"
  | "Assumption"
  | "Hypothesis"
  | "Research Question"
  | "Open Question"
  | "Problem";

export interface IndexedStatement {
  id: string;
  kind: StatementKind;
  number: string;
  label: string;
  title: string;
  page: number;
  pages: number[];
  chapterId?: string | undefined;
  reviewStatus: string;
}

export type SeedLanguage =
  | "R"
  | "Python"
  | "SAS"
  | "Mplus"
  | "Stata"
  | "Julia/MATLAB"
  | "Generic";

export interface SeedHit {
  language: SeedLanguage;
  seedValue: string;
  page: number;
  line: number;
  chapterId?: string | undefined;
  excerpt: string;
}

export type ChapterSegmentKind =
  | "front_matter"
  | "chapter"
  | "paper"
  | "study"
  | "appendix"
  | "references"
  | "document";

export interface ChapterSegment {
  id: string;
  kind: ChapterSegmentKind;
  number: string;
  title: string;
  startPage: number;
  endPage: number;
  charCount: number;
  text: string;
  skipProseAudit: boolean;
}

export type ChapterSegmentSummary = Omit<ChapterSegment, "text">;

export interface SourceInventorySummary {
  totalExhibits: number;
  figures: number;
  tables: number;
  momentTables: number;
  vectorFigures: number;
  rasterFigures: number;
  noneFigures: number;
  statements: number;
  seeded: boolean;
  seedCount: number;
  chapters: number;
}

export interface SourceInventory {
  tool: string;
  filename: string;
  sourceSha256: string;
  author?: string | undefined;
  pageCount: number;
  charCount: number;
  items: SourceInventoryItem[];
  statements: IndexedStatement[];
  seeds: SeedHit[];
  chapters: ChapterSegmentSummary[];
  summary: SourceInventorySummary;
}

export interface SnakeCaseSourceInventory {
  tool?: string | undefined;
  filename?: string | undefined;
  source_sha256: string;
  page_count?: number | undefined;
  items: readonly SourceInventoryItem[];
}

export type SourceInventoryInput = SourceInventory | SnakeCaseSourceInventory;

export interface IdentityCheckRecord {
  identity: string;
  holds: boolean;
  file?: string | undefined;
  disagreementId?: string | undefined;
}

export interface SnakeCaseIdentityCheckRecord {
  identity: string;
  holds: boolean;
  file?: string | undefined;
  disagreement_id?: string | undefined;
  disagreement?: string | undefined;
}

export interface PersonDecisionRecord {
  date: string;
  channel: string;
  summary: string;
}

export interface UseConsiderationRecord {
  useful: boolean;
  why: string;
  declinedByPerson?: PersonDecisionRecord | undefined;
}

export interface SnakeCaseUseConsiderationRecord {
  useful: boolean;
  why: string;
  declined_by_person?: PersonDecisionRecord | undefined;
}

export interface UsesConsideredRecord {
  consistency: UseConsiderationRecord;
  reconstruction: UseConsiderationRecord;
  evidence: UseConsiderationRecord;
}

export interface SnakeCaseUsesConsideredRecord {
  consistency: UseConsiderationRecord | SnakeCaseUseConsiderationRecord;
  reconstruction: UseConsiderationRecord | SnakeCaseUseConsiderationRecord;
  evidence: UseConsiderationRecord | SnakeCaseUseConsiderationRecord;
}

export interface SufficientStatisticsRecord {
  found: boolean;
  what?: string | undefined;
  sufficient: boolean;
  why: string;
}

export interface CoveragePlanEntry {
  use: "read" | "excluded";
  dataFile?: string | undefined;
  identityChecks?: readonly IdentityCheckRecord[] | "none" | undefined;
  identityReason?: string | undefined;
  reason?: string | undefined;
  usesConsidered?: UsesConsideredRecord | undefined;
  reportedToPerson?: PersonDecisionRecord | undefined;
  sufficientStatistics?: SufficientStatisticsRecord | undefined;
}

export interface SnakeCaseCoveragePlanEntry {
  label?: string | undefined;
  use: "read" | "excluded";
  data_file?: string | undefined;
  dataFile?: string | undefined;
  identity_checks?:
    | readonly (IdentityCheckRecord | SnakeCaseIdentityCheckRecord)[]
    | "none"
    | undefined;
  identityChecks?:
    | readonly (IdentityCheckRecord | SnakeCaseIdentityCheckRecord)[]
    | "none"
    | undefined;
  identity_reason?: string | undefined;
  identityReason?: string | undefined;
  reason?: string | undefined;
  uses_considered?: UsesConsideredRecord | SnakeCaseUsesConsideredRecord | undefined;
  usesConsidered?: UsesConsideredRecord | SnakeCaseUsesConsideredRecord | undefined;
  reported_to_person?: PersonDecisionRecord | undefined;
  reportedToPerson?: PersonDecisionRecord | undefined;
  sufficient_statistics?: SufficientStatisticsRecord | undefined;
  sufficientStatistics?: SufficientStatisticsRecord | undefined;
}

export interface InventoryCoveragePlan {
  sourceSha256?: string | undefined;
  items: Record<string, CoveragePlanEntry>;
}

export interface SnakeCaseInventoryCoveragePlan {
  source_sha256?: string | undefined;
  sourceSha256?: string | undefined;
  source_items?:
    | readonly SnakeCaseCoveragePlanEntry[]
    | Record<string, CoveragePlanEntry | SnakeCaseCoveragePlanEntry>
    | undefined;
  items?:
    | readonly SnakeCaseCoveragePlanEntry[]
    | Record<string, CoveragePlanEntry | SnakeCaseCoveragePlanEntry>
    | undefined;
}

export type CoveragePlanInput = InventoryCoveragePlan | SnakeCaseInventoryCoveragePlan;

export interface InventoryCoverageValidation {
  valid: boolean;
  totalExhibits: number;
  accountedExhibits: number;
  readCount: number;
  excludedCount: number;
  missingLabels: string[];
  unknownLabels: string[];
  errors: string[];
}

export interface BuildInventoryOptions {
  filename?: string | undefined;
  sourceSha256?: string | undefined;
  pageCount?: number | undefined;
}

export interface ChapterFindingLocator {
  detector: string;
  severity: string;
  label: string;
  excerpt: string;
  chapterId: string;
  page?: number | undefined;
}

export interface ChapterAuditResult {
  chapter: ChapterSegmentSummary;
  skipped: boolean;
  skipReason?: string | undefined;
  scannedCharCount: number;
  totalFlags: number;
  consistentChecks: number;
  inconclusiveChecks: number;
  findings: {
    numberChecks: PaperAuditReport["numberChecks"];
    statChecks: PaperAuditReport["statChecks"];
    grimChecks: PaperAuditReport["grimChecks"];
    phraseChecks: PaperAuditReport["phraseChecks"];
    advancedChecks: PaperAuditReport["advancedChecks"];
    logicChecks: PaperAuditReport["logicChecks"];
  };
  findingLocators: ChapterFindingLocator[];
}

export interface DissertationAuditOptions extends BuildInventoryOptions {
  coveragePlan?: CoveragePlanInput | undefined;
  snapshot?: CommunitySnapshot | null | undefined;
  auditFrontMatter?: boolean | undefined;
  chapterIds?: readonly string[] | undefined;
}

export interface ExtractionCoverageWarning {
  code: "dropped_math_equations";
  severity: "MEDIUM";
  chapterId?: string | undefined;
  pages: number[];
  blankEquationCount: number;
  inlineGapCount: number;
  message: string;
}

export interface DissertationAuditReport {
  filename: string;
  sourceSha256: string;
  pageCount: number;
  charCount: number;
  inventory: SourceInventory;
  chapters: ChapterAuditResult[];
  filteredChapterIds?: string[] | undefined;
  unmatchedChapterIds?: string[] | undefined;
  coverageValidation?: InventoryCoverageValidation | undefined;
  extractionWarnings?: ExtractionCoverageWarning[] | undefined;
  totals: {
    chaptersTotal: number;
    chaptersAudited: number;
    chaptersSkipped: number;
    scannedCharCount: number;
    consistentChecks: number;
    inconclusiveChecks: number;
    totalFlags: number;
    exhibitsTotal: number;
    momentTables: number;
    statementsTotal: number;
    seedsTotal: number;
  };
  auditedAt: string;
}

const INVENTORY_TOOL = "pubbug/src/lib/forensics/dissertation-inventory.ts";
const VECTOR_DRAWING_THRESHOLD = 40;
const REVIEW_STATUS_DEFAULT =
  "Automatically detected heading or mention; not individually verified";

const LABEL_RE =
  /^\s*(?:Appendix\s+)?(Figure|FIGURE|Table|TABLE)\s+((?:[A-Z]\.?)?\d+(?:[A-Z](?=\.))?(?:\.\d+)*)(?=\b|[A-Z][a-z])\.?:?\s*(.*)$/;
const PROSE_VERB_RE =
  /^(?:\(?[a-z]\)?\s*)?(?:shows?|displays?|depicts?|presents?|illustrates?|gives?|summari[sz]es?|lists?|reports?|provides?|contains?|indicates?|demonstrates?|compares?|plots?|charts?|details?|outlines?|reveals?|highlights?|examines?|investigates?|evaluates?|tests?|explores?|states?|holds?|implies?|proves?|establishes?|asserts?|guarantees?|follows?|requires?|assumes?|yields?|applies?|enrolled|recruited|included|analyzed|consisted|used|is|are|was|were|has|have|had|can|may|will|would|and|or|to|in|of|for|with|as|from|on|at|by|that|which|also|below|above|,|;|\))(?:\b|$)/i;
const CAPTION_NOUN_LEAD_RE =
  /^(?:Tests?|Lists?|Reports?|Plots?|Charts?|Displays?|Details?|Outlines?|States?)\s+(?:of|for|in|on|by|with|between|across|from|and|to)\b/;

function isProseVerbLead(text: string): boolean {
  if (CAPTION_NOUN_LEAD_RE.test(text)) return false;
  return PROSE_VERB_RE.test(text);
}
const NON_MOMENT_PHRASES_RE =
  /\b(?:root\s+mean\s+square(?:d)?(?:\s+error)?|mean\s+square(?:d)?(?:\s+error)?|mean\s+absolute\s+(?:error|deviation)|mean\s+prmse(?:\s+ratio)?|mean\s+ratio|mean\s+difference|uncontaminated\s+correlations?|explained\s+common\s+variance)\b|[+-]?\d+(?:\.\d+)?\s*SD\b/gi;
const EXPLICIT_MOMENT_TITLE_RE =
  /\b(?:correlations?|covariances?|intercorrelations?|descriptive\s+statistics|standard\s+deviations?|SDs?|means?\s*(?:and|&|,|\/)\s*(?:standard\s+deviations?|SDs?))\b/i;
const MOMENT_LOCATION_RE = /\b(?:Means?|M)\b|\bmean\s*[=:(]/;
const MOMENT_DISPERSION_RE = /\b(?:SDs?|S\.D\.|standard\s+deviations?|variances?)\b/i;

function detectMomentTable(title: string, pageText: string): boolean {
  const cleanTitle = title.replace(NON_MOMENT_PHRASES_RE, " ");
  if (EXPLICIT_MOMENT_TITLE_RE.test(cleanTitle)) return true;
  if (
    /\bmeans?\b/i.test(cleanTitle) &&
    /\b(?:SDs?|standard\s+deviations?|variances?|correlations?|covariances?)\b/i.test(cleanTitle)
  ) {
    return true;
  }
  const cleanPage = pageText.replace(NON_MOMENT_PHRASES_RE, " ");
  if (/\b(?:correlation|covariance)\s+matrix\b|\bintercorrelations?\b|\bstandard\s+deviations?\b|\bSDs?\b/i.test(cleanPage)) {
    return true;
  }
  if (MOMENT_LOCATION_RE.test(cleanPage) && MOMENT_DISPERSION_RE.test(cleanPage)) {
    return true;
  }
  return false;
}

const STANDALONE_EQ_NUM_RE = /^\.?\s*\(\s*\d{1,3}(?:\s+\d{1,2})?\s*\)\.?$/;
const EXTRACTED_MATH_OP_RE = /[=≈≤≥<>∑∫∏√±×÷]|[\u{1D400}-\u{1D7FF}]/u;
const INLINE_FORMULA_GAP_RE =
  /\[\t\]|\b(?:is|are|of|equals?|ratio\s*=|between|calculation\s+of)\s*\t|\t\s*(?:=|correlations|for\s+this|increases|decreases|remains)/i;

function hasStackedExtractedEquationBefore(lines: readonly string[], eqIdx: number): boolean {
  for (let j = eqIdx - 1; j >= Math.max(0, eqIdx - 10); j--) {
    const candidate = (lines[j] ?? "").trim();
    if (!candidate) continue;
    if (STANDALONE_EQ_NUM_RE.test(candidate)) return false;
    if (EXTRACTED_MATH_OP_RE.test(candidate)) return true;
    // Stop scanning once we cross back into a regular multi-word prose sentence.
    const asciiWords = candidate.match(/\b[A-Za-z]{2,}\b/g)?.length ?? 0;
    if (candidate.length >= 45 && asciiWords >= 6) return false;
  }
  return false;
}

function detectDroppedEquationWarnings(
  pages: readonly NormalizedPage[],
  chapters: readonly ChapterSegmentSummary[],
): ExtractionCoverageWarning[] {
  const byChapter = new Map<
    string,
    { pages: Set<number>; blankEq: number; inlineGaps: number }
  >();

  for (const page of pages) {
    if (isGlobalListingPage(page)) continue;
    const chapterId = findChapterIdForPage(chapters, page.pageNumber) ?? "__doc__";
    const lines = page.text.replace(/\r\n?/g, "\n").split("\n");
    let pageBlankEq = 0;
    let pageInlineGaps = 0;

    for (let i = 0; i < lines.length; i++) {
      const trimmed = (lines[i] ?? "").trim();
      if (!trimmed) continue;
      if (STANDALONE_EQ_NUM_RE.test(trimmed)) {
        const prev = (lines[i - 1] ?? "").trim();
        // Standalone "(12)" line preceded by prose ending in ":" or text without "="
        // (and without an extracted stacked math block above it) indicates an
        // unextracted display equation (e.g., Word Equation Editor).
        if (
          !prev ||
          (!STANDALONE_EQ_NUM_RE.test(prev) && !hasStackedExtractedEquationBefore(lines, i))
        ) {
          pageBlankEq++;
        }
      }
      if (INLINE_FORMULA_GAP_RE.test(trimmed)) {
        pageInlineGaps++;
      }
    }

    if (pageBlankEq > 0 || pageInlineGaps > 0) {
      let rec = byChapter.get(chapterId);
      if (!rec) {
        rec = { pages: new Set<number>(), blankEq: 0, inlineGaps: 0 };
        byChapter.set(chapterId, rec);
      }
      rec.pages.add(page.pageNumber);
      rec.blankEq += pageBlankEq;
      rec.inlineGaps += pageInlineGaps;
    }
  }

  const warnings: ExtractionCoverageWarning[] = [];
  for (const [chapterId, rec] of byChapter.entries()) {
    if (rec.blankEq >= 2 || (rec.blankEq >= 1 && rec.inlineGaps >= 2) || rec.inlineGaps >= 5) {
      const sortedPages = [...rec.pages].toSorted((a, b) => a - b);
      warnings.push({
        code: "dropped_math_equations",
        severity: "MEDIUM",
        ...(chapterId !== "__doc__" ? { chapterId } : {}),
        pages: sortedPages,
        blankEquationCount: rec.blankEq,
        inlineGapCount: rec.inlineGaps,
        message: `Detected ${rec.blankEq} numbered equation(s) and ${rec.inlineGaps} inline formula gap(s) with missing selectable text on page(s) ${sortedPages.slice(0, 8).join(", ")} (common in Microsoft Word Equation Editor or vector-outlined PDFs). Automated numeric checks cannot verify unextracted equations; visually inspect rendered pages or run AI review.`,
      });
    }
  }
  return warnings;
}

const DEGREE_SUFFIX_RE =
  /(?:,\s*(?:M\.?A\.?S\.?|M\.?S\.?W\.?|M\.?S\.?|M\.?A\.?|M\.?Sc\.?|M\.?Ed\.?|M\.?P\.?H\.?|M\.?Phil\.?|M\.?B\.?A\.?|M\.?F\.?A\.?|B\.?A\.?|B\.?S\.?|B\.?Sc\.?|Ph\.?D\.?|Psy\.?D\.?|Ed\.?D\.?|J\.?D\.?|M\.?D\.?))+$/i;

function stripDegreeSuffix(raw: string): string {
  return raw.replace(DEGREE_SUFFIX_RE, "").replace(/[,;]+\s*$/, "").trim();
}

function isPlausibleAuthorName(raw: string): boolean {
  const s = stripDegreeSuffix(raw);
  if (s.length < 4 || s.length > 80) return false;
  if (
    /all\s+rights\s+reserved|university|faculty|department|chapter|abstract|table|figure|studies|education|dissertation|thesis|series|number|school|college|institute|committee|professor|chair|dean|provost|\b(?:approach|analysis|invariance|measurement|model(?:s|ing)?|evaluation|assessment|validation|examination|investigation|comparison|effects?|impact|theory|framework|method(?:s|ology)?|system|design|estimation|bayesian|psychometric|factor|multilevel|structural|latent|longitudinal|engagement|achievement|motivation)\b/i.test(
      s,
    )
  ) {
    return false;
  }
  const cleanForCheck = s.replace(/\s*\([A-Z][A-Za-zÀ-ÖØ-öø-ÿ.'’-]{1,24}\)/g, "").trim();
  if (!/^[A-Z][A-Za-zÀ-ÖØ-öø-ÿ.'’ -]+$/.test(cleanForCheck)) return false;
  if (cleanForCheck === cleanForCheck.toUpperCase()) return false;
  const words = cleanForCheck.split(/\s+/);
  return words.length >= 2 && words.length <= 6 && !/^(?:by|submitted|under)\b/i.test(cleanForCheck);
}

function extractTitlePageAuthor(pages: readonly NormalizedPage[]): string | undefined {
  const frontPages = pages.slice(0, 5);
  // Pass 1: Explicit author markers ("Authors\t...", copyright, "door", "by")
  for (const page of frontPages) {
    const lines = page.lines.map((l) => l.text.trim()).filter(Boolean);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] ?? "";
      // Pattern 1: Repository cover sheet "Authors\tLast, First"
      const repoMatch = /^Authors?\t(.+)$/i.exec(line);
      if (repoMatch?.[1]) {
        const rawAuthor = repoMatch[1].split(";")[0]?.trim() ?? "";
        const commaParts = rawAuthor.split(",").map((p) => p.trim()).filter(Boolean);
        const normalizedAuthor =
          commaParts.length === 2 ? `${commaParts[1]} ${commaParts[0]}` : rawAuthor;
        if (isPlausibleAuthorName(normalizedAuthor)) {
          return stripDegreeSuffix(normalizedAuthor);
        }
      }
      // Pattern 2: Inline copyright "© 2021 Jolien Geerlings" or "© Copyright by Inhan Kang 2022"
      const inlineCopy = /^(?:©|\(c\)|copyright)\s*(?:19|20)\d{2}\s+(.+)$/i.exec(line);
      if (inlineCopy?.[1] && isPlausibleAuthorName(inlineCopy[1])) {
        return stripDegreeSuffix(inlineCopy[1]);
      }
      const inlineCopyBy =
        /^(?:©|\(c\)|copyright)\s*(?:copyright\s+)?by\s+(.+?)\s+(?:19|20)\d{2}\s*$/i.exec(line);
      if (inlineCopyBy?.[1] && isPlausibleAuthorName(inlineCopyBy[1])) {
        return stripDegreeSuffix(inlineCopyBy[1]);
      }
      // Pattern 3: "© 2014" or "Copyrighted by" followed by author name on next line
      if (/^(?:(?:©|\(c\)|copyright)\s*(?:19|20)\d{2}|copyright(?:ed)?\s+by)\s*$/i.test(line)) {
        const next = lines[i + 1] ?? "";
        if (isPlausibleAuthorName(next)) {
          return stripDegreeSuffix(next);
        }
      }
      // Pattern 4: Dutch/European "door" or English "by" followed by author name
      if (/^(?:door|by)$/i.test(line)) {
        const next = lines[i + 1] ?? "";
        if (isPlausibleAuthorName(next)) {
          return stripDegreeSuffix(next);
        }
      }
      const inlineBy = /^by\s+(.+)$/i.exec(line);
      if (inlineBy?.[1] && isPlausibleAuthorName(inlineBy[1])) {
        return stripDegreeSuffix(inlineBy[1]);
      }
    }
  }
  // Pass 2: Positional cover-page heuristics when no explicit "by"/"©"/"door" marker exists
  for (const page of frontPages) {
    const lines = page.lines.map((l) => l.text.trim()).filter(Boolean);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] ?? "";
      // Pattern 5: "<Author Name>[, M.S.]" immediately before submission/degree statement
      // (single-line "A Dissertation Submitted to..." or two-line "A Dissertation\nSubmitted to...")
      const isSubmissionLine =
        /^(?:A\s+)?(?:thesis|dissertation)\s+(?:submitted|prepared|presented)\b/i.test(line) ||
        /^(?:Master['’`]?s|Doctoral|Ph\.?D\.?)\s+(?:thesis|dissertation)\b/i.test(line) ||
        (/^(?:A\s+)?(?:thesis|dissertation)\s*$/i.test(line) &&
          /^(?:submitted|prepared|presented)\b/i.test(lines[i + 1] ?? ""));
      if (isSubmissionLine && i > 0) {
        const prev = lines[i - 1] ?? "";
        if (isPlausibleAuthorName(prev)) {
          return stripDegreeSuffix(prev);
        }
      }
      // Pattern 6: Nordic/European thesis cover ("Lauri Hietajärvi" above title & "To be presented...")
      if (
        /^(?:To\s+be\s+presented\b|(?:Academic|Doctoral)\s+dissertation\b)/i.test(line) &&
        i > 0
      ) {
        for (let back = 1; back <= 6 && i - back >= 0; back++) {
          const cand = lines[i - back] ?? "";
          if (isPlausibleAuthorName(cand)) {
            return stripDegreeSuffix(cand);
          }
        }
      }
    }
  }
  return undefined;
}
const STANDALONE_LISTING_HEADING_RE =
  /^(?:LIST OF (?:FIGURES|TABLES|ILLUSTRATIONS)|TABLE OF CONTENTS|CONTENTS)$/i;
const GLOBAL_LISTING_HEADER_RE =
  /^(?:(?:\d+|[ivxlc]+)\s+)?(?:LIST OF (?:FIGURES|TABLES|ILLUSTRATIONS)|TABLE OF CONTENTS|CONTENTS)(?:\s+(?:\d+|[ivxlc]+))?$/i;
const DOTS_RE = /(?:\.\s?){6,}\s*[0-9ivxlc]+\s*$/gim;
const DOT_LEADER_LINE_RE = /(?:\.\s?){4,}\s*(?:\d+|[ivxlc]+)\s*$/i;
const TRAILING_PAGE_NUM_RE = /(?:\.\s?){4,}\s*(?:\d+|[ivxlc]+)\s*$|\s{2,}\d+\s*$/i;
const LEADING_PAGE_NUM_RE =
  /^\s*\d+\s+(?:Chapter|Appendix|Paper|Manuscript|Study|Part)\b/i;
const CITE_DOTTED_RE = /\b(Figure|Table)s?\s+([A-Z]?\.?\d+\.\d+(?:\.\d+)*)\b/g;

const FORMAL_STATEMENT_RE =
  /^\s*(?:#{1,4}\s+)?(\\begin\{(?:theorem|lemma|proposition|corollary|definition|conjecture|assumption|problem)\}\s*(?:\[([^\]]*)\])?\s*)?(Theorem|Lemma|Proposition|Corollary|Definition|Conjecture|Assumption|Open\s+Question|Problem)\s+([A-Z]?\.?\d+(?:\.\d+)*[a-z]?)(?:(\s*[.:–—-]\s*|\s+(?=[([]))|\s+|$)(.*)$/;
const HYPOTHESIS_RQ_RE =
  /^\s*(?:#{1,4}\s+)?(Hypothesis|Research\s+Question)\s+([A-Z]?\.?\d+(?:\.\d+)*[a-z]?)(?=[.\s:([]|$)\s*(?:[.:–—-]\s*)?(.*)$/i;
const SHORTHAND_HYP_RQ_RE =
  /^\s*(?:#{1,4}\s+)?(H|RQ)\s*(\d+(?:\.\d+)*[a-z]?)\s*[:.)–—-]\s+(.+)$/;

const CHAPTER_HEADING_RE =
  /^\s*(?:#{1,3}\s+)?(?:\\chapter\*?\{)?Chapter\s+(\d+|[IVXLCM]+)\b(?:\s*([:.–—-])(.*))?$/i;
const LATEX_CHAPTER_ONLY_RE = /^\s*\\chapter\*?\{([^}]+)\}\s*$/;
const PAPER_HEADING_RE =
  /^\s*(?:#{1,3}\s+)?(?:Paper|Manuscript)\s+(\d+|[IVXLCM]+)\b(?:\s*([:.–—-])(.*))?$/i;
const STUDY_HEADING_RE =
  /^\s*(?:#{1,3}\s+)?Study\s+(\d+|[IVXLCM]+)\b(?:\s*([:.–—-])(.*))?$/i;
const APPENDIX_HEADING_RE =
  /^\s*(?:#{1,3}\s+)?Appendix(?:\s+([A-Z]|\d+))?\b(?:\s*([:.–—-])(.*))?$/i;
const NUMBERED_SECTION_RE =
  /^\s*(?:#{1,2}\s+|\\section\*?\{)?(\d{1,2}|[IVXLCM]+)([.:])?\s+([A-Z][A-Za-z0-9 ,:()/&'’–—-]{2,90}\.?)\s*\}?\s*$/;
const ALL_CAPS_TITLE_RE = /^[A-Z][A-Z0-9 ,:()/&'’–—-]{2,80}$/;
const CANONICAL_ALLCAPS_CHAPTER_RE =
  /^(?:INTRODUCTION|BACKGROUND|LITERATURE\s+REVIEW|THEORETICAL\s+FRAMEWORK|INSTRUMENT|INSTRUMENTS|METHOD|METHODS|METHODOLOGY|STUDY\s+DESIGN|RESULTS|FINDINGS|ANALYSIS|DISCUSSION|GENERAL\s+DISCUSSION|DISCUSSION\s+AND\s+CONCLUSIONS?|CONCLUSIONS?\s+AND\s+DISCUSSION|CONCLUSION|CONCLUSIONS)$/;
const PROSE_WRAP_PREV_END_RE =
  /(?:\b(?:in|see|from|of|by|to|on|at|with|and|or|as|for|into|under|above|below|shown|presented|reported|summarized|summarised|listed|displayed|illustrated|depicted|given|provided|found|comparing|between|than|vs\.?)\s*$|[,;(]\s*$)/i;
const APPENDIX_TABLE_CAPTION_RE = /^\s*Appendix\s+([A-Z](?:\.\d+)?|\d+)\.\s+([A-Z].{8,})$/;
const REFERENCES_HEADING_RE =
  /^\s*(?:#{1,3}\s+)?(?:\d{1,2}\.?\s+)?(?:References|Bibliography|Works\s+Cited)(?:\s+(?:for|of)\s+[A-Za-z0-9 ,&'-]{3,70})?\s*$/i;
const APPENDICES_HEADING_RE = /^\s*(?:#{1,3}\s+)?Appendices\s*$/i;
const RAW_TEX_SIGNAL_RE = /\\(?:begin\{|caption(?:\[|\{|of\{))/;
const TEX_FLOAT_ENV_RE =
  /\\begin\{(figure\*?|table\*?|longtable|sidewaystable\*?)\}([\s\S]*?)\\end\{\1\}/g;
const TEX_CAPTION_OF_RE = /\\captionof\s*\{(figure|table)\}\s*(?:\[[^\]]*\]\s*)?\{/g;
const TEX_STATEMENT_ENV_RE =
  /\\begin\{(theorem|lemma|proposition|corollary|definition|conjecture|assumption|problem)\*?\}(?:\s*\[([^\]]*)\])?([\s\S]*?)\\end\{\1\*?\}/g;
const TEX_INCLUDEGRAPHICS_RE = /\\includegraphics(?:\[[^\]]*\])?\{([^}]+)\}/g;
const TEX_RASTER_EXT_RE = /\.(?:png|jpe?g|webp|bmp|tiff?|gif)$/i;
const TEX_VECTOR_EXT_RE = /\.(?:pdf|eps|svg|ps)$/i;
const TEX_TIKZ_RE = /\\begin\{tikz(?:picture|cd)\}/;

const SEED_PATTERNS: ReadonlyArray<{
  language: SeedLanguage;
  pattern: RegExp;
}> = [
  { language: "R", pattern: /\bset\.seed\s*\(\s*([^)]+)\)/ },
  { language: "R", pattern: /\bRNGkind\s*\(\s*([^)]*)\)/ },
  {
    language: "Python",
    pattern:
      /\b(?:np\.|numpy\.)?random\.(?:seed|default_rng|SeedSequence|RandomState)\s*\(\s*([^)]+)\)/,
  },
  { language: "Python", pattern: /\btorch\.manual_seed\s*\(\s*([^)]+)\)/ },
  { language: "SAS", pattern: /\bcall\s+streaminit\s*\(\s*([^)]+)\)/i },
  { language: "SAS", pattern: /\bran(?:uni|nor)\s*\(\s*(\d+)\s*\)/i },
  { language: "Mplus", pattern: /\bSEED\s*=\s*(\d+)\s*;/ },
  { language: "Stata", pattern: /\bset\s+seed\s+(\d+)\b/i },
  {
    language: "Julia/MATLAB",
    pattern: /\b(?:Random\.seed!|rng)\s*\(\s*([^)]+)\)/,
  },
  { language: "Generic", pattern: /\bSEED\s*=\s*(\d{2,})\b/i },
];

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
  0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
  0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function sha256HexSync(text: string): string {
  const raw = new TextEncoder().encode(text);
  const bitLen = raw.length * 8;
  const paddedLen = ((raw.length + 9 + 63) >> 6) << 6;
  const buf = new Uint8Array(paddedLen);
  buf.set(raw);
  buf[raw.length] = 0x80;
  const view = new DataView(buf.buffer);
  const hi = Math.floor(bitLen / 0x100000000);
  const lo = bitLen >>> 0;
  view.setUint32(paddedLen - 8, hi, false);
  view.setUint32(paddedLen - 4, lo, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const w15 = w[i - 15] ?? 0;
      const w2 = w[i - 2] ?? 0;
      const s0 = ((w15 >>> 7) | (w15 << 25)) ^ ((w15 >>> 18) | (w15 << 14)) ^ (w15 >>> 3);
      const s1 = ((w2 >>> 17) | (w2 << 15)) ^ ((w2 >>> 19) | (w2 << 13)) ^ (w2 >>> 10);
      w[i] = ((w[i - 16] ?? 0) + s0 + (w[i - 7] ?? 0) + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const s1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + ch + (SHA256_K[i] ?? 0) + (w[i] ?? 0)) >>> 0;
      const s0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((v) => v.toString(16).padStart(8, "0"))
    .join("");
}

function isUnpackedPdf(value: DissertationDocumentInput): value is UnpackedPdf {
  return typeof value === "object" && !Array.isArray(value) && "pageCount" in value && "text" in value;
}

function parsePlainLine(rawLine: string): { text: string; bold: boolean } {
  const trimmed = rawLine.trim();
  if (!trimmed) return { text: "", bold: false };
  const mdBoldLead = /^\*\*(.+?)\*\*(.*)$/.exec(trimmed);
  if (mdBoldLead) {
    const inner = mdBoldLead[1] ?? "";
    const tail = mdBoldLead[2] ?? "";
    return { text: (inner + tail).replace(/\*\*/g, "").trim(), bold: true };
  }
  const texBoldLead = /^\\textbf\{([^}]+)\}(.*)$/.exec(trimmed);
  if (texBoldLead) {
    const inner = texBoldLead[1] ?? "";
    const tail = texBoldLead[2] ?? "";
    return { text: (inner + tail).trim(), bold: true };
  }
  const texCaption = /^\\caption(?:\[[^\]]*\])?\{(.+)\}\s*$/.exec(trimmed);
  if (texCaption?.[1]) {
    return { text: texCaption[1].trim(), bold: true };
  }
  if (/^#{1,4}\s+/.test(trimmed)) {
    return { text: trimmed, bold: true };
  }
  return { text: trimmed, bold: false };
}

interface NormalizedLine {
  text: string;
  bold: boolean;
  fontSize?: number | undefined;
  rotated?: boolean | undefined;
  figureMode?: FigureMode | undefined;
}

interface NormalizedPage {
  pageNumber: number;
  text: string;
  lines: NormalizedLine[];
  drawingOpCount: number;
  rasterImageCount: number;
  hasLargeRasterImage: boolean;
}

function stripTexCommentsPerLine(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => {
      for (let i = 0; i < line.length; i++) {
        if (line[i] !== "%") continue;
        let backslashes = 0;
        for (let j = i - 1; j >= 0 && line[j] === "\\"; j--) {
          backslashes++;
        }
        if (backslashes % 2 === 0) {
          return line.slice(0, i);
        }
      }
      return line;
    })
    .join("\n");
}

function extractBalancedBraces(
  text: string,
  openBraceIdx: number,
): { content: string; endIdx: number } | null {
  if (text[openBraceIdx] !== "{") return null;
  let depth = 0;
  for (let i = openBraceIdx; i < text.length; i++) {
    const ch = text[i];
    if (ch === "\\") {
      i++;
      continue;
    }
    if (ch === "{") {
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0) {
        return {
          content: text.slice(openBraceIdx + 1, i),
          endIdx: i + 1,
        };
      }
    }
  }
  return null;
}

function cleanTexInlineText(raw: string): string {
  let out = raw;
  let labelIdx = out.indexOf("\\label{");
  while (labelIdx >= 0) {
    const balanced = extractBalancedBraces(out, labelIdx + 6);
    if (!balanced) break;
    out = `${out.slice(0, labelIdx)} ${out.slice(balanced.endIdx)}`;
    labelIdx = out.indexOf("\\label{");
  }
  for (let pass = 0; pass < 3; pass++) {
    out = out.replace(
      /\\(?:emph|textbf|textit|text|mathrm|texttt|mbox|operatorname)\s*\{([^{}]*)\}/g,
      "$1",
    );
  }
  return out
    .replace(/\\(?:ref|eqref|autoref|cref|cite[a-z]*)\s*\{[^}]*\}/g, " ")
    .replace(/\\[a-zA-Z]+\*?(?:\[[^\]]*\])?/g, " ")
    .replace(/[{}]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function extractTexCaptionFromBody(body: string): string | null {
  const capRe = /\\caption(?:\s*\[[^\]]*\])?\s*\{/g;
  const m = capRe.exec(body);
  if (!m) return null;
  const braceIdx = m.index + m[0].length - 1;
  const balanced = extractBalancedBraces(body, braceIdx);
  if (!balanced) return null;
  const cleaned = cleanTexInlineText(balanced.content);
  return cleaned || null;
}

function classifyTexFigureBody(body: string): FigureMode {
  let hasRaster = false;
  let hasVector = TEX_TIKZ_RE.test(body);
  for (const m of body.matchAll(TEX_INCLUDEGRAPHICS_RE)) {
    const target = (m[1] ?? "").trim();
    if (!target) continue;
    if (TEX_RASTER_EXT_RE.test(target)) {
      hasRaster = true;
    } else if (TEX_VECTOR_EXT_RE.test(target)) {
      hasVector = true;
    }
  }
  if (hasRaster) return "raster";
  if (hasVector) return "vector";
  return "none";
}

interface TexExtractionState {
  inDocument: boolean;
  ended: boolean;
  figureCount: number;
  tableCount: number;
  statementCounts: Map<StatementKind, number>;
}

function buildTexNormalizedPages(rawInput: string): NormalizedPage[] {
  const fullStripped = stripTexCommentsPerLine(rawInput);
  const hasBeginDocument = /\\begin\{document\}/.test(fullStripped);
  const chunks = rawInput.split("\f");
  const state: TexExtractionState = {
    inDocument: !hasBeginDocument,
    ended: false,
    figureCount: 0,
    tableCount: 0,
    statementCounts: new Map<StatementKind, number>(),
  };

  return chunks.map((chunk, idx) => {
    const strippedChunk = stripTexCommentsPerLine(chunk);
    let bodySlice = "";
    if (!state.ended) {
      let startPos = 0;
      if (!state.inDocument) {
        const beginMatch = /\\begin\{document\}/.exec(strippedChunk);
        if (beginMatch) {
          startPos = beginMatch.index + beginMatch[0].length;
          state.inDocument = true;
        }
      }
      if (state.inDocument) {
        const afterStart = strippedChunk.slice(startPos);
        const endMatch = /\\end\{document\}/.exec(afterStart);
        if (endMatch) {
          bodySlice = afterStart.slice(0, endMatch.index);
          state.ended = true;
        } else {
          bodySlice = afterStart;
        }
      }
    }

    const baseLines: NormalizedLine[] = strippedChunk
      .split("\n")
      .map(parsePlainLine)
      .filter((line) => line.text.length > 0);

    const synthesized: Array<{ pos: number; line: NormalizedLine }> = [];
    const floatRanges: Array<[number, number]> = [];
    let drawingOpCount = 0;
    let rasterImageCount = 0;
    let hasLargeRasterImage = false;

    if (bodySlice.length > 0) {
      for (const m of bodySlice.matchAll(TEX_FLOAT_ENV_RE)) {
        const envName = m[1] ?? "";
        const envBody = m[2] ?? "";
        const start = m.index ?? 0;
        const end = start + m[0].length;
        floatRanges.push([start, end]);

        const caption = extractTexCaptionFromBody(envBody);
        if (!caption) continue;
        const isFigure = envName.startsWith("figure");
        const mode: FigureMode | undefined = isFigure ? classifyTexFigureBody(envBody) : undefined;
        if (mode === "raster") {
          rasterImageCount++;
          hasLargeRasterImage = true;
        } else if (mode === "vector") {
          drawingOpCount += VECTOR_DRAWING_THRESHOLD;
        }

        let lineText: string;
        if (LABEL_RE.test(caption)) {
          lineText = caption;
        } else if (isFigure) {
          state.figureCount++;
          lineText = `Figure ${state.figureCount}: ${caption}`;
        } else {
          state.tableCount++;
          lineText = `Table ${state.tableCount}: ${caption}`;
        }
        synthesized.push({
          pos: start,
          line: {
            text: lineText,
            bold: true,
            ...(mode !== undefined ? { figureMode: mode } : {}),
          },
        });
      }

      for (const m of bodySlice.matchAll(TEX_CAPTION_OF_RE)) {
        const pos = m.index ?? 0;
        if (floatRanges.some(([lo, hi]) => pos >= lo && pos <= hi)) continue;
        const kindWord = (m[1] ?? "").toLowerCase();
        const braceIdx = pos + m[0].length - 1;
        const balanced = extractBalancedBraces(bodySlice, braceIdx);
        if (!balanced) continue;
        const caption = cleanTexInlineText(balanced.content);
        if (!caption) continue;
        const isFigure = kindWord === "figure";
        let lineText: string;
        if (LABEL_RE.test(caption)) {
          lineText = caption;
        } else if (isFigure) {
          state.figureCount++;
          lineText = `Figure ${state.figureCount}: ${caption}`;
        } else {
          state.tableCount++;
          lineText = `Table ${state.tableCount}: ${caption}`;
        }
        synthesized.push({
          pos,
          line: {
            text: lineText,
            bold: true,
            ...(isFigure ? { figureMode: "none" as const } : {}),
          },
        });
      }

      for (const m of bodySlice.matchAll(TEX_STATEMENT_ENV_RE)) {
        const rawKind = (m[1] ?? "").toLowerCase();
        const optTitle = cleanTexInlineText(m[2] ?? "");
        const stmtBody = cleanTexInlineText(m[3] ?? "");
        const kind = (rawKind.slice(0, 1).toUpperCase() + rawKind.slice(1)) as StatementKind;
        const alreadyNumbered = new RegExp(`^${kind}\\s+[A-Z]?\\.?\\d+`, "i").test(stmtBody);
        if (alreadyNumbered) continue;
        const nextNum = (state.statementCounts.get(kind) ?? 0) + 1;
        state.statementCounts.set(kind, nextNum);
        const title = (optTitle || stmtBody).slice(0, 140);
        synthesized.push({
          pos: m.index ?? 0,
          line: {
            text: title ? `${kind} ${nextNum}: ${title}` : `${kind} ${nextNum}.`,
            bold: true,
          },
        });
      }
    }

    synthesized.sort((left, right) => left.pos - right.pos);
    const lines = [...baseLines, ...synthesized.map((entry) => entry.line)];

    return {
      pageNumber: idx + 1,
      text: chunk,
      lines,
      drawingOpCount,
      rasterImageCount,
      hasLargeRasterImage,
    };
  });
}

function normalizePageMetrics(page: InventoryPageInput): NormalizedPage {
  const lines: NormalizedLine[] = page.lines
    ? page.lines
        .map((line) => {
          const maybeMode = (line as NormalizedLine).figureMode;
          return {
            text: line.text.trim(),
            bold: Boolean(line.bold),
            ...(typeof line.fontSize === "number" && Number.isFinite(line.fontSize)
              ? { fontSize: line.fontSize }
              : {}),
            ...(line.rotated ? { rotated: true } : {}),
            ...(maybeMode !== undefined ? { figureMode: maybeMode } : {}),
          };
        })
        .filter((line) => line.text.length > 0)
    : page.text
        .replace(/\r\n?/g, "\n")
        .split("\n")
        .map(parsePlainLine)
        .filter((line) => line.text.length > 0);

  return {
    pageNumber: page.pageNumber,
    text: page.text,
    lines,
    drawingOpCount: page.drawingOpCount ?? 0,
    rasterImageCount: page.rasterImageCount ?? 0,
    hasLargeRasterImage: Boolean(page.hasLargeRasterImage),
  };
}

function normalizeDocumentInput(
  input: DissertationDocumentInput,
  options?: BuildInventoryOptions,
): {
  filename: string;
  pageCount: number;
  pages: NormalizedPage[];
  fullText: string;
} {
  if (typeof input === "string") {
    const pages = RAW_TEX_SIGNAL_RE.test(input)
      ? buildTexNormalizedPages(input)
      : input.split("\f").map((chunk, idx) =>
          normalizePageMetrics({
            pageNumber: idx + 1,
            text: chunk,
          }),
        );
    return {
      filename: options?.filename ?? "manuscript.txt",
      pageCount: options?.pageCount ?? pages.length,
      pages,
      fullText: input,
    };
  }

  if (isUnpackedPdf(input)) {
    const meta: readonly ExtractedPdfPageMeta[] | undefined = input.pagesMeta;
    const pages =
      meta && meta.length > 0
        ? meta.map((p) =>
            normalizePageMetrics({
              pageNumber: p.pageNumber,
              text: p.text,
              lines: p.lines,
              drawingOpCount: p.drawingOpCount,
              rasterImageCount: p.rasterImageCount,
              hasLargeRasterImage: p.hasLargeRasterImage,
            }),
          )
        : input.text.split("\f").map((chunk, idx) =>
            normalizePageMetrics({
              pageNumber: idx + 1,
              text: chunk,
            }),
          );
    return {
      filename: options?.filename ?? input.filename,
      pageCount: options?.pageCount ?? input.pageCount,
      pages,
      fullText: input.text,
    };
  }

  const pages = input.map(normalizePageMetrics);
  const fullText = pages.map((p) => p.text).join("\n\n");
  const maxPageNum = pages.reduce((acc, p) => Math.max(acc, p.pageNumber), 0);
  return {
    filename: options?.filename ?? "dissertation.pdf",
    pageCount: options?.pageCount ?? Math.max(pages.length, maxPageNum),
    pages,
    fullText,
  };
}

function isStructuralOpeningLine(line: NormalizedLine): boolean {
  if (line.text.includes("\t")) return false;
  const trimmed = line.text.trim();
  if (!trimmed || DOT_LEADER_LINE_RE.test(trimmed) || LEADING_PAGE_NUM_RE.test(trimmed)) {
    return false;
  }
  if (TRAILING_PAGE_NUM_RE.test(trimmed) && !/^#{1,3}\s+/.test(trimmed)) {
    return false;
  }
  return (
    CHAPTER_HEADING_RE.test(trimmed) ||
    LATEX_CHAPTER_ONLY_RE.test(trimmed) ||
    PAPER_HEADING_RE.test(trimmed) ||
    STUDY_HEADING_RE.test(trimmed) ||
    APPENDIX_HEADING_RE.test(trimmed)
  );
}

function isGlobalListingPage(page: NormalizedPage): boolean {
  let labelsHere = 0;
  let leaderLines = 0;
  for (const line of page.lines) {
    if (LABEL_RE.test(line.text)) labelsHere++;
    if (TRAILING_PAGE_NUM_RE.test(line.text)) leaderLines++;
  }
  const dotLeaders = [...page.text.matchAll(DOTS_RE)].length;
  const listingLineIdx = page.lines.findIndex(
    (line) => !line.text.includes("\t") && STANDALONE_LISTING_HEADING_RE.test(line.text.trim()),
  );
  if (listingLineIdx >= 0) {
    if (page.lines.slice(0, listingLineIdx).some(isStructuralOpeningLine)) {
      return false;
    }
    return true;
  }
  const firstLine = page.lines[0]?.text.trim() ?? "";
  if (
    firstLine &&
    GLOBAL_LISTING_HEADER_RE.test(firstLine) &&
    (dotLeaders >= 2 || leaderLines >= 3)
  ) {
    return true;
  }
  if (labelsHere >= 1 && dotLeaders >= 2) return true;
  if (
    labelsHere >= 4 &&
    page.rasterImageCount === 0 &&
    !page.hasLargeRasterImage &&
    page.drawingOpCount < 20 &&
    leaderLines >= 2
  ) {
    return true;
  }
  return false;
}

function hasDotLeaderTocBlock(page: NormalizedPage): boolean {
  return [...page.text.matchAll(DOTS_RE)].length >= 3;
}

function classifyFigureMode(page: NormalizedPage): FigureMode {
  if (page.hasLargeRasterImage) return "raster";
  if (page.drawingOpCount >= VECTOR_DRAWING_THRESHOLD) return "vector";
  return "none";
}

function slugifyPart(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function cleanHeadingTitle(raw: string): string {
  return raw
    .replace(/\}\s*$/, "")
    .replace(/\s+/g, " ")
    .trim();
}

function computeMedianFontSize(pages: readonly NormalizedPage[]): number | undefined {
  const sizes: number[] = [];
  for (const page of pages) {
    if (isGlobalListingPage(page)) continue;
    for (const line of page.lines) {
      if (typeof line.fontSize === "number" && line.fontSize > 0) {
        sizes.push(line.fontSize);
      }
    }
  }
  if (sizes.length === 0) return undefined;
  const sorted = sizes.toSorted((left, right) => left - right);
  return sorted[Math.floor(sorted.length / 2)];
}

interface DetectedHeading {
  kind: ChapterSegmentKind;
  number: string;
  title: string;
  skipProseAudit: boolean;
  strongOpening: boolean;
  isNumberedSection: boolean;
}

interface DetectHeadingOptions {
  allowNumberedSections: boolean;
  allowCanonicalAllCapsSections?: boolean | undefined;
  medianFontSize: number | undefined;
  pageNumber?: number | undefined;
}

function isAllCapsSectionTitle(title: string): boolean {
  if (!ALL_CAPS_TITLE_RE.test(title)) return false;
  if (/[a-z]/.test(title)) return false;
  const upperCount = title.match(/[A-Z]/g)?.length ?? 0;
  return upperCount >= 3;
}

function detectChapterHeading(
  line: NormalizedLine,
  nextLine: NormalizedLine | undefined,
  opts: DetectHeadingOptions,
  nextNextLine?: NormalizedLine,
): DetectedHeading | null {
  if (line.rotated) return null;
  if (line.text.includes("\t")) return null;
  const trimmed = line.text.trim();
  if (!trimmed || trimmed.length > 140) return null;
  if (DOT_LEADER_LINE_RE.test(trimmed)) return null;

  const isLargeFont =
    typeof line.fontSize === "number" &&
    opts.medianFontSize !== undefined &&
    line.fontSize >= opts.medianFontSize * 1.25;

  if (LEADING_PAGE_NUM_RE.test(trimmed)) {
    const leadMatch = /^\s*(\d+)\s+/.exec(trimmed);
    const leadNum = leadMatch?.[1] ? Number(leadMatch[1]) : NaN;
    const isNumberedChapterHeading =
      isLargeFont &&
      line.bold &&
      Number.isInteger(leadNum) &&
      leadNum >= 1 &&
      leadNum <= 30 &&
      (opts.pageNumber === undefined || leadNum !== opts.pageNumber);
    if (!isNumberedChapterHeading) return null;
  }

  const isMarkdownHeading = /^#{1,3}\s+/.test(trimmed);
  const isTexChapter = /^\\chapter\*?\{/.test(trimmed);
  const isTexSection = /^\\section\*?\{/.test(trimmed);
  const isMarkdownOrTexHeading = isMarkdownHeading || isTexChapter || isTexSection;

  if (TRAILING_PAGE_NUM_RE.test(trimmed) && !isMarkdownOrTexHeading) {
    return null;
  }

  if (REFERENCES_HEADING_RE.test(trimmed)) {
    return {
      kind: "references",
      number: "ref",
      title: trimmed.replace(/^#{1,3}\s+/, "").trim(),
      skipProseAudit: true,
      strongOpening: true,
      isNumberedSection: false,
    };
  }

  if (APPENDICES_HEADING_RE.test(trimmed)) {
    return {
      kind: "appendix",
      number: "all",
      title: trimmed.replace(/^#{1,3}\s+/, "").trim(),
      skipProseAudit: false,
      strongOpening: true,
      isNumberedSection: false,
    };
  }

  const latexOnly = LATEX_CHAPTER_ONLY_RE.exec(trimmed);
  if (latexOnly?.[1] && !CHAPTER_HEADING_RE.test(trimmed)) {
    const title = cleanHeadingTitle(latexOnly[1]);
    return {
      kind: "chapter",
      number: slugifyPart(title) || "x",
      title,
      skipProseAudit: false,
      strongOpening: true,
      isNumberedSection: false,
    };
  }

  const matchHeading = (
    re: RegExp,
    kind: ChapterSegmentKind,
    defaultNumber: string,
    requireStrongBoundary: boolean,
  ): DetectedHeading | null => {
    const m = re.exec(trimmed);
    if (!m) return null;
    const number = (m[1] ?? defaultNumber).toUpperCase();
    const sep = m[2] ?? "";
    const rawTail = m[3] ?? "";
    if (
      sep === "." &&
      (/^\d/.test(rawTail) || (!line.bold && !isMarkdownOrTexHeading && /^[A-Z]\b/.test(rawTail)))
    ) {
      return null;
    }
    const rest = cleanHeadingTitle(rawTail);
    if (
      kind === "appendix" &&
      sep === "." &&
      !line.bold &&
      !isLargeFont &&
      !isMarkdownOrTexHeading &&
      rest.length > 0 &&
      (!m[1] || LABEL_RE.test(rest))
    ) {
      return null;
    }
    if (rest && PROSE_VERB_RE.test(rest) && !line.bold && !isMarkdownOrTexHeading && !sep) {
      return null;
    }
    if (
      requireStrongBoundary &&
      !line.bold &&
      !isMarkdownOrTexHeading &&
      !sep &&
      rest.length > 0
    ) {
      return null;
    }
    let title = rest;
    const standalone = rest.length === 0;
    const canJoinTitleLine = (
      baseText: string,
      baseLine: NormalizedLine,
      contLine: NormalizedLine | undefined,
    ): string | null => {
      if (!contLine || contLine.rotated) return null;
      const candidate = contLine.text.trim();
      if (
        !candidate ||
        candidate.length > 90 ||
        candidate.includes("\t") ||
        DOT_LEADER_LINE_RE.test(candidate) ||
        LABEL_RE.test(candidate) ||
        CHAPTER_HEADING_RE.test(candidate) ||
        APPENDIX_HEADING_RE.test(candidate) ||
        APPENDICES_HEADING_RE.test(candidate) ||
        REFERENCES_HEADING_RE.test(candidate) ||
        /^(?:abstract|introduction|summary|contents)$/i.test(candidate) ||
        /^(?:[A-Z]|\d+)\.\d+(?:\.\d+)?\s+/.test(candidate) ||
        PROSE_VERB_RE.test(candidate) ||
        /[.!?]\s+[A-Z]/.test(candidate)
      ) {
        return null;
      }
      const sameLargeFont =
        typeof baseLine.fontSize === "number" &&
        typeof contLine.fontSize === "number" &&
        opts.medianFontSize !== undefined &&
        baseLine.fontSize >= opts.medianFontSize * 1.15 &&
        Math.abs(contLine.fontSize - baseLine.fontSize) <= Math.max(1, baseLine.fontSize * 0.1);
      const sameEmphasis =
        (baseLine.bold && contLine.bold) ||
        (isAllCapsSectionTitle(baseText) && isAllCapsSectionTitle(candidate)) ||
        sameLargeFont;
      return sameEmphasis ? cleanHeadingTitle(candidate) : null;
    };

    if (!title && nextLine && !nextLine.rotated) {
      const candidate = nextLine.text.trim();
      const nextIsLargeFont =
        typeof nextLine.fontSize === "number" &&
        opts.medianFontSize !== undefined &&
        nextLine.fontSize >= opts.medianFontSize * 1.15;
      const runningHeaderProseContinuation =
        !line.bold &&
        !isLargeFont &&
        !isMarkdownOrTexHeading &&
        !nextLine.bold &&
        !nextIsLargeFont &&
        (/^[a-z(]/.test(candidate) || /[,;.]\s*$/.test(candidate));
      if (
        candidate.length > 0 &&
        candidate.length <= 100 &&
        !candidate.includes("\t") &&
        !DOT_LEADER_LINE_RE.test(candidate) &&
        !LABEL_RE.test(candidate) &&
        !PROSE_VERB_RE.test(candidate) &&
        !/[.!?]\s+[A-Z]/.test(candidate) &&
        !/^[a-z(]/.test(candidate) &&
        !runningHeaderProseContinuation
      ) {
        title = cleanHeadingTitle(candidate);
        const secondCont = canJoinTitleLine(title, nextLine, nextNextLine);
        if (secondCont) {
          title = `${title} ${secondCont}`.trim();
        }
      }
    } else if (title && nextLine) {
      const firstCont = canJoinTitleLine(title, line, nextLine);
      if (firstCont) {
        title = `${title} ${firstCont}`.trim();
      }
    }
    const labelPrefix =
      kind === "chapter"
        ? `Chapter ${number}`
        : kind === "paper"
          ? `Paper ${number}`
          : kind === "study"
            ? `Study ${number}`
            : `Appendix ${number}`;
    return {
      kind,
      number,
      title: title ? `${labelPrefix}: ${title}` : labelPrefix,
      skipProseAudit: false,
      strongOpening: isLargeFont || standalone || isMarkdownOrTexHeading,
      isNumberedSection: false,
    };
  };

  const explicit =
    matchHeading(CHAPTER_HEADING_RE, "chapter", "1", false) ??
    matchHeading(PAPER_HEADING_RE, "paper", "1", true) ??
    matchHeading(STUDY_HEADING_RE, "study", "1", true) ??
    matchHeading(APPENDIX_HEADING_RE, "appendix", "A", true);
  if (explicit) return explicit;

  if (opts.allowNumberedSections) {
    if (LABEL_RE.test(trimmed)) return null;
    const secMatch = NUMBERED_SECTION_RE.exec(trimmed);
    if (secMatch?.[1] && secMatch[3]) {
      const rawNum = secMatch[1].toUpperCase();
      const sep = secMatch[2] ?? "";
      if (/^\d+$/.test(rawNum)) {
        const parsed = Number(rawNum);
        if (!Number.isInteger(parsed) || parsed < 1 || parsed > 30) return null;
        if (
          sep === "" &&
          opts.pageNumber !== undefined &&
          opts.pageNumber > 1 &&
          parsed === opts.pageNumber
        ) {
          return null;
        }
      }
      const rawTitle = cleanHeadingTitle(secMatch[3]);
      if (/[.!?]\s+[A-Z]/.test(rawTitle)) return null;
      const secTitle = rawTitle.replace(/\.$/, "").trim();
      if (!secTitle || PROSE_VERB_RE.test(secTitle)) {
        return null;
      }
      const allCaps = isAllCapsSectionTitle(secTitle);
      const hasEmphasis = line.bold || isMarkdownOrTexHeading || isLargeFont;
      let accepted = false;
      if (sep !== "" && hasEmphasis) {
        accepted = true;
      } else if (sep === "" && hasEmphasis && allCaps) {
        accepted = true;
      } else if (
        sep === "" &&
        isLargeFont &&
        !/[.!?]$/.test(rawTitle) &&
        rawTitle.length <= 80
      ) {
        accepted = true;
      } else if (sep !== "" && allCaps) {
        const nextText = nextLine?.text.trim() ?? "";
        if (
          !nextLine ||
          (!DOT_LEADER_LINE_RE.test(nextText) &&
            (nextText.startsWith(`${rawNum}.1`) || /^[A-Z]/.test(nextText)))
        ) {
          accepted = true;
        }
      }
      if (!accepted) return null;
      return {
        kind: "chapter",
        number: rawNum,
        title: `${rawNum}. ${secTitle}`,
        skipProseAudit: false,
        strongOpening: isLargeFont || isMarkdownOrTexHeading || line.bold || allCaps,
        isNumberedSection: true,
      };
    }
  }

  if (opts.allowCanonicalAllCapsSections && CANONICAL_ALLCAPS_CHAPTER_RE.test(trimmed)) {
    const slug = slugifyPart(trimmed);
    const displayTitle = trimmed
      .toLowerCase()
      .replace(/\b[a-z]/g, (ch) => ch.toUpperCase());
    return {
      kind: "chapter",
      number: slug,
      title: displayTitle,
      skipProseAudit: false,
      strongOpening: true,
      isNumberedSection: true,
    };
  }

  return null;
}

function getSuppressedOutlineKinds(
  page: NormalizedPage,
  multiPageDoc: boolean,
  opts: DetectHeadingOptions,
): Set<ChapterSegmentKind> {
  const suppressed = new Set<ChapterSegmentKind>();
  if (!multiPageDoc) return suppressed;

  const byKind = new Map<ChapterSegmentKind, Set<string>>();
  const pageOpts: DetectHeadingOptions = { ...opts, pageNumber: page.pageNumber };
  for (let i = 0; i < page.lines.length; i++) {
    const line = page.lines[i];
    if (!line || DOT_LEADER_LINE_RE.test(line.text)) continue;
    const heading = detectChapterHeading(line, page.lines[i + 1], pageOpts);
    if (!heading || heading.kind === "references") continue;
    const seen = byKind.get(heading.kind) ?? new Set<string>();
    seen.add(heading.number);
    byKind.set(heading.kind, seen);
  }

  for (const [kind, numbers] of byKind.entries()) {
    if (numbers.size >= 2) {
      suppressed.add(kind);
    }
  }
  return suppressed;
}

export function segmentDissertationChapters(
  input: DissertationDocumentInput,
): ChapterSegment[] {
  const { pages } = normalizeDocumentInput(input);
  if (pages.length === 0) return [];

  const medianFontSize = computeMedianFontSize(pages);
  const multiPageDoc = pages.length > 1;
  const primaryDetectOpts: DetectHeadingOptions = {
    allowNumberedSections: false,
    medianFontSize,
  };

  let hasExplicitPrimaryHeading = false;
  for (const page of pages) {
    if (isGlobalListingPage(page)) continue;
    const suppressed = getSuppressedOutlineKinds(page, multiPageDoc, primaryDetectOpts);
    for (let i = 0; i < page.lines.length; i++) {
      const line = page.lines[i];
      if (!line || DOT_LEADER_LINE_RE.test(line.text)) continue;
      const heading = detectChapterHeading(line, page.lines[i + 1], primaryDetectOpts);
      if (
        heading &&
        (heading.kind === "chapter" || heading.kind === "paper" || heading.kind === "study") &&
        !suppressed.has(heading.kind)
      ) {
        hasExplicitPrimaryHeading = true;
        break;
      }
    }
    if (hasExplicitPrimaryHeading) break;
  }

  let hasNumberedSectionHeading = false;
  const canonicalAllCapsFound = new Set<string>();
  if (!hasExplicitPrimaryHeading) {
    const numberedProbeOpts: DetectHeadingOptions = {
      allowNumberedSections: true,
      medianFontSize,
    };
    for (const page of pages) {
      if (isGlobalListingPage(page)) continue;
      const dotLeaderBlock = hasDotLeaderTocBlock(page);
      const pageProbeOpts: DetectHeadingOptions = {
        ...numberedProbeOpts,
        pageNumber: page.pageNumber,
      };
      const suppressed = getSuppressedOutlineKinds(page, multiPageDoc, pageProbeOpts);
      for (let i = 0; i < page.lines.length; i++) {
        const line = page.lines[i];
        if (!line || line.rotated || line.text.includes("\t")) continue;
        if (dotLeaderBlock && DOT_LEADER_LINE_RE.test(line.text)) continue;
        const trimmed = line.text.trim();
        if (CANONICAL_ALLCAPS_CHAPTER_RE.test(trimmed)) {
          canonicalAllCapsFound.add(trimmed);
        }
        if (!hasNumberedSectionHeading) {
          const heading = detectChapterHeading(line, page.lines[i + 1], pageProbeOpts);
          if (heading?.isNumberedSection && !suppressed.has(heading.kind)) {
            hasNumberedSectionHeading = true;
          }
        }
      }
    }
  }

  const detectOpts: DetectHeadingOptions = {
    allowNumberedSections: !hasExplicitPrimaryHeading,
    allowCanonicalAllCapsSections:
      !hasExplicitPrimaryHeading &&
      !hasNumberedSectionHeading &&
      canonicalAllCapsFound.size >= 2,
    medianFontSize,
  };

  interface OpenSegment {
    id: string;
    baseId: string;
    kind: ChapterSegmentKind;
    number: string;
    title: string;
    startPage: number;
    endPage: number;
    lines: string[];
    skipProseAudit: boolean;
    strongOpening: boolean;
  }

  const segments: OpenSegment[] = [];
  const usedIds = new Map<string, number>();
  let current: OpenSegment | null = null;
  let foundStructuralHeading = false;

  const makeUniqueId = (base: string): string => {
    const count = usedIds.get(base) ?? 0;
    usedIds.set(base, count + 1);
    return count === 0 ? base : `${base}-${count + 1}`;
  };

  const pushSegment = (
    kind: ChapterSegmentKind,
    number: string,
    title: string,
    pageNumber: number,
    skipProseAudit: boolean,
    strongOpening: boolean,
    isNumberedSection: boolean,
  ): OpenSegment => {
    const baseId =
      kind === "front_matter"
        ? "front-matter"
        : kind === "references"
          ? "references"
          : isNumberedSection
            ? `section-${slugifyPart(number) || "1"}`
            : `${kind}-${slugifyPart(number) || "1"}`;
    const seg: OpenSegment = {
      id: makeUniqueId(baseId),
      baseId,
      kind,
      number,
      title,
      startPage: pageNumber,
      endPage: pageNumber,
      lines: [],
      skipProseAudit,
      strongOpening,
    };
    segments.push(seg);
    return seg;
  };

  const demoteSegmentIntoPrevious = (index: number): void => {
    const target = segments[index];
    if (!target) return;
    const prevCount = usedIds.get(target.baseId) ?? 1;
    if (prevCount <= 1) {
      usedIds.delete(target.baseId);
    } else {
      usedIds.set(target.baseId, prevCount - 1);
    }
    if (index > 0) {
      const prior = segments[index - 1];
      if (prior) {
        prior.lines.push(...target.lines);
        prior.endPage = Math.max(prior.endPage, target.endPage);
      }
      segments.splice(index, 1);
    } else {
      target.id = "front-matter";
      target.baseId = "front-matter";
      target.kind = "front_matter";
      target.number = "0";
      target.title = "Front Matter";
      target.skipProseAudit = false;
      target.strongOpening = false;
    }
  };

  for (const page of pages) {
    if (isGlobalListingPage(page)) {
      if (!current) {
        current = pushSegment("front_matter", "0", "Front Matter", page.pageNumber, false, false, false);
      }
      current.endPage = page.pageNumber;
      continue;
    }

    const dotLeaderBlock = hasDotLeaderTocBlock(page);
    const pageDetectOpts: DetectHeadingOptions = {
      ...detectOpts,
      pageNumber: page.pageNumber,
    };
    const suppressedKinds = getSuppressedOutlineKinds(page, multiPageDoc, pageDetectOpts);

    for (let i = 0; i < page.lines.length; i++) {
      const line = page.lines[i];
      if (!line) continue;
      const nextLineText = page.lines[i + 1]?.text;
      if (
        dotLeaderBlock &&
        (DOT_LEADER_LINE_RE.test(line.text) ||
          (nextLineText !== undefined && DOT_LEADER_LINE_RE.test(nextLineText)))
      ) {
        if (current) {
          current.endPage = page.pageNumber;
        }
        continue;
      }

      const prevLine = i > 0 ? page.lines[i - 1] : undefined;
      const nextLine = page.lines[i + 1];
      const nextNextLine = page.lines[i + 2];
      const isLineLargeFont =
        typeof line.fontSize === "number" &&
        medianFontSize !== undefined &&
        line.fontSize >= medianFontSize * 1.25;
      const isWrappedProseHeading =
        !line.bold &&
        !isLineLargeFont &&
        prevLine !== undefined &&
        PROSE_WRAP_PREV_END_RE.test(prevLine.text.trim());
      const heading = isWrappedProseHeading
        ? null
        : detectChapterHeading(line, nextLine, pageDetectOpts, nextNextLine);
      if (heading && !suppressedKinds.has(heading.kind)) {
        const isSameAsCurrent =
          current !== null &&
          current.kind === heading.kind &&
          current.number === heading.number;

        if (isSameAsCurrent && current) {
          const currentCharCount = current.lines.reduce((acc, s) => acc + s.length + 1, 0);
          const isTinyOrWeakStub =
            !current.strongOpening &&
            (heading.strongOpening ||
              currentCharCount < 1800 ||
              current.endPage - current.startPage <= 1);
          if (isTinyOrWeakStub && heading.strongOpening && page.pageNumber > current.startPage) {
            const curIdx = segments.indexOf(current);
            if (curIdx >= 0) {
              demoteSegmentIntoPrevious(curIdx);
            }
            foundStructuralHeading = true;
            current = pushSegment(
              heading.kind,
              heading.number,
              heading.title,
              page.pageNumber,
              heading.skipProseAudit,
              heading.strongOpening,
              heading.isNumberedSection,
            );
          }
        } else {
          const earlierIdx = segments.findIndex(
            (seg) => seg.kind === heading.kind && seg.number === heading.number,
          );
          let isRunningHeaderRepeat = false;
          if (earlierIdx >= 0) {
            const earlier = segments[earlierIdx];
            if (earlier) {
              const earlierCharCount = earlier.lines.reduce((acc, s) => acc + s.length + 1, 0);
              const isTinyEarlierStub =
                !earlier.strongOpening &&
                (heading.strongOpening ||
                  earlierCharCount < 1800 ||
                  earlier.endPage - earlier.startPage <= 1);
              if (isTinyEarlierStub && (heading.strongOpening || page.pageNumber > earlier.endPage + 1)) {
                demoteSegmentIntoPrevious(earlierIdx);
              } else if (
                heading.kind === "chapter" &&
                i <= 2 &&
                !line.bold &&
                !isLineLargeFont &&
                !heading.title.includes(": ") &&
                (earlier.strongOpening || earlierCharCount >= 1800 || earlier.endPage > earlier.startPage)
              ) {
                isRunningHeaderRepeat = true;
              }
            }
          }
          if (!isRunningHeaderRepeat) {
            foundStructuralHeading = true;
            current = pushSegment(
              heading.kind,
              heading.number,
              heading.title,
              page.pageNumber,
              heading.skipProseAudit,
              heading.strongOpening,
              heading.isNumberedSection,
            );
          }
        }
      }

      if (!current) {
        current = pushSegment("front_matter", "0", "Front Matter", page.pageNumber, false, false, false);
      }
      current.endPage = page.pageNumber;
      current.lines.push(line.text);
    }
  }

  if (!foundStructuralHeading) {
    const fullText = pages.map((p) => p.text).join("\n\n");
    const firstPage = pages[0]?.pageNumber ?? 1;
    const lastPage = pages[pages.length - 1]?.pageNumber ?? firstPage;
    return [
      {
        id: "document",
        kind: "document",
        number: "1",
        title: "Full Document",
        startPage: firstPage,
        endPage: lastPage,
        charCount: fullText.length,
        text: fullText,
        skipProseAudit: false,
      },
    ];
  }

  const firstSeg = segments[0];
  const secondSeg = segments[1];
  if (
    firstSeg &&
    firstSeg.kind === "front_matter" &&
    secondSeg &&
    (secondSeg.kind === "references" || secondSeg.kind === "appendix")
  ) {
    firstSeg.id = "main-text";
    firstSeg.baseId = "main-text";
    firstSeg.kind = "document";
    firstSeg.number = "1";
    firstSeg.title = "Main Text";
    firstSeg.skipProseAudit = false;
  }

  return segments.map((seg) => {
    const text = seg.lines.join("\n");
    return {
      id: seg.id,
      kind: seg.kind,
      number: seg.number,
      title: seg.title,
      startPage: seg.startPage,
      endPage: seg.endPage,
      charCount: text.length,
      text,
      skipProseAudit: seg.skipProseAudit,
    };
  });
}

function findChapterIdForPage(
  chapters: readonly ChapterSegmentSummary[],
  pageNumber: number,
): string | undefined {
  for (let i = chapters.length - 1; i >= 0; i--) {
    const ch = chapters[i];
    if (ch && pageNumber >= ch.startPage && pageNumber <= ch.endPage) {
      return ch.id;
    }
  }
  return undefined;
}

export function indexDissertationStatements(
  input: DissertationDocumentInput,
  chapters?: readonly ChapterSegmentSummary[],
): IndexedStatement[] {
  const { pages } = normalizeDocumentInput(input);
  const resolvedChapters =
    chapters ??
    segmentDissertationChapters(pages).map(({ text: _text, ...summary }) => summary);

  const found = new Map<string, IndexedStatement>();

  const recordStatement = (
    kind: StatementKind,
    number: string,
    rawTitle: string,
    pageNumber: number,
  ) => {
    const normNum = number.replace(/\.$/, "");
    const key = `${kind}:${normNum}`;
    const title = rawTitle.replace(/\s+/g, " ").trim().slice(0, 160);
    const existing = found.get(key);
    if (existing) {
      if (!existing.pages.includes(pageNumber)) {
        existing.pages.push(pageNumber);
      }
      if (!existing.title && title) {
        existing.title = title;
      }
      return;
    }
    const chapterId = findChapterIdForPage(resolvedChapters, pageNumber);
    found.set(key, {
      id: `${slugifyPart(kind)}-${slugifyPart(normNum)}`,
      kind,
      number: normNum,
      label: `${kind} ${normNum}`,
      title,
      page: pageNumber,
      pages: [pageNumber],
      ...(chapterId ? { chapterId } : {}),
      reviewStatus: REVIEW_STATUS_DEFAULT,
    });
  };

  for (const page of pages) {
    if (isGlobalListingPage(page)) continue;
    for (const line of page.lines) {
      const text = line.text.trim();
      if (!text || DOT_LEADER_LINE_RE.test(text)) continue;

      const formalMatch = FORMAL_STATEMENT_RE.exec(text);
      if (formalMatch?.[3] && formalMatch[4]) {
        const hasBegin = Boolean(formalMatch[1]);
        const optTitle = formalMatch[2] ?? "";
        const rawKind = formalMatch[3].replace(/\s+/g, " ");
        const kind = (
          /^open\s+question$/i.test(rawKind) ? "Open Question" : rawKind
        ) as StatementKind;
        const explicitSep = Boolean(formalMatch[5]);
        const rest = (formalMatch[6] ?? "").trim();
        if (
          !hasBegin &&
          !explicitSep &&
          !line.bold &&
          !/^#{1,4}\s+/.test(text) &&
          rest &&
          PROSE_VERB_RE.test(rest)
        ) {
          continue;
        }
        const title = optTitle ? `${optTitle}${rest ? ` — ${rest}` : ""}` : rest;
        recordStatement(kind, formalMatch[4], title, page.pageNumber);
        continue;
      }

      const hypMatch = HYPOTHESIS_RQ_RE.exec(text);
      if (hypMatch?.[1] && hypMatch[2]) {
        const kind: StatementKind = /^research/i.test(hypMatch[1])
          ? "Research Question"
          : "Hypothesis";
        const rest = hypMatch[3] ?? "";
        if (rest && PROSE_VERB_RE.test(rest) && !line.bold && !/^#{1,4}\s+/.test(text)) {
          continue;
        }
        recordStatement(kind, hypMatch[2], rest, page.pageNumber);
        continue;
      }

      const shortMatch = SHORTHAND_HYP_RQ_RE.exec(text);
      if (shortMatch?.[1] && shortMatch[2] && shortMatch[3]) {
        const kind: StatementKind = shortMatch[1] === "RQ" ? "Research Question" : "Hypothesis";
        recordStatement(kind, shortMatch[2], shortMatch[3], page.pageNumber);
      }
    }
  }

  return [...found.values()].toSorted(
    (left, right) => left.page - right.page || left.label.localeCompare(right.label),
  );
}

export function scanReproducibilitySeeds(
  input: DissertationDocumentInput,
  chapters?: readonly ChapterSegmentSummary[],
): SeedHit[] {
  const { pages } = normalizeDocumentInput(input);
  const resolvedChapters =
    chapters ??
    segmentDissertationChapters(pages).map(({ text: _text, ...summary }) => summary);

  const hits: SeedHit[] = [];
  let runningLine = 0;

  for (const page of pages) {
    const rawLines = page.text.replace(/\r\n?/g, "\n").split("\n");
    for (const rawLine of rawLines) {
      runningLine++;
      const trimmed = rawLine.trim();
      if (!trimmed) continue;
      for (const spec of SEED_PATTERNS) {
        const m = spec.pattern.exec(trimmed);
        if (!m) continue;
        const seedValue = (m[1] ?? "").trim();
        const chapterId = findChapterIdForPage(resolvedChapters, page.pageNumber);
        hits.push({
          language: spec.language,
          seedValue: seedValue || m[0].trim(),
          page: page.pageNumber,
          line: runningLine,
          ...(chapterId ? { chapterId } : {}),
          excerpt: trimmed.slice(0, 160),
        });
        break;
      }
    }
  }

  return hits;
}

export function buildSourceInventory(
  input: DissertationDocumentInput,
  options?: BuildInventoryOptions,
): SourceInventory {
  const normalized = normalizeDocumentInput(input, options);
  const chapterSegments = segmentDissertationChapters(normalized.pages);
  const chapterSummaries: ChapterSegmentSummary[] = chapterSegments.map(
    ({ text: _text, ...summary }) => summary,
  );

  interface ScoredItem extends SourceInventoryItem {
    score: number;
  }

  const found = new Map<string, ScoredItem>();

  for (const page of normalized.pages) {
    if (isGlobalListingPage(page)) continue;
    for (let k = 0; k < page.lines.length; k++) {
      const entry = page.lines[k];
      if (!entry) continue;
      const line = entry.text;
      const bold = entry.bold;
      const prevText = k > 0 ? (page.lines[k - 1]?.text.trim() ?? "") : "";
      const isWrappedProseRef = !bold && prevText.length > 0 && PROSE_WRAP_PREV_END_RE.test(prevText);

      const m = LABEL_RE.exec(line);
      if (!m?.[1] || !m[2]) {
        // Also inventory unnumbered appendix tables such as "Appendix A. Summary of means,
        // standard deviations, and internal consistencies..." when they contain moment data.
        const appMatch = !isWrappedProseRef ? APPENDIX_TABLE_CAPTION_RE.exec(line) : null;
        if (appMatch?.[1] && appMatch[2]) {
          const appId = appMatch[1];
          const appRest = appMatch[2].trim();
          if (
            !DOT_LEADER_LINE_RE.test(line) &&
            !(TRAILING_PAGE_NUM_RE.test(line) && !bold) &&
            !(PROSE_VERB_RE.test(appRest) && !bold)
          ) {
            let tableEndIdx = page.lines.length;
            for (let j = k + 1; j < page.lines.length; j++) {
              const jl = page.lines[j];
              if (jl && (LABEL_RE.test(jl.text) || APPENDIX_TABLE_CAPTION_RE.test(jl.text))) {
                tableEndIdx = j;
                break;
              }
            }
            const tableSliceText = page.lines
              .slice(k, tableEndIdx)
              .map((l) => l.text)
              .join("\n");
            if (detectMomentTable(appRest, tableSliceText)) {
              const label = `Appendix ${appId}`;
              const score = (bold ? 2 : 0) + 1;
              const prior = found.get(label);
              if (!prior || prior.score < score) {
                const chapterId = findChapterIdForPage(chapterSummaries, page.pageNumber);
                found.set(label, {
                  label,
                  kind: "table",
                  page: page.pageNumber,
                  ...(chapterId ? { chapterId } : {}),
                  title: appRest.replace(/\s+/g, " ").trim().slice(0, 220),
                  moments: true,
                  score,
                });
              }
            }
          }
        }
        continue;
      }

      if (isWrappedProseRef) continue;

      const kind = m[1].toLowerCase() as ExhibitKind;
      const number = m[2];
      const rest = (m[3] ?? "").trim();

      const captionStartRe = /^(?:[A-Z]|[a-z]-[A-Za-z]|[α-ωΑ-Ω])/;
      if (DOT_LEADER_LINE_RE.test(line)) continue;
      if (TRAILING_PAGE_NUM_RE.test(line) && !bold) continue;
      if (rest && isProseVerbLead(rest) && !bold) continue;
      if (rest && !captionStartRe.test(rest) && !bold) continue;

      const nextLine = page.lines[k + 1];
      if (!bold && !rest) {
        if (!nextLine || !captionStartRe.test(nextLine.text) || isProseVerbLead(nextLine.text)) {
          continue;
        }
      }

      const label = `${kind === "figure" ? "Figure" : "Table"} ${number}`;
      let rawTitle = (rest || nextLine?.text || "").replace(/\s+/g, " ").trim();
      let contIdx = rest ? k + 1 : k + 2;
      for (let step = 0; step < 2 && contIdx < page.lines.length; step++) {
        const contLine = page.lines[contIdx];
        if (!contLine) break;
        const ct = contLine.text.trim();
        if (
          !ct ||
          ct.length > 110 ||
          ct.includes("\t") ||
          LABEL_RE.test(ct) ||
          DOT_LEADER_LINE_RE.test(ct) ||
          /^\d+$/.test(ct) ||
          /^Note[:.]/i.test(ct)
        ) {
          break;
        }
        const looksIncomplete =
          /[=,:–—-]\s*$/.test(rawTitle) ||
          /\b(?:with|of|for|and|in|on|by|from|to|the|a|an|secondary|primary|general|dimension|dimensions)\s*$/i.test(
            rawTitle,
          );
        const contLooksContinuation =
          /^[a-z0-9.(=]/.test(ct) || (looksIncomplete && !PROSE_VERB_RE.test(ct));
        if (!looksIncomplete && !(/^[a-z=]/.test(ct) && !/[.!?]$/.test(rawTitle))) {
          break;
        }
        if (!contLooksContinuation) break;
        rawTitle = `${rawTitle} ${ct}`.replace(/\s+/g, " ").trim();
        contIdx++;
      }
      const title = rawTitle.slice(0, 220);
      const isStandaloneApaCaption = !rest && Boolean(nextLine && /^[A-Z]/.test(nextLine.text));
      const score =
        (bold ? 2 : 0) +
        (isStandaloneApaCaption ? 2 : rest && !PROSE_VERB_RE.test(rest) ? 1 : 0);

      const chapterId = findChapterIdForPage(chapterSummaries, page.pageNumber);
      let effectiveLabel = label;
      const existingBase = found.get(label);
      if (
        existingBase &&
        chapterId &&
        existingBase.chapterId &&
        existingBase.chapterId !== chapterId &&
        existingBase.title.toLowerCase().slice(0, 24) !== title.toLowerCase().slice(0, 24)
      ) {
        const chObj = chapterSummaries.find((c) => c.id === chapterId);
        if (chapterId.startsWith("appendix-")) {
          const appNum = chObj?.number && chObj.number !== "all" ? ` ${chObj.number}` : "";
          effectiveLabel = `Appendix${appNum} ${label}`;
        } else if (score >= 2 && chObj?.number) {
          const prefix =
            chObj.kind === "paper"
              ? `Paper ${chObj.number}`
              : chObj.kind === "study"
                ? `Study ${chObj.number}`
                : `Ch. ${chObj.number}`;
          effectiveLabel = `${prefix} ${label}`;
        }
      }

      const prior = found.get(effectiveLabel);
      if (prior && prior.score >= score) continue;

      // Scope table moment-detection to this table's own lines (from caption line k
      // down to the next exhibit label on the page) so unrelated prose paragraphs
      // above the table (e.g., "-1 SD" moderation notes) cannot trigger moments: true.
      let tableEndIdx = page.lines.length;
      for (let j = k + 1; j < page.lines.length; j++) {
        const jl = page.lines[j];
        if (jl && LABEL_RE.test(jl.text)) {
          tableEndIdx = j;
          break;
        }
      }
      const tableSliceText = page.lines
        .slice(k, tableEndIdx)
        .map((l) => l.text)
        .join("\n");

      const item: ScoredItem = {
        label: effectiveLabel,
        kind,
        page: page.pageNumber,
        ...(chapterId ? { chapterId } : {}),
        title,
        ...(kind === "figure"
          ? { mode: entry.figureMode ?? classifyFigureMode(page) }
          : { moments: detectMomentTable(title, tableSliceText) }),
        score,
      };
      found.set(effectiveLabel, item);
    }
  }

  const items: SourceInventoryItem[] = [...found.values()]
    .toSorted((left, right) => left.page - right.page || left.label.localeCompare(right.label))
    .map(({ score: _score, ...item }) => item);

  const statements = indexDissertationStatements(normalized.pages, chapterSummaries);
  const seeds = scanReproducibilitySeeds(normalized.pages, chapterSummaries);

  const figures = items.filter((i) => i.kind === "figure");
  const tables = items.filter((i) => i.kind === "table");
  const sourceSha256 = options?.sourceSha256 ?? sha256HexSync(normalized.fullText);
  const author = extractTitlePageAuthor(normalized.pages);

  return {
    tool: INVENTORY_TOOL,
    filename: normalized.filename,
    sourceSha256,
    ...(author ? { author } : {}),
    pageCount: normalized.pageCount,
    charCount: normalized.fullText.length,
    items,
    statements,
    seeds,
    chapters: chapterSummaries,
    summary: {
      totalExhibits: items.length,
      figures: figures.length,
      tables: tables.length,
      momentTables: tables.filter((t) => t.moments === true).length,
      vectorFigures: figures.filter((f) => f.mode === "vector").length,
      rasterFigures: figures.filter((f) => f.mode === "raster").length,
      noneFigures: figures.filter((f) => f.mode === "none").length,
      statements: statements.length,
      seeded: seeds.length > 0,
      seedCount: seeds.length,
      chapters: chapterSummaries.length,
    },
  };
}

export function findUncitedExhibitRefs(
  paperText: string,
  inventory: SourceInventory,
): string[] {
  const known = new Set(inventory.items.map((item) => item.label));
  const cited = new Set<string>();
  for (const match of paperText.matchAll(CITE_DOTTED_RE)) {
    const kind = match[1];
    const num = match[2];
    if (kind && num) {
      cited.add(`${kind} ${num}`);
    }
  }
  const errors: string[] = [];
  for (const label of [...cited].toSorted()) {
    if (!known.has(label)) {
      errors.push(`paper: cites ${label}, which is not an inventoried caption in the source`);
    }
  }
  return errors;
}

function isNonEmptyString(value: unknown, minLen = 1): value is string {
  return typeof value === "string" && value.trim().length >= minLen;
}

function hasValidPersonDecision(record: unknown): record is PersonDecisionRecord {
  if (typeof record !== "object" || record === null) return false;
  const r = record as Partial<PersonDecisionRecord>;
  return isNonEmptyString(r.date) && isNonEmptyString(r.channel) && isNonEmptyString(r.summary);
}

function validateIdentityChecks(label: string, entry: CoveragePlanEntry): string[] {
  const checks = entry.identityChecks;
  if (checks === "none") {
    if (!isNonEmptyString(entry.identityReason, 12)) {
      return [
        `source_items ${label}: identityChecks "none" requires identityReason (at least 12 characters)`,
      ];
    }
    return [];
  }
  if (!Array.isArray(checks) || checks.length === 0) {
    return [
      `source_items ${label}: use "read" requires identityChecks (non-empty array or "none" with identityReason)`,
    ];
  }
  const errors: string[] = [];
  for (const check of checks) {
    if (
      typeof check !== "object" ||
      check === null ||
      !isNonEmptyString(check.identity) ||
      typeof check.holds !== "boolean"
    ) {
      errors.push(
        `source_items ${label}: each identity check requires identity (string) and holds (boolean)`,
      );
      continue;
    }
    if (check.holds === false && !isNonEmptyString(check.disagreementId)) {
      errors.push(
        `source_items ${label}: failing identity check "${check.identity.slice(0, 48)}" requires disagreementId`,
      );
    }
  }
  return errors;
}

function validateUsesConsidered(label: string, entry: CoveragePlanEntry): string[] {
  const uc = entry.usesConsidered;
  if (typeof uc !== "object" || uc === null) {
    return [
      `source_items ${label}: use "excluded" requires usesConsidered { consistency, reconstruction, evidence }`,
    ];
  }
  const errors: string[] = [];
  const keys: ReadonlyArray<keyof UsesConsideredRecord> = [
    "consistency",
    "reconstruction",
    "evidence",
  ];
  for (const key of keys) {
    const rec = uc[key];
    if (
      typeof rec !== "object" ||
      rec === null ||
      typeof rec.useful !== "boolean" ||
      !isNonEmptyString(rec.why, 12)
    ) {
      errors.push(
        `source_items ${label}: usesConsidered.${key} requires useful (boolean) and a specific why (>= 12 chars)`,
      );
      continue;
    }
    if (rec.useful && !hasValidPersonDecision(rec.declinedByPerson)) {
      errors.push(
        `source_items ${label}: usesConsidered.${key} is useful, so read it (use: "read") or record declinedByPerson { date, channel, summary }`,
      );
    }
  }
  return errors;
}

function normalizeSourceInventoryInput(input: SourceInventoryInput): {
  sourceSha256: string;
  items: readonly SourceInventoryItem[];
} {
  const sourceSha256 = "sourceSha256" in input ? input.sourceSha256 : input.source_sha256;
  const items = Array.isArray(input.items) ? input.items : [];
  return { sourceSha256, items };
}

function normalizeIdentityCheck(
  raw: IdentityCheckRecord | SnakeCaseIdentityCheckRecord,
): IdentityCheckRecord {
  const disagreementId =
    "disagreementId" in raw && raw.disagreementId !== undefined
      ? raw.disagreementId
      : "disagreement_id" in raw && raw.disagreement_id !== undefined
        ? raw.disagreement_id
        : "disagreement" in raw && raw.disagreement !== undefined
          ? raw.disagreement
          : undefined;
  return {
    identity: raw.identity,
    holds: raw.holds,
    ...(raw.file !== undefined ? { file: raw.file } : {}),
    ...(disagreementId !== undefined ? { disagreementId } : {}),
  };
}

function normalizeUseConsideration(
  raw: UseConsiderationRecord | SnakeCaseUseConsiderationRecord | undefined,
): UseConsiderationRecord | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const declinedByPerson =
    "declinedByPerson" in raw && raw.declinedByPerson !== undefined
      ? raw.declinedByPerson
      : "declined_by_person" in raw && raw.declined_by_person !== undefined
        ? raw.declined_by_person
        : undefined;
  return {
    useful: raw.useful,
    why: raw.why,
    ...(declinedByPerson !== undefined ? { declinedByPerson } : {}),
  };
}

function normalizeUsesConsidered(
  raw: UsesConsideredRecord | SnakeCaseUsesConsideredRecord | undefined,
): UsesConsideredRecord | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const consistency = normalizeUseConsideration(raw.consistency);
  const reconstruction = normalizeUseConsideration(raw.reconstruction);
  const evidence = normalizeUseConsideration(raw.evidence);
  if (!consistency || !reconstruction || !evidence) {
    return raw as UsesConsideredRecord;
  }
  return { consistency, reconstruction, evidence };
}

function normalizeCoveragePlanEntry(
  raw: CoveragePlanEntry | SnakeCaseCoveragePlanEntry,
): CoveragePlanEntry {
  const dataFile =
    "dataFile" in raw && raw.dataFile !== undefined
      ? raw.dataFile
      : "data_file" in raw && raw.data_file !== undefined
        ? raw.data_file
        : undefined;
  const rawChecks =
    "identityChecks" in raw && raw.identityChecks !== undefined
      ? raw.identityChecks
      : "identity_checks" in raw && raw.identity_checks !== undefined
        ? raw.identity_checks
        : undefined;
  const identityChecks =
    rawChecks === "none"
      ? ("none" as const)
      : Array.isArray(rawChecks)
        ? rawChecks.map((check) =>
            typeof check === "object" && check !== null ? normalizeIdentityCheck(check) : check,
          )
        : undefined;
  const identityReason =
    "identityReason" in raw && raw.identityReason !== undefined
      ? raw.identityReason
      : "identity_reason" in raw && raw.identity_reason !== undefined
        ? raw.identity_reason
        : undefined;
  const rawUses =
    "usesConsidered" in raw && raw.usesConsidered !== undefined
      ? raw.usesConsidered
      : "uses_considered" in raw && raw.uses_considered !== undefined
        ? raw.uses_considered
        : undefined;
  const usesConsidered = normalizeUsesConsidered(rawUses);
  const reportedToPerson =
    "reportedToPerson" in raw && raw.reportedToPerson !== undefined
      ? raw.reportedToPerson
      : "reported_to_person" in raw && raw.reported_to_person !== undefined
        ? raw.reported_to_person
        : undefined;
  const sufficientStatistics =
    "sufficientStatistics" in raw && raw.sufficientStatistics !== undefined
      ? raw.sufficientStatistics
      : "sufficient_statistics" in raw && raw.sufficient_statistics !== undefined
        ? raw.sufficient_statistics
        : undefined;

  return {
    use: raw.use,
    ...(dataFile !== undefined ? { dataFile } : {}),
    ...(identityChecks !== undefined ? { identityChecks } : {}),
    ...(identityReason !== undefined ? { identityReason } : {}),
    ...(raw.reason !== undefined ? { reason: raw.reason } : {}),
    ...(usesConsidered !== undefined ? { usesConsidered } : {}),
    ...(reportedToPerson !== undefined ? { reportedToPerson } : {}),
    ...(sufficientStatistics !== undefined ? { sufficientStatistics } : {}),
  };
}

function normalizeCoveragePlanInput(plan: CoveragePlanInput): {
  sourceSha256?: string | undefined;
  items: Record<string, CoveragePlanEntry>;
  parseErrors: string[];
} {
  const sourceSha256 =
    plan.sourceSha256 ?? ("source_sha256" in plan ? plan.source_sha256 : undefined);
  const rawItems =
    "items" in plan && plan.items !== undefined
      ? plan.items
      : "source_items" in plan && plan.source_items !== undefined
        ? plan.source_items
        : undefined;
  const items: Record<string, CoveragePlanEntry> = {};
  const parseErrors: string[] = [];

  if (Array.isArray(rawItems)) {
    for (const entry of rawItems) {
      if (typeof entry !== "object" || entry === null || !isNonEmptyString(entry.label)) {
        parseErrors.push("source_items: each entry needs a non-empty label");
        continue;
      }
      const label = entry.label.trim();
      if (Object.hasOwn(items, label)) {
        parseErrors.push(`source_items ${label}: listed twice`);
      }
      items[label] = normalizeCoveragePlanEntry(entry);
    }
  } else if (typeof rawItems === "object" && rawItems !== null) {
    for (const [label, entry] of Object.entries(rawItems)) {
      if (typeof entry !== "object" || entry === null) {
        parseErrors.push(`source_items ${label}: entry must be an object`);
        continue;
      }
      items[label] = normalizeCoveragePlanEntry(entry);
    }
  }

  return {
    ...(sourceSha256 !== undefined ? { sourceSha256 } : {}),
    items,
    parseErrors,
  };
}

export function validateInventoryCoverage(
  inventory: SourceInventoryInput,
  plan: CoveragePlanInput,
): InventoryCoverageValidation {
  const normalizedInventory = normalizeSourceInventoryInput(inventory);
  const normalizedPlan = normalizeCoveragePlanInput(plan);
  const errors: string[] = [...normalizedPlan.parseErrors];
  if (
    isNonEmptyString(normalizedPlan.sourceSha256) &&
    isNonEmptyString(normalizedInventory.sourceSha256) &&
    normalizedPlan.sourceSha256.toLowerCase() !== normalizedInventory.sourceSha256.toLowerCase()
  ) {
    errors.push(
      `plan: sourceSha256 (${normalizedPlan.sourceSha256}) does not match inventory sourceSha256 (${normalizedInventory.sourceSha256})`,
    );
  }

  const known = new Map(normalizedInventory.items.map((item) => [item.label, item]));
  const planEntries = normalizedPlan.items;
  const unknownLabels: string[] = [];
  const missingLabels: string[] = [];
  let accountedExhibits = 0;
  let readCount = 0;
  let excludedCount = 0;

  for (const label of Object.keys(planEntries)) {
    if (!known.has(label)) {
      unknownLabels.push(label);
      errors.push(`source_items ${label}: not an inventoried caption in the source`);
    }
  }

  for (const item of normalizedInventory.items) {
    const entry = planEntries[item.label];
    const where =
      `p. ${item.page}` +
      (item.kind === "figure" && item.mode ? `, ${item.mode}` : "") +
      (item.kind === "table" && item.moments ? ", moments" : "");

    if (!entry) {
      missingLabels.push(item.label);
      errors.push(`source_items: ${item.label} (${where}) is in the source but missing from plan`);
      continue;
    }

    accountedExhibits++;

    if (entry.use === "read") {
      readCount++;
      if (item.kind === "table" || entry.identityChecks !== undefined) {
        errors.push(...validateIdentityChecks(item.label, entry));
      }
    } else if (entry.use === "excluded") {
      excludedCount++;
      if (!isNonEmptyString(entry.reason, 12)) {
        errors.push(
          `source_items ${item.label}: use "excluded" requires a specific reason (>= 12 chars)`,
        );
      }
      errors.push(...validateUsesConsidered(item.label, entry));
    } else {
      errors.push(`source_items ${item.label}: use must be "read" or "excluded"`);
    }

    if (item.kind === "table" && item.moments === true) {
      const stats = entry.sufficientStatistics;
      if (
        typeof stats !== "object" ||
        stats === null ||
        typeof stats.found !== "boolean" ||
        typeof stats.sufficient !== "boolean" ||
        !isNonEmptyString(stats.why, 8)
      ) {
        errors.push(
          `source_items ${item.label}: moments table requires sufficientStatistics { found, sufficient, why }`,
        );
      } else if (
        entry.use === "excluded" &&
        stats.sufficient === true &&
        !hasValidPersonDecision(entry.usesConsidered?.reconstruction?.declinedByPerson)
      ) {
        errors.push(
          `source_items ${item.label}: printed moments are marked sufficient; read and reconstruct instead of excluding (or record usesConsidered.reconstruction.declinedByPerson)`,
        );
      }
    }
  }

  return {
    valid: errors.length === 0,
    totalExhibits: normalizedInventory.items.length,
    accountedExhibits,
    readCount,
    excludedCount,
    missingLabels,
    unknownLabels,
    errors,
  };
}

export function buildInventoryPlanStub(
  inventory: SourceInventory,
  format: "yaml" | "json" = "yaml",
): string {
  if (format === "json") {
    const items: Record<string, Record<string, unknown>> = {};
    for (const item of inventory.items) {
      items[item.label] = {
        use: "read",
        ...(item.kind === "table"
          ? {
              identityChecks: [
                {
                  identity: "TODO: check printed arithmetic / totals / df",
                  holds: true,
                },
              ],
            }
          : {
              dataFile: "TODO: digitized-or-extracted-values.csv",
            }),
        ...(item.kind === "table" && item.moments
          ? {
              sufficientStatistics: {
                found: true,
                sufficient: false,
                why: "TODO: explain whether printed means, SDs, correlations/covariances, and Ns reproduce the model",
              },
            }
          : {}),
      };
    }
    return JSON.stringify(
      {
        sourceSha256: inventory.sourceSha256,
        items,
      },
      null,
      2,
    );
  }

  const lines: string[] = [
    `sourceSha256: ${JSON.stringify(inventory.sourceSha256)}`,
    "items:",
  ];
  for (const item of inventory.items) {
    const note =
      `p. ${item.page}` +
      (item.kind === "figure" && item.mode ? `, ${item.mode}` : "") +
      (item.kind === "table" && item.moments ? ", moments" : "");
    lines.push(`  ${JSON.stringify(item.label)}: # ${note}: ${item.title.slice(0, 70)}`);
    lines.push('    use: "" # "read" or "excluded"');
    if (item.kind === "table") {
      lines.push("    identityChecks: [] # list of { identity, holds, disagreementId? } or \"none\"");
    }
    if (item.kind === "table" && item.moments) {
      lines.push("    sufficientStatistics: { found: false, sufficient: false, why: \"\" }");
    }
  }
  return `${lines.join("\n")}\n`;
}

const RADICAL_PREFIX_RE = /(?:[√∛∜]|sqrt\s*\()\s*\(?\s*$/i;

function replaceTexSqrtBraces(text: string): string {
  let out = text;
  let searchFrom = 0;
  while (searchFrom < out.length) {
    const idx = out.indexOf("\\sqrt", searchFrom);
    if (idx < 0) break;
    let cursor = idx + 5;
    while (cursor < out.length && (out[cursor] === " " || out[cursor] === "\t")) {
      cursor++;
    }
    if (out[cursor] === "[") {
      const closeBracket = out.indexOf("]", cursor + 1);
      if (closeBracket < 0) {
        searchFrom = cursor + 1;
        continue;
      }
      cursor = closeBracket + 1;
      while (cursor < out.length && (out[cursor] === " " || out[cursor] === "\t")) {
        cursor++;
      }
    }
    if (out[cursor] !== "{") {
      searchFrom = cursor + 1;
      continue;
    }
    const balanced = extractBalancedBraces(out, cursor);
    if (!balanced) {
      searchFrom = cursor + 1;
      continue;
    }
    const replacement = `sqrt(${balanced.content})`;
    out = `${out.slice(0, idx)}${replacement}${out.slice(balanced.endIdx)}`;
    searchFrom = idx + 5;
  }
  return out;
}

function shouldInsertMathSpace(prev: string, next: string): boolean {
  return /[A-Za-z0-9]/.test(prev) && /[A-Za-z0-9]/.test(next);
}

function stripTexMathDelimiters(text: string): string {
  let out = "";
  let i = 0;

  while (i < text.length) {
    const ch = text[i];
    if (ch === "\\") {
      let bs = 0;
      while (i + bs < text.length && text[i + bs] === "\\") {
        bs++;
      }
      const after = text[i + bs] ?? "";
      if (bs % 2 === 1 && (after === "(" || after === ")" || after === "[" || after === "]")) {
        if (bs > 1) {
          out += "\\".repeat(bs - 1);
        }
        const prev = out.length > 0 ? (out[out.length - 1] ?? "") : "";
        const next = text[i + bs + 1] ?? "";
        if (shouldInsertMathSpace(prev, next)) {
          out += " ";
        }
        i += bs + 1;
        continue;
      }
      if (bs % 2 === 1 && after === "$") {
        if (bs > 1) {
          out += "\\".repeat(bs - 1);
        }
        out += "$";
        i += bs + 1;
        continue;
      }
      out += "\\".repeat(bs);
      i += bs;
      continue;
    }
    if (ch === "$") {
      const len = text[i + 1] === "$" ? 2 : 1;
      const prev = out.length > 0 ? (out[out.length - 1] ?? "") : "";
      const next = text[i + len] ?? "";
      if (shouldInsertMathSpace(prev, next)) {
        out += " ";
      }
      i += len;
      continue;
    }
    out += ch ?? "";
    i++;
  }
  return out;
}

export function normalizeTexSegmentForAudit(tex: string): string {
  let out = stripTexCommentsPerLine(tex).replace(/\\%/g, "%");
  out = replaceTexSqrtBraces(out);
  out = out
    .replace(
      /(\d+(?:\.\d+)?)\s*\\(?:times|cdot)\s*10\s*\^\s*\{\s*([+-]?\d+)\s*\}/g,
      "$1e$2",
    )
    .replace(/(\d+(?:\.\d+)?)\s*\\(?:times|cdot)\s*10\s*\^\s*([+-]?\d)/g, "$1e$2")
    .replace(/(?<![A-Za-z0-9.])10\s*\^\s*\{\s*([+-]?\d+)\s*\}/g, "1e$1")
    .replace(/\\chi\s*\^\s*\{?\s*2\s*\}?/g, "χ²")
    .replace(/\\pm\b/g, "±")
    .replace(/\\times\b/g, "×")
    .replace(/\\cdot\b/g, "·")
    .replace(/\\leq?\b/g, "<=")
    .replace(/\\geq?\b/g, ">=")
    .replace(/\\neq\b/g, "!=")
    .replace(/\\approx\b/g, "≈")
    .replace(/\\(?:left|right)(?=\s*[()[\]|.])/g, "");

  for (let pass = 0; pass < 3; pass++) {
    out = out.replace(
      /\\(?:textbf|textit|emph|textrm|mathrm|text|texttt|mbox|mathit|mathbf)\s*\{([^{}]*)\}/g,
      "$1",
    );
  }

  return stripTexMathDelimiters(out);
}

function checkRadicalHaystack(haystack: string, needle: string): boolean | null {
  if (!needle) return null;
  let searchFrom = 0;
  let foundAny = false;
  while (searchFrom <= haystack.length) {
    const idx = haystack.indexOf(needle, searchFrom);
    if (idx < 0) break;
    foundAny = true;
    const prefix = haystack.slice(Math.max(0, idx - 8), idx);
    if (!RADICAL_PREFIX_RE.test(prefix)) {
      return false;
    }
    searchFrom = idx + needle.length;
  }
  return foundAny ? true : null;
}

function isRadicalProductInText(text: string, excerpt: string): boolean {
  const direct = checkRadicalHaystack(text, excerpt.trim());
  if (direct !== null) return direct;

  const normText = text.replace(/\s+/g, " ");
  const normExcerpt = excerpt.replace(/\s+/g, " ").trim();
  const normalized = checkRadicalHaystack(normText, normExcerpt);
  return normalized === true;
}

function locateFindingPage(
  chapterPages: readonly NormalizedPage[],
  needles: readonly string[],
): number | undefined {
  if (chapterPages.length === 0) return undefined;
  const normalizedPages = chapterPages.map((p) => ({
    pageNumber: p.pageNumber,
    haystack: p.text.replace(/\s+/g, " ").toLowerCase(),
  }));

  for (const rawNeedle of needles) {
    const cleaned = rawNeedle.replace(/\s+/g, " ").trim().toLowerCase();
    if (cleaned.length < 4) continue;
    const candidates = [cleaned];
    if (cleaned.length > 44) {
      candidates.push(cleaned.slice(0, 44), cleaned.slice(-44));
    }
    for (const cand of candidates) {
      for (const page of normalizedPages) {
        if (page.haystack.includes(cand)) {
          return page.pageNumber;
        }
      }
    }
  }

  if (chapterPages.length === 1) {
    return chapterPages[0]?.pageNumber;
  }
  return undefined;
}

function buildSegmentMatchKeys(segment: ChapterSegment): Set<string> {
  const keys = new Set<string>();
  const add = (value: string) => {
    const normalized = value.trim().toLowerCase();
    if (normalized) keys.add(normalized);
  };
  add(segment.id);
  if (segment.number) {
    add(segment.number);
    add(`${segment.kind}-${segment.number}`);
    add(`${segment.kind}${segment.number}`);
    if (segment.kind === "chapter") {
      add(`ch-${segment.number}`);
      add(`ch${segment.number}`);
    } else if (segment.kind === "appendix") {
      add(`app-${segment.number}`);
      add(`app${segment.number}`);
    }
  }
  return keys;
}

export async function auditDissertationByChapter(
  input: DissertationDocumentInput,
  options?: DissertationAuditOptions,
): Promise<DissertationAuditReport> {
  const normalized = normalizeDocumentInput(input, options);
  const inventory = buildSourceInventory(normalized.pages, {
    filename: normalized.filename,
    sourceSha256: options?.sourceSha256,
    pageCount: normalized.pageCount,
  });
  const segments = segmentDissertationChapters(normalized.pages);
  const isTexSource =
    RAW_TEX_SIGNAL_RE.test(normalized.fullText) ||
    normalized.filename.toLowerCase().endsWith(".tex");

  const requestedChapterIds = (options?.chapterIds ?? [])
    .map((id) => id.trim())
    .filter((id) => id.length > 0);
  const hasChapterFilter = requestedChapterIds.length > 0;
  const requestedSet = new Set(requestedChapterIds.map((id) => id.toLowerCase()));
  const matchedRequested = new Set<string>();

  const chapterResults: ChapterAuditResult[] = [];
  let chaptersAudited = 0;
  let chaptersSkipped = 0;
  let scannedCharCount = 0;
  let consistentChecks = 0;
  let inconclusiveChecks = 0;
  let totalFlags = 0;

  for (const segment of segments) {
    const summary: ChapterSegmentSummary = {
      id: segment.id,
      kind: segment.kind,
      number: segment.number,
      title: segment.title,
      startPage: segment.startPage,
      endPage: segment.endPage,
      charCount: segment.charCount,
      skipProseAudit: segment.skipProseAudit,
    };

    let filteredOut = false;
    if (hasChapterFilter) {
      const matchKeys = buildSegmentMatchKeys(segment);
      const matched = [...matchKeys].filter((key) => requestedSet.has(key));
      if (matched.length > 0) {
        for (const key of matched) matchedRequested.add(key);
      } else {
        filteredOut = true;
      }
    }

    const shouldSkip =
      filteredOut ||
      segment.skipProseAudit ||
      segment.text.trim().length === 0 ||
      (segment.kind === "front_matter" && options?.auditFrontMatter === false);

    if (shouldSkip) {
      chaptersSkipped++;
      chapterResults.push({
        chapter: summary,
        skipped: true,
        skipReason: filteredOut
          ? "Filtered out by requested chapterIds option"
          : segment.skipProseAudit
            ? "Bibliography/References section skipped to prevent reference-list prose drift false positives"
            : segment.text.trim().length === 0
              ? "Empty or front-matter listing segment"
              : "Front matter auditing disabled by caller option",
        scannedCharCount: 0,
        totalFlags: 0,
        consistentChecks: 0,
        inconclusiveChecks: 0,
        findings: {
          numberChecks: [],
          statChecks: [],
          grimChecks: [],
          phraseChecks: [],
          advancedChecks: [],
          logicChecks: [],
        },
        findingLocators: [],
      });
      continue;
    }

    chaptersAudited++;
    const scanText = isTexSource ? normalizeTexSegmentForAudit(segment.text) : segment.text;
    const report = await runDeterministicAudit(
      "Dissertation chapter excerpt",
      scanText,
      options?.snapshot ?? null,
    );

    const rawChapterPages = normalized.pages.filter(
      (p) => p.pageNumber >= segment.startPage && p.pageNumber <= segment.endPage,
    );
    const chapterPages = isTexSource
      ? rawChapterPages.map((p) => ({ ...p, text: normalizeTexSegmentForAudit(p.text) }))
      : rawChapterPages;

    const filteredNumberChecks = report.numberChecks.filter(
      (c) => !(c.proof.method === "product" && isRadicalProductInText(scanText, c.excerpt)),
    );

    const findingLocators: ChapterFindingLocator[] = [];
    for (const c of filteredNumberChecks) {
      const page = locateFindingPage(chapterPages, [c.excerpt, c.proof.reported]);
      findingLocators.push({
        detector: c.proof.method,
        severity: "HIGH",
        label: `Arithmetic discrepancy (${c.proof.method})`,
        excerpt: c.excerpt,
        chapterId: segment.id,
        ...(page !== undefined ? { page } : {}),
      });
    }
    for (const s of report.statChecks) {
      const page = locateFindingPage(chapterPages, [s.rawMatch]);
      findingLocators.push({
        detector: "statcheck",
        severity: s.severity,
        label: s.isDecisionError ? "Statcheck decision error" : "Statcheck p-value mismatch",
        excerpt: s.rawMatch,
        chapterId: segment.id,
        ...(page !== undefined ? { page } : {}),
      });
    }
    for (const g of report.grimChecks) {
      const page = locateFindingPage(chapterPages, [g.rawMatch]);
      findingLocators.push({
        detector: "grim",
        severity: g.severity,
        label: "GRIM granularity inconsistency",
        excerpt: g.rawMatch,
        chapterId: segment.id,
        ...(page !== undefined ? { page } : {}),
      });
    }
    for (const p of report.phraseChecks) {
      const page = locateFindingPage(chapterPages, [p.snippet, p.phrase]);
      findingLocators.push({
        detector: "phrases",
        severity: p.severity,
        label: p.kind,
        excerpt: p.snippet,
        chapterId: segment.id,
        ...(page !== undefined ? { page } : {}),
      });
    }
    for (const a of report.advancedChecks) {
      const page = locateFindingPage(chapterPages, [a.excerpt, a.reported]);
      findingLocators.push({
        detector: a.detector,
        severity: a.severity,
        label: a.label,
        excerpt: a.excerpt,
        chapterId: segment.id,
        ...(page !== undefined ? { page } : {}),
      });
    }
    for (const l of report.logicChecks) {
      const page = locateFindingPage(chapterPages, [l.excerpt, l.reported]);
      findingLocators.push({
        detector: l.detector,
        severity: l.severity,
        label: l.label,
        excerpt: l.excerpt,
        chapterId: segment.id,
        ...(page !== undefined ? { page } : {}),
      });
    }

    const chapterFlags =
      filteredNumberChecks.length +
      report.statChecks.length +
      report.grimChecks.length +
      report.phraseChecks.length +
      report.advancedChecks.length +
      report.logicChecks.length;
    const chapterConsistent = report.calculationReview.matches.length;
    const chapterInconclusive = report.calculationReview.inconclusive;

    scannedCharCount += segment.charCount;
    consistentChecks += chapterConsistent;
    inconclusiveChecks += chapterInconclusive;
    totalFlags += chapterFlags;

    chapterResults.push({
      chapter: summary,
      skipped: false,
      scannedCharCount: segment.charCount,
      totalFlags: chapterFlags,
      consistentChecks: chapterConsistent,
      inconclusiveChecks: chapterInconclusive,
      findings: {
        numberChecks: filteredNumberChecks,
        statChecks: report.statChecks,
        grimChecks: report.grimChecks,
        phraseChecks: report.phraseChecks,
        advancedChecks: report.advancedChecks,
        logicChecks: report.logicChecks,
      },
      findingLocators,
    });
  }

  const coverageValidation = options?.coveragePlan
    ? validateInventoryCoverage(inventory, options.coveragePlan)
    : undefined;

  const unmatchedChapterIds = hasChapterFilter
    ? requestedChapterIds.filter((id) => !matchedRequested.has(id.toLowerCase()))
    : [];

  const allExtractionWarnings = detectDroppedEquationWarnings(
    normalized.pages,
    inventory.chapters,
  );
  const extractionWarnings = hasChapterFilter
    ? allExtractionWarnings.filter(
        (w) => !w.chapterId || matchedRequested.has(w.chapterId.toLowerCase()),
      )
    : allExtractionWarnings;

  return {
    filename: inventory.filename,
    sourceSha256: inventory.sourceSha256,
    pageCount: inventory.pageCount,
    charCount: inventory.charCount,
    inventory,
    chapters: chapterResults,
    ...(hasChapterFilter ? { filteredChapterIds: requestedChapterIds } : {}),
    ...(unmatchedChapterIds.length > 0 ? { unmatchedChapterIds } : {}),
    ...(coverageValidation ? { coverageValidation } : {}),
    ...(extractionWarnings.length > 0 ? { extractionWarnings } : {}),
    totals: {
      chaptersTotal: segments.length,
      chaptersAudited,
      chaptersSkipped,
      scannedCharCount,
      consistentChecks,
      inconclusiveChecks,
      totalFlags,
      exhibitsTotal: inventory.summary.totalExhibits,
      momentTables: inventory.summary.momentTables,
      statementsTotal: inventory.summary.statements,
      seedsTotal: inventory.summary.seedCount,
    },
    auditedAt: new Date().toISOString(),
  };
}

export type DisagreementClassification =
  | "reproduction_bug_fixed"
  | "benign_rounding_or_mcse"
  | "ambiguous_method_underspecified"
  | "verified_paper_discrepancy";

export type FigureAgreementTarget = "published_table" | "replication" | "neither";

export interface DisagreementPlotCheck {
  figureLabel?: string | undefined;
  figure_label?: string | undefined;
  digitizedValue?: number | undefined;
  digitized_value?: number | undefined;
  readingError?: number | undefined;
  reading_error?: number | undefined;
  agreesWith?: FigureAgreementTarget | undefined;
  agrees_with?: FigureAgreementTarget | undefined;
}

export type DisagreementValidationMode = "external_replication" | "author_draft";

export interface DisagreementHypothesisInput {
  side?: string | undefined;
  statement?: string | undefined;
  claim?: string | undefined;
  tested?: boolean | undefined;
  outcome?: string | undefined;
}

export interface DisagreementRecordInput {
  id?: string | undefined;
  exhibitLabel?: string | undefined;
  exhibit_label?: string | undefined;
  exhibit?: string | undefined;
  metric?: string | undefined;
  claim?: string | undefined;
  publishedValue?: string | number | undefined;
  published_value?: string | number | undefined;
  reported?: string | number | undefined;
  replicatedValue?: string | number | undefined;
  replicated_value?: string | number | undefined;
  computed?: string | number | undefined;
  selfErrorHypothesis?: string | undefined;
  self_error_hypothesis?: string | undefined;
  selfErrorRuledOutBy?: string | undefined;
  self_error_ruled_out_by?: string | undefined;
  paperErrorHypothesis?: string | undefined;
  paper_error_hypothesis?: string | undefined;
  classification?: string | undefined;
  status?: string | undefined;
  source_detector?: string | undefined;
  sourceDetector?: string | undefined;
  resolution?: string | undefined;
  hypotheses?: readonly DisagreementHypothesisInput[] | undefined;
  plottedIn?: DisagreementPlotCheck | undefined;
  plotted_in?: DisagreementPlotCheck | undefined;
  correspondingFigure?: string | undefined;
  corresponding_figure?: string | undefined;
  figureExhibit?: string | undefined;
  figure_exhibit?: string | undefined;
}

export type DisagreementRecordsInput =
  | readonly DisagreementRecordInput[]
  | { disagreements: readonly DisagreementRecordInput[] };

export interface ValidateDisagreementOptions {
  inventory?: SourceInventoryInput | undefined;
  mode?: DisagreementValidationMode | undefined;
}

export interface DisagreementValidationResult {
  valid: boolean;
  totalRecords: number;
  verifiedDiscrepancies: number;
  errors: string[];
}

export type AvailabilityStatus = "present" | "absent" | "gated" | "not_applicable";

export interface AvailabilityPlaceInput {
  status?: string | undefined;
  checkedDate?: string | undefined;
  checked_date?: string | undefined;
  detail?: string | undefined;
  urlOrIdentifier?: string | undefined;
  url_or_identifier?: string | undefined;
  claimsPublicData?: boolean | undefined;
  claims_public_data?: boolean | undefined;
  claimsPublicCode?: boolean | undefined;
  claims_public_code?: boolean | undefined;
}

export interface AvailabilityLedgerInput {
  manuscriptStatement?: AvailabilityPlaceInput | undefined;
  manuscript_statement?: AvailabilityPlaceInput | undefined;
  publisherSupplement?: AvailabilityPlaceInput | undefined;
  publisher_supplement?: AvailabilityPlaceInput | undefined;
  dataRepository?: AvailabilityPlaceInput | undefined;
  data_repository?: AvailabilityPlaceInput | undefined;
  codeHost?: AvailabilityPlaceInput | undefined;
  code_host?: AvailabilityPlaceInput | undefined;
  archivalRecord?: AvailabilityPlaceInput | undefined;
  archival_record?: AvailabilityPlaceInput | undefined;
  requireArchivalSnapshot?: boolean | undefined;
  require_archival_snapshot?: boolean | undefined;
}

export interface AvailabilityValidationOptions {
  requireArchivalSnapshot?: boolean | undefined;
}

export interface AvailabilityLedgerValidationResult {
  valid: boolean;
  placesChecked: number;
  contradictions: string[];
  warnings: string[];
  errors: string[];
}

const VALID_DISAGREEMENT_CLASSIFICATIONS = new Set<DisagreementClassification>([
  "reproduction_bug_fixed",
  "benign_rounding_or_mcse",
  "ambiguous_method_underspecified",
  "verified_paper_discrepancy",
]);

const VALID_FIGURE_AGREEMENT = new Set<FigureAgreementTarget>([
  "published_table",
  "replication",
  "neither",
]);

const VALID_AVAILABILITY_STATUSES = new Set<AvailabilityStatus>([
  "present",
  "absent",
  "gated",
  "not_applicable",
]);

const PLACEHOLDER_EXPLANATION_RE =
  /^(?:none|n\/?a|na|tbd|todo|checked|verified|ok|same|nothing|unknown|not\s+applicable|looks\s+fine|no\s+(?:bug|bugs|error|errors|issue|issues|self[- ]?error)s?|checked\s+(?:script|code|again))\.?$/i;

const STRICT_ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function isConcreteText(value: unknown, minLen: number): value is string {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (trimmed.length < minLen) return false;
  return !PLACEHOLDER_EXPLANATION_RE.test(trimmed);
}

function isReportedNumericOrString(value: unknown): value is string | number {
  if (typeof value === "number") return Number.isFinite(value);
  return typeof value === "string" && value.trim().length > 0;
}

function isStrictIsoDate(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = STRICT_ISO_DATE_RE.exec(value.trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

function collectInventoryLabels(inventory: SourceInventoryInput): {
  allLabels: Set<string>;
  exhibitLabels: Set<string>;
} {
  const exhibitLabels = new Set<string>();
  const allLabels = new Set<string>();
  for (const item of inventory.items) {
    exhibitLabels.add(item.label);
    allLabels.add(item.label);
  }
  if ("statements" in inventory && Array.isArray(inventory.statements)) {
    for (const stmt of inventory.statements) {
      allLabels.add(stmt.label);
    }
  }
  return { allLabels, exhibitLabels };
}

const WORKBENCH_STATUS_TO_CLASSIFICATION: Record<string, DisagreementClassification> = {
  explained: "benign_rounding_or_mcse",
  fixed_in_code: "reproduction_bug_fixed",
  fixed_in_prose: "verified_paper_discrepancy",
};

function normalizeHypothesisSide(side: unknown): "ours" | "paper" | null {
  const s = typeof side === "string" ? side.trim().toLowerCase() : "";
  if (s === "ours" || s === "check" || s === "self") return "ours";
  if (s === "draft" || s === "source" || s === "paper" || s === "author") return "paper";
  return null;
}

function extractWorkbenchHypotheses(hypotheses: readonly DisagreementHypothesisInput[] | undefined): {
  selfErrorHypothesis?: string | undefined;
  selfErrorRuledOutBy?: string | undefined;
  paperErrorHypothesis?: string | undefined;
} {
  if (!Array.isArray(hypotheses) || hypotheses.length === 0) return {};
  const ours = hypotheses.find((h) => h && normalizeHypothesisSide(h.side) === "ours");
  const paper = hypotheses.find((h) => h && normalizeHypothesisSide(h.side) === "paper");
  const selfText = ours?.statement ?? ours?.claim;
  const selfOutcome = ours?.tested === true ? ours.outcome : undefined;
  const paperText = paper?.statement ?? paper?.claim;
  return {
    ...(isNonEmptyString(selfText) ? { selfErrorHypothesis: selfText.trim() } : {}),
    ...(isNonEmptyString(selfOutcome) ? { selfErrorRuledOutBy: selfOutcome.trim() } : {}),
    ...(isNonEmptyString(paperText) ? { paperErrorHypothesis: paperText.trim() } : {}),
  };
}

export function validateDisagreementRecords(
  records: DisagreementRecordsInput,
  options?: ValidateDisagreementOptions,
): DisagreementValidationResult {
  const mode: DisagreementValidationMode =
    options?.mode === "author_draft" ? "author_draft" : "external_replication";
  const rawList: readonly DisagreementRecordInput[] | null = Array.isArray(records)
    ? records
    : typeof records === "object" &&
        records !== null &&
        "disagreements" in records &&
        Array.isArray(records.disagreements)
      ? records.disagreements
      : null;

  if (!rawList) {
    return {
      valid: false,
      totalRecords: 0,
      verifiedDiscrepancies: 0,
      errors: ["disagreements: expected an array or an object with a disagreements array"],
    };
  }

  const inventoryLabels = options?.inventory
    ? collectInventoryLabels(options.inventory)
    : undefined;

  const errors: string[] = [];
  const seenIds = new Set<string>();
  let verifiedDiscrepancies = 0;

  for (let idx = 0; idx < rawList.length; idx++) {
    const rec = rawList[idx];
    const tag = `disagreements[${idx}]`;
    if (typeof rec !== "object" || rec === null) {
      errors.push(`${tag}: record must be an object`);
      continue;
    }

    const id = isNonEmptyString(rec.id) ? rec.id.trim() : "";
    const prefix = id ? `disagreement ${id}` : tag;
    if (!id) {
      errors.push(`${tag}: id must be a non-empty string`);
    } else if (seenIds.has(id)) {
      errors.push(`${prefix}: duplicate disagreement id`);
    } else {
      seenIds.add(id);
    }

    const exhibitLabel = rec.exhibitLabel ?? rec.exhibit_label ?? rec.exhibit;
    if (!isNonEmptyString(exhibitLabel)) {
      errors.push(`${prefix}: exhibitLabel must be a non-empty string`);
    } else if (inventoryLabels && !inventoryLabels.allLabels.has(exhibitLabel.trim())) {
      errors.push(
        `${prefix}: exhibitLabel "${exhibitLabel.trim()}" does not match any inventoried exhibit or statement`,
      );
    }

    const metric = rec.metric ?? rec.claim ?? rec.exhibit;
    if (!isNonEmptyString(metric)) {
      errors.push(`${prefix}: metric or claim must be a non-empty string`);
    }

    const publishedValue = rec.publishedValue ?? rec.published_value ?? rec.reported;
    if (!isReportedNumericOrString(publishedValue)) {
      errors.push(`${prefix}: publishedValue must be a finite number or non-empty string`);
    }

    const replicatedValue = rec.replicatedValue ?? rec.replicated_value ?? rec.computed;
    if (!isReportedNumericOrString(replicatedValue)) {
      errors.push(`${prefix}: replicatedValue must be a finite number or non-empty string`);
    }

    const normalizedStatus =
      typeof rec.status === "string" ? rec.status.trim().toLowerCase() : "";
    const sourceDetector =
      typeof (rec.sourceDetector ?? rec.source_detector) === "string"
        ? String(rec.sourceDetector ?? rec.source_detector).trim().toLowerCase()
        : "";
    const isAiAssisted = sourceDetector === "ai-helper" || sourceDetector === "ai-harness";
    const isAuthorDraftOpen =
      mode === "author_draft" &&
      !isAiAssisted &&
      (normalizedStatus === "open" || normalizedStatus === "deferred") &&
      rec.classification === undefined;

    const fromHypotheses = extractWorkbenchHypotheses(rec.hypotheses);
    const selfErrorHypothesis =
      rec.selfErrorHypothesis ?? rec.self_error_hypothesis ?? fromHypotheses.selfErrorHypothesis;
    const rawClassification =
      rec.classification ??
      (normalizedStatus && Object.hasOwn(WORKBENCH_STATUS_TO_CLASSIFICATION, normalizedStatus)
        ? WORKBENCH_STATUS_TO_CLASSIFICATION[normalizedStatus]
        : undefined);
    const selfErrorRuledOutBy =
      rec.selfErrorRuledOutBy ?? rec.self_error_ruled_out_by ?? fromHypotheses.selfErrorRuledOutBy;
    const paperErrorHypothesis =
      rec.paperErrorHypothesis ??
      rec.paper_error_hypothesis ??
      fromHypotheses.paperErrorHypothesis;

    if (!isAuthorDraftOpen) {
      if (!isConcreteText(selfErrorHypothesis, 12)) {
        errors.push(
          `${prefix}: selfErrorHypothesis must state a concrete self-error hypothesis (>= 12 chars, non-placeholder)`,
        );
      }

      const isValidClass =
        typeof rawClassification === "string" &&
        VALID_DISAGREEMENT_CLASSIFICATIONS.has(rawClassification as DisagreementClassification);
      if (!isValidClass) {
        errors.push(
          `${prefix}: classification must be one of reproduction_bug_fixed, benign_rounding_or_mcse, ambiguous_method_underspecified, verified_paper_discrepancy`,
        );
      }

      if (
        rawClassification === "verified_paper_discrepancy" ||
        rawClassification === "ambiguous_method_underspecified"
      ) {
        if (!isConcreteText(selfErrorRuledOutBy, 12)) {
          errors.push(
            `${prefix}: classification "${rawClassification}" requires a concrete selfErrorRuledOutBy diagnostic (>= 12 chars, non-placeholder)`,
          );
        }
      } else if (selfErrorRuledOutBy !== undefined && !isConcreteText(selfErrorRuledOutBy, 12)) {
        errors.push(
          `${prefix}: selfErrorRuledOutBy, when provided, must be concrete (>= 12 chars, non-placeholder)`,
        );
      }

      if (rawClassification === "verified_paper_discrepancy") {
        verifiedDiscrepancies++;
        if (!isConcreteText(paperErrorHypothesis, 12)) {
          errors.push(
            `${prefix}: classification "verified_paper_discrepancy" requires a concrete paperErrorHypothesis (>= 12 chars, non-placeholder)`,
          );
        }
      }
    }

    const declaredFigure =
      rec.correspondingFigure ??
      rec.corresponding_figure ??
      rec.figureExhibit ??
      rec.figure_exhibit;
    const plottedIn = rec.plottedIn ?? rec.plotted_in;

    if (isNonEmptyString(declaredFigure) && !plottedIn) {
      errors.push(
        `${prefix}: correspondingFigure "${declaredFigure.trim()}" declared without plottedIn figure digitization check`,
      );
    }

    if (plottedIn !== undefined) {
      if (typeof plottedIn !== "object" || plottedIn === null) {
        errors.push(`${prefix}: plottedIn must be an object`);
      } else {
        const figLabel = plottedIn.figureLabel ?? plottedIn.figure_label;
        if (!isNonEmptyString(figLabel)) {
          errors.push(`${prefix}: plottedIn.figureLabel must be a non-empty string`);
        } else if (inventoryLabels && !inventoryLabels.exhibitLabels.has(figLabel.trim())) {
          errors.push(
            `${prefix}: plottedIn.figureLabel "${figLabel.trim()}" does not exist in source inventory`,
          );
        }

        const digitizedValue = plottedIn.digitizedValue ?? plottedIn.digitized_value;
        if (typeof digitizedValue !== "number" || !Number.isFinite(digitizedValue)) {
          errors.push(`${prefix}: plottedIn.digitizedValue must be a finite number`);
        }

        const readingError = plottedIn.readingError ?? plottedIn.reading_error;
        if (
          readingError !== undefined &&
          (typeof readingError !== "number" || !Number.isFinite(readingError) || readingError < 0)
        ) {
          errors.push(`${prefix}: plottedIn.readingError must be a non-negative finite number`);
        }

        const agreesWith = plottedIn.agreesWith ?? plottedIn.agrees_with;
        if (
          agreesWith !== undefined &&
          !VALID_FIGURE_AGREEMENT.has(agreesWith)
        ) {
          errors.push(
            `${prefix}: plottedIn.agreesWith must be one of published_table, replication, neither`,
          );
        }
      }
    }
  }

  return {
    valid: errors.length === 0,
    totalRecords: rawList.length,
    verifiedDiscrepancies,
    errors,
  };
}

interface NormalizedAvailabilityPlace {
  status?: AvailabilityStatus | undefined;
  checkedDate?: string | undefined;
  detail?: string | undefined;
  urlOrIdentifier?: string | undefined;
  claimsPublicData?: boolean | undefined;
  claimsPublicCode?: boolean | undefined;
}

const AVAILABILITY_PLACES: ReadonlyArray<{
  key: keyof Pick<
    AvailabilityLedgerInput,
    | "manuscriptStatement"
    | "publisherSupplement"
    | "dataRepository"
    | "codeHost"
    | "archivalRecord"
  >;
  snakeKey: keyof Pick<
    AvailabilityLedgerInput,
    | "manuscript_statement"
    | "publisher_supplement"
    | "data_repository"
    | "code_host"
    | "archival_record"
  >;
  requiresUrlWhenPresent: boolean;
}> = [
  {
    key: "manuscriptStatement",
    snakeKey: "manuscript_statement",
    requiresUrlWhenPresent: false,
  },
  {
    key: "publisherSupplement",
    snakeKey: "publisher_supplement",
    requiresUrlWhenPresent: false,
  },
  {
    key: "dataRepository",
    snakeKey: "data_repository",
    requiresUrlWhenPresent: true,
  },
  {
    key: "codeHost",
    snakeKey: "code_host",
    requiresUrlWhenPresent: true,
  },
  {
    key: "archivalRecord",
    snakeKey: "archival_record",
    requiresUrlWhenPresent: true,
  },
];

export function validateAvailabilityLedger(
  ledger: AvailabilityLedgerInput,
  options?: AvailabilityValidationOptions,
): AvailabilityLedgerValidationResult {
  if (typeof ledger !== "object" || ledger === null) {
    return {
      valid: false,
      placesChecked: 0,
      contradictions: [],
      warnings: [],
      errors: ["availability ledger must be an object containing all 5 availability places"],
    };
  }

  const errors: string[] = [];
  const contradictions: string[] = [];
  const warnings: string[] = [];
  const normalized: Partial<Record<string, NormalizedAvailabilityPlace>> = {};
  let placesChecked = 0;

  for (const spec of AVAILABILITY_PLACES) {
    const raw = ledger[spec.key] ?? ledger[spec.snakeKey];
    if (typeof raw !== "object" || raw === null) {
      errors.push(`availability.${spec.key}: missing required place entry`);
      continue;
    }

    let placeValid = true;
    const rawStatus = raw.status;
    let status: AvailabilityStatus | undefined;
    if (
      typeof rawStatus === "string" &&
      VALID_AVAILABILITY_STATUSES.has(rawStatus as AvailabilityStatus)
    ) {
      status = rawStatus as AvailabilityStatus;
    } else {
      errors.push(
        `availability.${spec.key}: status must be one of present, absent, gated, not_applicable`,
      );
      placeValid = false;
    }

    const checkedDate = raw.checkedDate ?? raw.checked_date;
    if (!isStrictIsoDate(checkedDate)) {
      errors.push(`availability.${spec.key}: checkedDate must be a valid YYYY-MM-DD ISO date`);
      placeValid = false;
    }

    const detail = raw.detail;
    if (!isConcreteText(detail, 8)) {
      errors.push(
        `availability.${spec.key}: detail must be a specific non-placeholder explanation (>= 8 chars)`,
      );
      placeValid = false;
    }

    const urlOrIdentifier = raw.urlOrIdentifier ?? raw.url_or_identifier;
    if (spec.requiresUrlWhenPresent && status === "present") {
      if (!isConcreteText(urlOrIdentifier, 4)) {
        errors.push(
          `availability.${spec.key}: status "present" requires a non-placeholder urlOrIdentifier`,
        );
        placeValid = false;
      }
    }

    const claimsPublicData = raw.claimsPublicData ?? raw.claims_public_data;
    const claimsPublicCode = raw.claimsPublicCode ?? raw.claims_public_code;

    normalized[spec.key] = {
      ...(status !== undefined ? { status } : {}),
      ...(typeof checkedDate === "string" ? { checkedDate } : {}),
      ...(typeof detail === "string" ? { detail } : {}),
      ...(typeof urlOrIdentifier === "string" ? { urlOrIdentifier } : {}),
      ...(typeof claimsPublicData === "boolean" ? { claimsPublicData } : {}),
      ...(typeof claimsPublicCode === "boolean" ? { claimsPublicCode } : {}),
    };

    if (placeValid) {
      placesChecked++;
    }
  }

  const manuscript = normalized.manuscriptStatement;
  const supplement = normalized.publisherSupplement;
  const dataRepo = normalized.dataRepository;
  const codeHost = normalized.codeHost;
  const archival = normalized.archivalRecord;

  if (
    manuscript?.claimsPublicData === true &&
    dataRepo?.status === "absent" &&
    supplement?.status === "absent"
  ) {
    contradictions.push(
      "Manuscript claims public data availability, but both dataRepository and publisherSupplement are absent.",
    );
  }

  if (
    manuscript?.claimsPublicCode === true &&
    codeHost?.status === "absent" &&
    archival?.status === "absent"
  ) {
    contradictions.push(
      "Manuscript claims public code availability, but both codeHost and archivalRecord are absent.",
    );
  }

  const requireArchivalSnapshot =
    options?.requireArchivalSnapshot === true ||
    ledger.requireArchivalSnapshot === true ||
    ledger.require_archival_snapshot === true;

  if (codeHost?.status === "present" && archival?.status === "absent") {
    const msg =
      "codeHost is present without an immutable archivalRecord snapshot (e.g., Zenodo, OSF, or Software Heritage).";
    warnings.push(msg);
    if (requireArchivalSnapshot) {
      errors.push(`availability.archivalRecord: ${msg}`);
    }
  }

  return {
    valid: errors.length === 0 && contradictions.length === 0,
    placesChecked,
    contradictions,
    warnings,
    errors,
  };
}
