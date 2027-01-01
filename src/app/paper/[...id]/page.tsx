import { CheckedObservation } from "@/components/CheckedObservation";
import { ExternalReports } from "@/components/ExternalReports";
import { externalReports } from "@/lib/external-reports";
import { priorities } from "@/lib/domain/review-priority";
import { notePriority } from "@/lib/flag-impact";
import {
  observationCatalog,
  observationsFor,
  type ObservedPaper,
} from "@/lib/paper-observations";
import { lookup, manyCopiesSearchUrl } from "@/lib/mirror";
import { Correspondence } from "@/components/Correspondence";
import { journalLabel, revisionLabel } from "@/lib/domain/finding-context";
import { reviewSummary, reviewStanding } from "@/lib/domain/result-check";
import { hasAuthorReply } from "@/lib/domain/accountability";
import { savedChecks, original, type CheckedPaper } from "@/lib/paper-checks";
import { SavedPaperChecks } from "@/components/SavedPaperChecks";
import { PaperScanMatrix } from "@/components/PaperScanMatrix";
import { PaperStandingCard } from "@/components/PaperStandingCard";
import { InlinePaperCheck } from "@/components/InlinePaperCheck";
import { buildPaperStanding } from "@/lib/domain/paper-standing";
import { SCAN_SUITE_ORDER } from "@/lib/domain/scan-registry";
import { lookupPaperScans } from "@/lib/scan-index";
import { PaperView } from "@/components/Findings";
import { CitationTrail } from "@/components/CitationTrail";
import { caseReading } from "@/lib/domain/case-reading";
import { scopeOfFinding } from "@/lib/domain/scope";
import styles from "@/components/PaperRecord.module.css";
import { paperIdentifier } from "@/lib/domain/paper-directory";
import { matchPaperCases } from "@/lib/domain/paper-id";
import { ReaderVote } from "@/components/ReaderVote";
import { cache } from "react";
import { notFound, permanentRedirect } from "next/navigation";
import {
  buildPaperRecord,
  buildSharedSourceIndex,
  classifyFailureModes,
  failureModeMeta,
  matchesPaperSlugId,
  paperAgentBriefPath,
  paperIdsForWork,
  paperRecordJsonPath,
  parsePaperSlugId,
  workContextForDoi,
} from "@/lib/domain";
import {
  STATIC_CASES,
  STATUS_LABELS,
  unifiedCases,
  type CaseStatus,
  type UnifiedCase,
} from "@/lib/ledger";
import {
  caseCitations,
  classifyCorrectionScope,
  compareCasesByImpact,
  type CorrectionScope,
} from "@/lib/domain/finding-brief";
import { community } from "@/lib/store";
import { calculate, normalizeIdentifier } from "@/lib/proof";
import {
  fetchPaperDossier,
  pubpeerSearchUrl,
  type PaperDossierMeta,
} from "@/lib/forensics/paper-fetch";
import { byline, source as doiSource, paperLink } from "@/lib/community-meta";
import { Copy } from "@/components/CopyButton";
import { WatchButton } from "@/components/WatchButton";
import { replays as blacklight } from "@/lib/domain/blacklight";
import { PaperThread } from "@/components/PaperThread";
import { JsonLd } from "@/components/JsonLd";
import {
  breadcrumbJsonLd,
  buildMetadata,
  paperSeoDescription,
  paperSeoTitle,
  scholarlyPaperJsonLd,
  truncateText,
} from "@/lib/seo";
import { AlertTriangle, ExternalLink, Rss, ShieldAlert } from "lucide-react";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string[] }>; searchParams: Promise<{ ask?: string; via?: string }> };

const dossier = cache((id: string) =>
  fetchPaperDossier(id, { includePubPeer: false }).catch(() => null),
);
const loadCommunity = cache(() => community().catch(() => null));
const loadPreserved = cache((doi: string) => lookup(doi).catch(() => null));

function decodePaperIdentifier(segments: string[]) {
  const joined = segments.join("/");
  const id = paperIdentifier(joined);
  if (id) {
    const linked = STATIC_CASES.flatMap((c) => c.works).find(
      (w) =>
        (w.pmid && id === "PMID:" + w.pmid) ||
        (w.pmcid && id === w.pmcid.toUpperCase()),
    );
    return observationsFor(id)?.doi || linked?.doi || id;
  }
  if (joined.includes("%")) notFound();
  const parsedSlug = parsePaperSlugId(joined);
  if (parsedSlug) {
    if (parsedSlug.normalizedQuery) {
      const obs = observationsFor(parsedSlug.normalizedQuery);
      if (obs?.doi) return obs.doi;
      const linked = STATIC_CASES.flatMap((c) => c.works).find(
        (w) =>
          (w.pmid && parsedSlug.normalizedQuery === "PMID:" + w.pmid) ||
          (w.pmcid && parsedSlug.normalizedQuery === w.pmcid.toUpperCase()),
      );
      return linked?.doi || parsedSlug.normalizedQuery;
    }
    const matchedObs = observationCatalog().papers.find((p) =>
      matchesPaperSlugId(parsedSlug.slug, {
        doi: p.doi,
        pmid: p.pmid,
        pmcid: p.pmcid,
      }),
    );
    if (matchedObs?.doi) return matchedObs.doi;
    const matched = STATIC_CASES.find(
      (c) =>
        matchesPaperSlugId(parsedSlug.slug, {
          doi: c.doi,
          pmid: c.pmid,
          pmcid: c.pmcid,
        }) ||
        c.works.some((w) =>
          matchesPaperSlugId(parsedSlug.slug, {
            doi: w.doi,
            pmid: w.pmid,
            pmcid: w.pmcid,
          }),
        ),
    );
    if (matched) {
      const matchedWork = matched.works.find((w) =>
        matchesPaperSlugId(parsedSlug.slug, {
          doi: w.doi,
          pmid: w.pmid,
          pmcid: w.pmcid,
        }),
      );
      return matchedWork?.doi || matched.doi;
    }
  }
  return externalReports(joined)?.doi || normalizeIdentifier(joined);
}

function isPlausibleIdentifier(id: string) {
  return /^(?:10\.\d{4,9}\/\S+|PMID:\d{4,10}|PMC\d{4,10}|\d{4}\.\d{4,5}(?:v\d+)?)$/i.test(
    id.trim(),
  );
}

function resolveCanonicalDoi(
  identifier: string,
  observed: ObservedPaper | undefined,
  casesForPaper: UnifiedCase[],
  saved: CheckedPaper | undefined,
  meta: PaperDossierMeta | null,
): string {
  if (observed?.doi) return observed.doi;
  const inputNorm = normalizeIdentifier(identifier).toLowerCase();
  const metaNorm = meta?.doi ? normalizeIdentifier(meta.doi).toLowerCase() : "";
  for (const c of casesForPaper) {
    const matchedWork = c.works.find((w) => {
      if (!w.doi) return false;
      const wNorm = normalizeIdentifier(w.doi).toLowerCase();
      return (
        wNorm === inputNorm ||
        (metaNorm !== "" && wNorm === metaNorm) ||
        (w.pmid && inputNorm === "pmid:" + w.pmid.toLowerCase()) ||
        (w.pmcid && inputNorm === w.pmcid.toLowerCase())
      );
    });
    if (matchedWork?.doi) return matchedWork.doi;
  }
  if (casesForPaper[0]?.doi) return casesForPaper[0].doi;
  if (saved?.doi) return saved.doi;
  if (meta?.doi) return meta.doi;
  const externalDoi = externalReports(identifier)?.doi;
  return externalDoi && !externalDoi.includes("<") && !inputNorm.startsWith("10.") ? externalDoi : identifier;
}

function safeProofCallout(c: UnifiedCase): string | null {
  if (!c.proof) return null;
  try {
    const calc = calculate(c.proof);
    return `Reported ${c.proof.operator} ${c.proof.reported} · Calculated ${calc.result}`;
  } catch {
    return null;
  }
}

function buildPaperSeoContext(input: {
  canonicalDoi: string;
  paperTitle: string;
  journal?: string | undefined;
  year?: number | undefined;
  shortCitation?: string | null | undefined;
  observed?: ObservedPaper | undefined;
  saved?: CheckedPaper | undefined;
  casesForPaper: UnifiedCase[];
  meta: PaperDossierMeta | null;
}) {
  const firstCase = input.casesForPaper[0];
  const firstReading = firstCase ? caseReading(firstCase) : undefined;
  const firstScope = firstCase ? scopeOfFinding(firstCase) : undefined;
  const superseded = Boolean(
    firstScope?.inactive || firstScope?.impactWithdrawn,
  );
  const findingHeadline = firstCase
    ? superseded
      ? firstScope?.caution
      : firstReading?.title
    : undefined;
  const proofSummary = firstCase ? safeProofCallout(firstCase) : null;
  const findingSummary = firstCase
    ? superseded
      ? firstScope?.caution
      : firstReading?.lead ||
        (proofSummary
          ? `${firstCase.location ? firstCase.location + ": " : ""}${proofSummary}`
          : undefined) ||
        firstCase.summary ||
        firstCase.question
    : undefined;
  const retracted = Boolean(
    input.meta?.isRetracted ||
    input.casesForPaper.some(
      (c) => c.status === "retracted" || c.sourceStatus === "retracted",
    ),
  );
  const corrected = Boolean(
    input.casesForPaper.some((c) => c.corrected || c.status === "corrected"),
  );
  const recheck = !firstCase && !input.observed
    ? externalReports(input.canonicalDoi)?.recheck
    : null;
  const seoTitle = paperSeoTitle({
    rechecked: Boolean(recheck),
    paperTitle: input.paperTitle,
    shortCitation: input.shortCitation,
    journal: input.journal,
    year: input.year,
    caseCount: input.casesForPaper.length,
    observationCount: input.observed?.notes.length,
    imageAudit: input.observed?.notes.some(note => "audit" in note && note.audit.image),
    passedCount: input.saved?.matches.length,
    retracted,
    corrected,
    findingHeadline,
  });
  const seoDescription = paperSeoDescription({
    paperTitle: input.paperTitle,
    doi: input.canonicalDoi,
    journal: input.journal,
    year: input.year,
    shortCitation: input.shortCitation,
    retracted,
    corrected,
    caseCount: input.casesForPaper.length,
    findingSummary: findingSummary || recheck?.title,
    observationLocation: input.observed?.notes[0]?.location,
    observationText: input.observed?.notes[0]?.text,
    observationCount: input.observed?.notes.length,
    passedCount: input.saved?.matches.length,
  });
  const statusLabel = retracted ? "Retracted: " : corrected ? "Corrected: " : "";
  const fullDescription = input.observed?.notes[0]?.text
    ? `${input.observed.notes.length > 1 ? `${input.observed.notes.length} statistical observations. ` : ""}${input.observed.notes[0].location ? `${input.observed.notes[0].location}: ` : ""}${input.observed.notes[0].text}`
    : findingSummary
      ? `${statusLabel}${input.casesForPaper.length > 1 ? `${input.casesForPaper.length} findings: ` : ""}${findingSummary}`
      : recheck ? seoDescription
      : input.saved && input.saved.matches.length > 0
        ? `${input.saved.matches.length} compatibility ${input.saved.matches.length === 1 ? "check" : "checks"} passed in ${input.paperTitle} with no discrepancies flagged.`
        : `${statusLabel}Post-publication check and evidence record for ${input.paperTitle}${input.journal ? ` (${input.journal}${input.year ? `, ${input.year}` : ""})` : ""}.`;
  return { seoTitle, seoDescription, fullDescription };
}

function rawSingleSegment(segments: string[]): string | null {
  if (segments.length !== 1) return null;
  try {
    return decodeURIComponent(segments[0] ?? "");
  } catch {
    return segments[0] ?? "";
  }
}

function resolveLocalPaperData(identifier: string) {
  const observed = observationsFor(identifier);
  const cases = matchPaperCases(STATIC_CASES, identifier, null).toSorted(
    compareCasesByImpact,
  );
  const saved = savedChecks(identifier);
  const resolved = resolveCanonicalDoi(
    identifier,
    observed,
    cases,
    saved,
    null,
  );
  const firstCase = cases[0];
  const resolvedNorm = normalizeIdentifier(resolved).toLowerCase();
  const work = firstCase?.works.find(
    (w) => normalizeIdentifier(w.doi).toLowerCase() === resolvedNorm,
  );
  const shortCitation =
    work?.shortCitation || firstCase?.works[0]?.shortCitation;
  const pmid = observed?.pmid || work?.pmid || firstCase?.pmid || saved?.pmid;
  const pmcid =
    observed?.pmcid || work?.pmcid || firstCase?.pmcid || saved?.pmcid;
  const scanRecord = lookupPaperScans(resolved, {
    doi: resolved,
    pmid: pmid ?? null,
    pmcid: pmcid ?? null,
  });
  const canonicalDoi = /^10\.\d{4,9}\/\S+$/i.test(resolved)
    ? resolved
    : scanRecord?.doi && /^10\.\d{4,9}\/\S+$/i.test(scanRecord.doi)
      ? scanRecord.doi
      : resolved;
  const reports = externalReports(canonicalDoi);
  const title =
    observed?.title ||
    work?.title ||
    firstCase?.paperTitle ||
    scanRecord?.title ||
    saved?.title ||
    reports?.title;
  const journal =
    observed?.journal ||
    work?.journal ||
    firstCase?.journal ||
    scanRecord?.journal ||
    saved?.journal ||
    "";
  const year =
    observed?.year ||
    work?.year ||
    (firstCase && firstCase.year > 0 ? firstCase.year : undefined) ||
    (scanRecord?.year || undefined) ||
    (saved?.year ? Number(saved.year) || undefined : undefined);
  const hasContent =
    cases.length > 0 ||
    Boolean(observed) ||
    Boolean(reports?.recheck) ||
    Boolean(scanRecord) ||
    Boolean(saved && saved.matches.length > 0);
  return {
    observed,
    cases,
    saved,
    shortCitation,
    scanRecord,
    canonicalDoi,
    reports,
    title,
    journal,
    year,
    hasContent,
  };
}

function findEarlyCanonicalDoi(
  segments: string[],
  local: ReturnType<typeof resolveLocalPaperData>,
): string | null {
  const candidate = local.canonicalDoi;
  if (!candidate || !isPlausibleIdentifier(candidate)) return null;
  const rawDecoded = rawSingleSegment(segments);
  const canonicalPath = paperLink(candidate);
  if (
    rawDecoded !== candidate &&
    canonicalPath !== "/paper/" + encodeURIComponent(rawDecoded ?? "")
  ) {
    return candidate;
  }
  return null;
}

async function resolveWithTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  fallback: T,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

const resolvePaperContext = cache(async (identifier: string) => {
  const [data, meta] = await Promise.all([
    loadCommunity(),
    dossier(identifier),
  ]);
  const observed =
    observationsFor(identifier) ?? observationsFor(meta?.doi ?? "");
  const allCases = unifiedCases(data);
  const casesForPaper = matchPaperCases(allCases, identifier, meta).toSorted(
    compareCasesByImpact,
  );
  const initialSaved =
    savedChecks(identifier) || (meta?.doi ? savedChecks(meta.doi) : undefined);
  const canonicalDoi = resolveCanonicalDoi(
    identifier,
    observed,
    casesForPaper,
    initialSaved,
    meta,
  );
  const saved = initialSaved || savedChecks(canonicalDoi);
  const norm = normalizeIdentifier(canonicalDoi).toLowerCase();
  const inputNorm = normalizeIdentifier(identifier).toLowerCase();
  const paperComments = (data?.comments || []).filter((e) => {
    const d = normalizeIdentifier(e.comment.doi).toLowerCase();
    if (d === norm || d === inputNorm) return true;
    if (meta?.pmid && e.comment.meta?.pmid === meta.pmid) return true;
    if (
      meta?.pmcid &&
      e.comment.meta?.pmcid?.toLowerCase() === meta.pmcid.toLowerCase()
    ) {
      return true;
    }
    return false;
  });
  const firstCase = casesForPaper[0];
  const work = firstCase?.works.find(
    (w) => normalizeIdentifier(w.doi).toLowerCase() === norm,
  );
  const shortCitation =
    work?.shortCitation || firstCase?.works[0]?.shortCitation;
  const pmid =
    observed?.pmid ||
    meta?.pmid ||
    work?.pmid ||
    firstCase?.pmid ||
    saved?.pmid;
  const pmcid =
    observed?.pmcid ||
    meta?.pmcid ||
    work?.pmcid ||
    firstCase?.pmcid ||
    saved?.pmcid;
  const scanRecord = lookupPaperScans(canonicalDoi, {
    doi: canonicalDoi,
    pmid: pmid ?? null,
    pmcid: pmcid ?? null,
  });
  const reports = externalReports(canonicalDoi);
  const title =
    observed?.title ||
    meta?.title ||
    work?.title ||
    firstCase?.paperTitle ||
    paperComments[0]?.comment.meta?.paperTitle ||
    scanRecord?.title ||
    saved?.title ||
    reports?.title ||
    canonicalDoi;
  const journal =
    observed?.journal ||
    meta?.journal ||
    work?.journal ||
    firstCase?.journal ||
    paperComments[0]?.comment.meta?.journal ||
    scanRecord?.journal ||
    saved?.journal ||
    "";
  const year =
    observed?.year ||
    meta?.year ||
    work?.year ||
    (firstCase && firstCase.year > 0 ? firstCase.year : undefined) ||
    paperComments[0]?.comment.meta?.year ||
    (scanRecord?.year || undefined) ||
    (saved?.year ? Number(saved.year) || undefined : undefined);
  const resolvedPmid = pmid || scanRecord?.pmid || undefined;
  const resolvedPmcid = pmcid || scanRecord?.pmcid || undefined;
  const hasContent =
    casesForPaper.length > 0 ||
    Boolean(observed) ||
    Boolean(reports?.recheck) ||
    Boolean(scanRecord) ||
    Boolean(saved && saved.matches.length > 0) ||
    paperComments.length > 0;
  const { seoTitle, seoDescription, fullDescription } = buildPaperSeoContext({
    canonicalDoi,
    paperTitle: title,
    journal: journal || undefined,
    year,
    shortCitation,
    observed,
    saved,
    casesForPaper,
    meta,
  });
  const canonicalPath = paperLink(canonicalDoi);
  const ogUrl = "/api/og/paper?doi=" + encodeURIComponent(canonicalDoi);
  return {
    data,
    meta,
    observed,
    allCases,
    casesForPaper,
    saved,
    canonicalDoi,
    norm,
    inputNorm,
    paperComments,
    firstCase,
    work,
    shortCitation,
    scanRecord,
    reports,
    title,
    journal,
    year,
    pmid: resolvedPmid,
    pmcid: resolvedPmcid,
    hasContent,
    seoTitle,
    seoDescription,
    fullDescription,
    canonicalPath,
    ogUrl,
  };
});

function latestIsoDate(
  dates: readonly (string | null | undefined)[],
): string | undefined {
  let latest = "";
  for (const raw of dates) {
    if (!raw) continue;
    const trimmed = raw.trim();
    if (!/^\d{4}-\d{2}-\d{2}/.test(trimmed)) continue;
    const day = trimmed.slice(0, 10);
    if (day > latest) latest = day;
  }
  return latest || undefined;
}

function paperTitleForDoi(doi: string, fallback?: string): string {
  const key = normalizeIdentifier(doi).toLowerCase();
  const obs = observationsFor(key);
  if (obs?.title) return obs.title;
  for (const c of STATIC_CASES) {
    const work = c.works.find(
      (w) => w.doi && normalizeIdentifier(w.doi).toLowerCase() === key,
    );
    if (work?.title) return work.title;
    if (
      c.doi &&
      normalizeIdentifier(c.doi).toLowerCase() === key &&
      c.paperTitle
    ) {
      return c.paperTitle;
    }
  }
  return fallback && fallback !== doi ? fallback : doi;
}

type RelatedPaperItem = {
  doi: string;
  title: string;
  journal: string;
  year: number;
  hint: string;
  score: number;
  citations: number;
};

type BaseRelatedCase = {
  key: string;
  doi: string;
  title: string;
  journal: string;
  journalLower: string;
  year: number;
  hint: string;
  citations: number;
  groups: Set<UnifiedCase["group"]>;
};

type BaseRelatedObservation = {
  key: string;
  doi: string;
  title: string;
  journal: string;
  journalLower: string;
  year: number;
  hint: string;
  obsType: "workbook" | "table" | "image";
};

const baseRelatedCasesCache = new WeakMap<readonly UnifiedCase[], BaseRelatedCase[]>();
const baseRelatedObsCache = new WeakMap<readonly ObservedPaper[], BaseRelatedObservation[]>();

function getBaseRelatedCases(): BaseRelatedCase[] {
  const cached = baseRelatedCasesCache.get(STATIC_CASES);
  if (cached) return cached;
  const casesByKey = new Map<string, UnifiedCase[]>();
  for (const c of STATIC_CASES) {
    if (!c.doi) continue;
    const key = normalizeIdentifier(c.doi).toLowerCase();
    const list = casesByKey.get(key);
    if (list) list.push(c);
    else casesByKey.set(key, [c]);
  }
  const out: BaseRelatedCase[] = [];
  for (const [key, list] of casesByKey.entries()) {
    const sorted = list.toSorted(compareCasesByImpact);
    const top = sorted[0];
    if (!top) continue;
    const reading = caseReading(top);
    const scope = scopeOfFinding(top);
    const hint =
      scope.inactive || scope.impactWithdrawn
        ? scope.caution
        : sorted.length > 1
          ? `${sorted.length} findings · ${reading.title}`
          : reading.title;
    const groups = new Set<UnifiedCase["group"]>();
    let citations = 0;
    for (const c of sorted) {
      groups.add(c.group);
      citations = Math.max(citations, caseCitations(c) ?? 0);
    }
    out.push({
      key,
      doi: top.doi,
      title: top.paperTitle || top.doi,
      journal: top.journal,
      journalLower: top.journal.trim().toLowerCase(),
      year: top.year,
      hint,
      citations,
      groups,
    });
  }
  baseRelatedCasesCache.set(STATIC_CASES, out);
  return out;
}

function getBaseRelatedObservations(): BaseRelatedObservation[] {
  const papers = observationCatalog().papers;
  const cached = baseRelatedObsCache.get(papers);
  if (cached) return cached;
  const out: BaseRelatedObservation[] = [];
  for (const p of papers) {
    const key = normalizeIdentifier(p.doi).toLowerCase();
    const obsType = p.notes.some(n => "audit" in n && n.audit.image) ? "image" : p.notes.some((n) => "workbook" in n) ? "workbook" : "table";
    const count = p.notes.length;
    const firstLoc = p.notes[0]?.location.split(" · ")[0] ?? "";
    const hint = obsType === "image" ? "Image audit · " + firstLoc : `${count} statistical ${count === 1 ? "observation" : "observations"}${firstLoc ? ` · ${firstLoc}` : ""}`;
    out.push({
      key,
      doi: p.doi,
      title: p.title,
      journal: p.journal,
      journalLower: p.journal.trim().toLowerCase(),
      year: p.year,
      hint,
      obsType,
    });
  }
  baseRelatedObsCache.set(papers, out);
  return out;
}

function selectRelatedPapers(input: {
  canonicalDoi: string;
  journal: string;
  casesForPaper: UnifiedCase[];
  observed: ObservedPaper | undefined;
}): RelatedPaperItem[] {
  if (input.casesForPaper.length === 0 && !input.observed) return [];
  const selfDois = new Set<string>([
    normalizeIdentifier(input.canonicalDoi).toLowerCase(),
  ]);
  for (const c of input.casesForPaper) {
    if (c.doi) selfDois.add(normalizeIdentifier(c.doi).toLowerCase());
    for (const w of c.works) {
      if (w.doi) selfDois.add(normalizeIdentifier(w.doi).toLowerCase());
    }
  }

  const targetJournal = input.journal.trim().toLowerCase();
  const isGenericJournal =
    !targetJournal ||
    targetJournal === "published article" ||
    targetJournal === "community report" ||
    targetJournal === "published literature";
  const targetGroups = new Set(input.casesForPaper.map((c) => c.group));
  const targetObsType = input.observed
    ? input.observed.notes.some(n => "audit" in n && n.audit.image) ? "image" : input.observed.notes.some((n) => "workbook" in n)
      ? "workbook"
      : "table"
    : null;

  const candidates = new Map<string, RelatedPaperItem>();

  for (const base of getBaseRelatedCases()) {
    if (selfDois.has(base.key)) continue;
    let score = 0;
    if (!isGenericJournal && base.journalLower === targetJournal) score += 100;
    for (const g of base.groups) {
      if (targetGroups.has(g)) {
        score += 40;
        break;
      }
    }
    if (input.casesForPaper.length > 0) score += 15;
    candidates.set(base.key, {
      doi: base.doi,
      title: base.title,
      journal: base.journal,
      year: base.year,
      hint: base.hint,
      score,
      citations: base.citations,
    });
  }

  for (const base of getBaseRelatedObservations()) {
    if (selfDois.has(base.key) || candidates.has(base.key)) continue;
    let score = 0;
    if (!isGenericJournal && base.journalLower === targetJournal) score += 100;
    if (targetObsType && base.obsType === targetObsType) score += 40;
    if (input.observed) score += 15;
    candidates.set(base.key, {
      doi: base.doi,
      title: base.title,
      journal: base.journal,
      year: base.year,
      hint: base.hint,
      score,
      citations: 0,
    });
  }

  return [...candidates.values()]
    .toSorted(
      (a, b) =>
        b.score - a.score ||
        b.citations - a.citations ||
        b.year - a.year ||
        a.doi.localeCompare(b.doi),
    )
    .slice(0, 5);
}

function statusPillClass(status: CaseStatus): string {
  if (
    status === "disputed" ||
    status === "overturned" ||
    status === "withdrawn"
  ) {
    return "pill pill-challenge";
  }
  if (status === "corrected") return "pill pill-corrected";
  if (status === "retracted") return "pill pill-retracted";
  return "pill";
}

function scopeBadge(scope: CorrectionScope): {
  label: string;
  className: string;
} {
  if (scope === "addresses-finding") {
    return { label: "Addresses finding", className: "pill pill-corrected" };
  }
  if (scope === "separate-issue") {
    return { label: "Separate issue", className: "pill pill-muted" };
  }
  return { label: "Publisher update", className: "pill pill-challenge" };
}

export async function generateMetadata({ params }: Props) {
  const segments = (await params).id;
  const identifier = decodePaperIdentifier(segments);
  const local = resolveLocalPaperData(identifier);
  if (findEarlyCanonicalDoi(segments, local)) return {};

  let seoTitle: string;
  let seoDescription: string;
  let canonicalPath: string;
  let ogUrl: string;
  let hasContent: boolean;

  if (local.title && local.hasContent) {
    const seo = buildPaperSeoContext({
      canonicalDoi: local.canonicalDoi,
      paperTitle: local.title,
      journal: local.journal || undefined,
      year: local.year,
      shortCitation: local.shortCitation,
      observed: local.observed,
      saved: local.saved,
      casesForPaper: local.cases,
      meta: null,
    });
    seoTitle = seo.seoTitle;
    seoDescription = seo.seoDescription;
    canonicalPath = paperLink(local.canonicalDoi);
    ogUrl = "/api/og/paper?doi=" + encodeURIComponent(local.canonicalDoi);
    hasContent = true;
  } else {
    const resolved = await resolveWithTimeout(
      resolvePaperContext(identifier),
      500,
      null,
    );
    if (resolved) {
      seoTitle = resolved.seoTitle;
      seoDescription = resolved.seoDescription;
      canonicalPath = resolved.canonicalPath;
      ogUrl = resolved.ogUrl;
      hasContent = resolved.hasContent;
    } else {
      const seo = buildPaperSeoContext({
        canonicalDoi: local.canonicalDoi,
        paperTitle: local.title || local.canonicalDoi,
        journal: local.journal || undefined,
        year: local.year,
        shortCitation: local.shortCitation,
        observed: local.observed,
        saved: local.saved,
        casesForPaper: local.cases,
        meta: null,
      });
      seoTitle = seo.seoTitle;
      seoDescription = seo.seoDescription;
      canonicalPath = paperLink(local.canonicalDoi);
      ogUrl = "/api/og/paper?doi=" + encodeURIComponent(local.canonicalDoi);
      hasContent = local.hasContent;
    }
  }

  return buildMetadata({
    title: seoTitle,
    description: seoDescription,
    path: canonicalPath,
    canonical: canonicalPath,
    ogType: "article",
    ogTitle: seoTitle,
    ogDescription: seoDescription,
    ogImage: {
      url: ogUrl,
      width: 1200,
      height: 630,
      type: "image/png",
      alt: seoTitle,
    },
    ...(!hasContent ? { robots: { index: false, follow: true } } : {}),
  });
}

function PaperCase({
  c,
  live,
  reply,
  review,
}: {
  review: ReturnType<typeof reviewStanding>;
  c: UnifiedCase;
  live: boolean;
  reply: boolean;
}) {
  const { title: subject, lead: detail } = caseReading(c);
  const proofLine = safeProofCallout(c);
  return (
    <article id={c.caseId} className={styles.case}>
      <div className={styles.byline}>
        {((c.status !== "open" && c.status !== "reproduced") || journalLabel(c)) && (
          <b className={statusPillClass(c.sourceStatus || c.status)}>{journalLabel(c) || STATUS_LABELS[c.status]}</b>
        )}
        <span>{c.location}</span>
        <span>{!live ? "Review unavailable" : c.status === "open" && !review?.human && !review?.agentReports ? "Awaiting human review" : reviewSummary(review, c.status === "reproduced")}</span>
      </div>
      {revisionLabel(c) && (
        <a href={c.canonicalPath + "#revision"}>
          <strong>{revisionLabel(c)}</strong>
        </a>
      )}
      <h3>
        <a href={c.canonicalPath}>{subject}</a>
      </h3>
      {detail && detail !== subject && <p>{detail}</p>}
      {proofLine && <p className={styles.math}>{proofLine}</p>}
      {reply && (
        <a href={c.canonicalPath + "#author-replies"}>
          Author response (identity unverified)
        </a>
      )}
      {c.response && (
        <p>
          <b>Author response</b> {c.response}
        </p>
      )}
      <div className={styles.caseFoot}>
        <a href={c.canonicalPath}>Read the finding</a>
        <a href={c.canonicalPath+"#case-evidence"}>Sources</a>
        <a href={c.canonicalPath+"#investigation"}>Review history</a>
        {c.origin === "community" && (
          <ReaderVote number={Number(c.slug.slice(2))} score={c.score} />
        )}
      </div>
    </article>
  );
}

function sourceFileKind(name: string): string {
  if (name.endsWith(".docx")) return "Word";
  if (name.endsWith(".zip")) return "ZIP";
  return "Excel";
}

function ObservationList({ paper }: { paper: ObservedPaper }) {
  const entries = paper.notes.map((note, index) => ({ note, index, review: notePriority(note) }))
    .toSorted((a, b) => b.review.rank - a.review.rank)
    .map(({ note, index, review }) => "audit" in note ?
      <CheckedObservation key={note.location} paper={paper} note={note} number={index+1}/> : (
    <article id={`observation-${index + 1}`} className={styles.case} key={note.location}>
      <h2 className={styles.sectionTitle}>{note.location}</h2>
      <p>{note.text}</p>
      {"workbook" in note && note.reports && (
        <p>
          {note.reports.length === 1 ? "Earlier report" : "Earlier reports"}
          {note.reports.map((report) => (
            <span key={report.url}>
              {" "}
              · <a href={report.url}>{report.label} ↗</a>
            </span>
          ))}
        </p>
      )}
      {"workbook" in note && <p>{note.detail}</p>}
      <div className={styles.math}>{note.calculation}</div>
      <p><strong>{priorities[review.level]}</strong> · {review.reason}{" "}
        <a href="/scans?result=flagged#priority-guide">How we set priorities</a>
      </p>
      {"workbook" in note && (
        <>
          <p>{note.context}</p>
          <details className={styles.replay}>
            <summary>Repeat the calculation in Python</summary>
            <p>
              Save <a href={note.workbook.url}>{note.workbook.label}</a> as{" "}
              <code>{note.workbook.filename ?? "source.xlsx"}</code>
              {note.workbook.comparison && (
                <>
                  {" "}
                  and{" "}
                  <a href={note.workbook.comparison.url}>
                    {note.workbook.comparison.label}
                  </a>{" "}
                  as{" "}
                  <code>
                    {note.workbook.comparison.filename ?? "table2.xlsx"}
                  </code>
                </>
              )}
              . Run this code in the same folder with {note.workbook.packages}{" "}
              installed.
            </p>
            <pre>
              <code>{note.workbook.code.join("\n")}</code>
            </pre>
            <div className={styles.sourceHashes}>
              <div>
                {note.workbook.label} SHA-256 <code>{note.workbook.hash}</code>
              </div>
              {note.workbook.comparison && (
                <div>
                  {note.workbook.comparison.label} SHA-256{" "}
                  <code>{note.workbook.comparison.hash}</code>
                </div>
              )}
            </div>
          </details>
        </>
      )}
      <div className={styles.caseFoot}>
        {"workbook" in note && (
          <a href={note.workbook.url}>
            {note.workbook.label} (
            {sourceFileKind(note.workbook.filename ?? "source.xlsx")}) ↗
          </a>
        )}
        {"workbook" in note && note.workbook.comparison && (
          <a href={note.workbook.comparison.url}>
            {note.workbook.comparison.label} (
            {sourceFileKind(note.workbook.comparison.filename ?? "table2.xlsx")}
            ) ↗
          </a>
        )}
        <a
          href={
            "https://pmc.ncbi.nlm.nih.gov/articles/" +
            paper.pmcid +
            "/#" +
            note.anchor
          }
        >
          {"workbook" in note ? "View in paper" : "View table"} ↗
        </a>
        <a
          href={
            "https://pmc-oa-opendata.s3.amazonaws.com/" +
            paper.pmcid +
            ".1/" +
            paper.pmcid +
            ".1.pdf#page=" +
            note.page
          }
        >
          PDF p. {note.page} ↗
        </a>
        <time dateTime={note.date}>{note.date}</time>
      </div>
    </article>
  ));
  return entries;
}

export default async function Page({ params, searchParams }: Props) {
  const segments = (await params).id;
  const identifier = decodePaperIdentifier(segments);
  const localData = resolveLocalPaperData(identifier);
  const earlyRedirectDoi = findEarlyCanonicalDoi(segments, localData);
  if (earlyRedirectDoi) {
    const requested = await searchParams;
    const retained = new URLSearchParams();
    if (requested.ask === "source" || requested.ask === "1") retained.set("ask", requested.ask);
    if (requested.via === "invite") retained.set("via", "invite");
    permanentRedirect(paperLink(earlyRedirectDoi) + (retained.size ? "?" + retained : ""));
  }

  const earlyPreservedPromise = localData.canonicalDoi
    ? loadPreserved(localData.canonicalDoi)
    : null;

  const {
    data,
    meta,
    observed,
    allCases,
    casesForPaper,
    saved,
    canonicalDoi,
    norm,
    inputNorm,
    paperComments,
    shortCitation,
    scanRecord,
    reports,
    title,
    journal,
    year,
    pmid,
    pmcid,
    fullDescription,
    canonicalPath,
    ogUrl,
  } = await resolvePaperContext(identifier);

  if (
    !meta &&
    !observed &&
    !saved &&
    casesForPaper.length === 0 &&
    paperComments.length === 0 &&
    !isPlausibleIdentifier(canonicalDoi)
  ) {
    notFound();
  }

  const rawDecoded = rawSingleSegment(segments);
  if (
    canonicalDoi &&
    isPlausibleIdentifier(canonicalDoi) &&
    rawDecoded !== canonicalDoi &&
    canonicalPath !== "/paper/" + encodeURIComponent(rawDecoded ?? "")
  ) {
    const requested = await searchParams;
    const retained = new URLSearchParams();
    if (requested.ask === "source" || requested.ask === "1") retained.set("ask", requested.ask);
    if (requested.via === "invite") retained.set("via", "invite");
    permanentRedirect(canonicalPath + (retained.size ? "?" + retained : ""));
  }

  const preserved =
    earlyPreservedPromise && canonicalDoi === localData.canonicalDoi
      ? await earlyPreservedPromise
      : await loadPreserved(canonicalDoi);
  const showSaved =
    !observed && saved && !casesForPaper.length && !meta?.isRetracted;
  const sourceUrl =
    meta?.sourceUrl ||
    (/^PMC/i.test(canonicalDoi)
      ? "https://pmc.ncbi.nlm.nih.gov/articles/" + canonicalDoi + "/"
      : doiSource(canonicalDoi));
  const authorResponses = paperComments.filter(
    (c) => c.comment.kind === "author-response" || c.comment.authorDeclared,
  ).length;
  const badgeUrl =
    "https://pubbug.org/api/badge?doi=" + encodeURIComponent(canonicalDoi);
  const canonicalUrl = "https://pubbug.org" + canonicalPath;
  const rssUrl = "/feed.xml?doi=" + encodeURIComponent(canonicalDoi);
  const badgeMarkdown = `[![PubBug](${badgeUrl})](${canonicalUrl})`;
  const sharedIndex = buildSharedSourceIndex(allCases);
  const paperRecord = buildPaperRecord({
    queryId: canonicalDoi,
    cases: allCases,
    comm: data,
    sharedIndex,
    liveDossier: meta,
  });
  const slugIds = paperIdsForWork({ doi: canonicalDoi, pmid, pmcid });
  const primarySlugId = paperRecord?.paper_ids[0] || slugIds[0];
  const recordJsonHref = primarySlugId
    ? paperRecordJsonPath(primarySlugId)
    : undefined;
  const agentBriefHref = primarySlugId
    ? paperAgentBriefPath(primarySlugId)
    : undefined;
  const pubpeerUrl = meta?.pubpeerUrl || pubpeerSearchUrl(canonicalDoi);
  const pubpeerLabel =
    meta?.pubpeer?.checked && typeof meta.pubpeer.totalComments === "number"
      ? `PubPeer (${meta.pubpeer.totalComments} ${meta.pubpeer.totalComments === 1 ? "comment" : "comments"}) ↗`
      : "PubPeer ↗";
  const citedCount =
    meta?.citedByCount ??
    (scanRecord && scanRecord.citations > 0 ? scanRecord.citations : undefined) ??
    casesForPaper.reduce((max, c) => Math.max(max, caseCitations(c) ?? 0), 0);
  const crossrefUpdates = (meta?.updates || []).map((u) => ({
    type: u.type,
    label: u.label,
    doi: u.doi,
    date: u.date,
    scope: classifyCorrectionScope(u, casesForPaper),
  }));

  const dateModified = latestIsoDate([
    ...casesForPaper.flatMap((c) => [
      c.publishedAt,
      c.editorialUpdate?.date,
      c.correspondence?.lastEventDate,
      ...(c.journalEvents?.map((ev) => ev.date) ?? []),
    ]),
    ...(observed?.notes.map((n) => n.date) ?? []),
    ...paperComments.map((cm) => new Date(cm.created).toISOString()),
  ]);
  const graphContext = workContextForDoi(canonicalDoi);
  const graphAuthors = graphContext?.authorships
    .map((a) => a.researcher.name.trim())
    .filter(Boolean);
  const jsonLdAuthors = meta?.authors.length
    ? meta.authors
    : graphAuthors && graphAuthors.length > 0
      ? graphAuthors
      : undefined;
  const jsonLdFindings = [
    ...casesForPaper.map((c) => {
      const reading = caseReading(c);
      const scope = scopeOfFinding(c);
      const superseded = Boolean(scope.inactive || scope.impactWithdrawn);
      return {
        name: superseded ? scope.caution : reading.title,
        description: superseded
          ? scope.caution
          : reading.lead || safeProofCallout(c) || c.summary || c.question,
        path: c.canonicalPath,
        ...(c.publishedAt ? { datePublished: c.publishedAt } : {}),
      };
    }),
    ...(observed?.notes ?? []).map((note) => ({
      name: note.location,
      description: note.text,
      path: canonicalPath + "#observations",
      datePublished: note.date || undefined,
    })),
  ];

  const authorSummary =
    shortCitation ||
    (meta && meta.authors.length > 0
      ? meta.authors.length > 3
        ? `${meta.authors.slice(0, 3).join(", ")} et al.`
        : meta.authors.join(", ")
      : "");

  const relatedPapers = selectRelatedPapers({
    canonicalDoi,
    journal,
    casesForPaper,
    observed,
  });

  const query = encodeURIComponent(canonicalDoi);
  const correspondence = casesForPaper.filter(
    (c) => c.correspondence?.eventCount || c.publicUpdates?.length,
  );
  const breadcrumbItems: Array<{ name: string; path: string }> = [
    { name: "PubBug", path: "/" },
    ...(casesForPaper.length > 0
      ? [{ name: "Findings", path: "/cases" }]
      : observed
        ? [{ name: "Observations", path: "/observations" }]
        : scanRecord
          ? [{ name: "Scanned papers", path: "/scans" }]
          : []),
    { name: truncateText(title, 60), path: canonicalPath },
  ];
  const paperFailureModes = [
    ...new Set(
      casesForPaper.flatMap((c) =>
        classifyFailureModes({
          slug: c.slug,
          title: caseReading(c).title,
          summary: c.summary,
          location: c.location,
          question: c.question,
          epistemicClass: c.epistemicClass,
          auditKind: c.auditKind,
          detectorId: c.proofStandard?.calibration?.detectorId,
          proofMethod: c.proof?.method,
          findingTypes: c.findingTypes,
          evidenceBlockKinds: c.evidenceBlocks.map((b) => b.kind),
        }),
      ),
    ),
  ];
  const standingSummary = buildPaperStanding({
    doi: canonicalDoi,
    title,
    journal: journal || undefined,
    year,
    canonicalUrl,
    asOfDate: (paperRecord?.as_of || new Date().toISOString()).slice(0, 10),
    isRetracted: Boolean(
      meta?.isRetracted ||
        casesForPaper.some(
          (c) => c.status === "retracted" || c.sourceStatus === "retracted",
        ),
    ),
    noticesCount: crossrefUpdates.length + (saved?.notice ? 1 : 0) + (observed?.update ? 1 : 0),
    noticeLabels: [
      ...crossrefUpdates.map((u) => u.label),
      ...(saved?.notice ? ["PubMed correction"] : []),
      ...(observed?.update ? ["Publisher update"] : []),
    ],
    casesCount: casesForPaper.length,
    reproducedCount: casesForPaper.filter((c) => c.status === "reproduced").length,
    disputedCount: casesForPaper.filter((c) => c.status === "disputed").length,
    correctedCount: casesForPaper.filter((c) => c.corrected || c.status === "corrected").length,
    recomputedMismatchesCount:
      paperRecord?.recomputed.filter((r) => r.result === "does_not_follow").length ?? 0,
    observationsCount: observed?.notes.length ?? 0,
    passedScansCount: scanRecord && !meta?.isRetracted ? scanRecord.passedSuitesCount : 0,
    totalScanSuites: SCAN_SUITE_ORDER.length,
    commentsCount: paperComments.length,
    authorResponsesCount: authorResponses,
    hasExternalReports: Boolean(reports),
    liveMetaChecked: Boolean(meta),
    liveCommunityAvailable: Boolean(data),
    citationNote: paperRecord?.for_citation,
  });
  return (
    <div className={styles.record}>
      <JsonLd
        data={[
          scholarlyPaperJsonLd({
            title,
            path: canonicalPath,
            doi: canonicalDoi,
            description: fullDescription,
            imageUrl: ogUrl,
            ...(dateModified ? { dateModified } : {}),
            ...(journal ? { journal } : {}),
            ...(year ? { year } : {}),
            ...(jsonLdAuthors ? { authors: jsonLdAuthors } : {}),
            ...(meta?.abstract ? { abstract: meta.abstract } : {}),
            sourceUrl,
            ...(pmid ? { pmid } : {}),
            ...(pmcid ? { pmcid } : {}),
            ...(jsonLdFindings.length > 0 ? { findings: jsonLdFindings } : {}),
            comments: paperComments.map((entry) => ({
              id: entry.number,
              author: byline(entry.handle),
              body: entry.comment.body,
              created: entry.created,
            })),
          }),
          breadcrumbJsonLd(breadcrumbItems),
        ]}
      />
      <div className={styles.back}>
        <a href="/?papers=1"><span aria-hidden="true">← </span>All papers</a>
      </div>
      <div>
        <div className={styles.byline}>
          {journal && (
            <a
              href={
                "/cases?journal=" + encodeURIComponent(journal) + "#findings"
              }
            >
              {journal}
            </a>
          )}
          {year && <span>{year}</span>}
          {citedCount > 0 && (
            <span>
              {citedCount.toLocaleString()}{" "}
              {citedCount === 1 ? "citation" : "citations"}
            </span>
          )}

          {paperRecord?.epistemic_standing === "corrected" && (
            <b className="pill pill-corrected">Correction recorded</b>
          )}
          {!casesForPaper.length && !meta?.isRetracted && scanRecord && scanRecord.passedSuitesCount > 0 && (
            <b className="pill pill-verified">
              {scanRecord.passedSuitesCount} {scanRecord.passedSuitesCount === 1 ? "scan" : "scans"} passed
              {scanRecord.outdatedSuitesCount === 0 ? " · latest" : ""}
            </b>
          )}
          {meta?.isRetracted && (
            <b className="pill pill-retracted">Retracted</b>
          )}
        </div>

        <h1 data-quotable>{title}</h1>
        {["10.1186/1471-2407-13-464", "10.1186/1476-4598-13-68"].includes(canonicalDoi) && (
          <p><a href="/image-audits/lung-cancer">Bunsen image audit · Compare Figure 4 with the other lung cancer study →</a></p>
        )}

        <div className={styles.bibLine}>
          {authorSummary && <span>{authorSummary}</span>}
          <span>DOI {canonicalDoi}</span>
          <a href={"/citations?id="+encodeURIComponent(canonicalDoi)}>Explore citation map</a>
          <Copy label="Copy DOI" value={canonicalDoi} className="run compact-btn" />
        </div>

        <div className={styles.source}>
          {data && <a className="cta" href="#compose-comment">Ask about this paper</a>}
          <a href={sourceUrl} target="_blank" rel="noreferrer">
            Read original <ExternalLink size={13} aria-hidden="true" />
          </a>
          {preserved ? (
            <a href={preserved.url}>Read mirrored copy</a>
          ) : (
            <a
              href={manyCopiesSearchUrl(canonicalDoi)}
              target="_blank"
              rel="noreferrer"
              title="We don’t mirror this paper ourselves — you might find it on Many Copies"
            >
              Try Many Copies <ExternalLink size={13} aria-hidden="true" />
            </a>
          )}
          <a href="#instant-check">Run instant check</a>
          <a href="#authors">Authors and paper IDs</a>
        </div>
      </div>
      <PaperStandingCard standing={standingSummary} />
      <nav className={styles.tabs} aria-label="On this paper">
        {reports && <a href="#external-reports">External reports</a>}
        {scanRecord && !meta?.isRetracted && (
          <a href="#scans">Automated scans ({scanRecord.passedSuitesCount})</a>
        )}
        {observed && (
          <a href="#observations">Observations ({observed.notes.length})</a>
        )}
        {(!observed || casesForPaper.length > 0) && (
          <a href="#cases">Findings ({casesForPaper.length})</a>
        )}
        <a href="#updates">Updates</a>
        {data && (
          <a href="#discussion">
            Discussion
            {paperComments.length > 0 && " (" + paperComments.length + ")"}
          </a>
        )}
        <a href="#sources">Sources</a>
      </nav>
      {observed && (
        <section data-quotable id="observations" className={styles.observations}>
          <div className={styles.byline}>
            <a href="/observations">Paper observations</a> · Checked by
            Bunsen
          </div>
          <ObservationList paper={observed} />
        </section>
      )}
      {!meta && (
        <p role="status">
          Publisher metadata unavailable. Check the original source for updates.
        </p>
      )}
      {!data && (
        <p role="status">
          Live reviews and discussion are offline. Showing saved cases only.
        </p>
      )}
      <PaperView />
      {scanRecord && !meta?.isRetracted && (
        <PaperScanMatrix
          record={scanRecord}
          identifier={canonicalDoi}
          hasFindings={casesForPaper.length > 0 || Boolean(observed)}
        />
      )}
      {showSaved && (
        <section id="checks" className={styles.checks}>
          <h2 className={styles.sectionTitle}>Recorded checks</h2>
          <SavedPaperChecks row={saved} expanded />
          <a href="/passed">Browse all passed checks →</a>
        </section>
      )}
      <div className={styles.layout}>
        <aside className={styles.rail} aria-label="Work on this paper">
          <h2>Check the source</h2>
          <div className={styles.railLinks}>
            <a className="cta" href={"/validate?q=" + query}>
              Check this paper
            </a>
            <a href="#paper-tools">More ways to check</a>
            <div className={styles.railActions}>
              <WatchButton doi={canonicalDoi} title={title} />
              <a href={rssUrl} className={styles.railRss}>
                <Rss size={13} aria-hidden="true" /> Paper RSS
              </a>
            </div>
          </div>
        </aside>
        <div className={styles.content}>
          {meta?.isRetracted && (
            <div className="alert-retracted" role="alert">
              <ShieldAlert size={20} />
              <div>
                <b>Retraction recorded</b>
                <p>
                  Indexes mark this paper as retracted. Check the publisher&apos;s
                  retraction notice before citing.
                </p>
              </div>
            </div>
          )}

          {crossrefUpdates.length > 0 && (
            <div id="notices" className="notice">
              <b>
                <AlertTriangle size={15} /> Publisher updates recorded in
                Crossref
              </b>
              {crossrefUpdates.map((u) => {
                const badge = scopeBadge(u.scope);
                return (
                  <div key={u.doi} className="dossier-update-row">
                    <span className={badge.className}>{badge.label}</span>
                    <span>
                      {u.label}
                      {u.date ? " (" + u.date + ")" : ""} ·{" "}
                      <a
                        href={"https://doi.org/" + u.doi}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {u.doi} ↗
                      </a>
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          <ExternalReports id={canonicalDoi} />
          {blacklight
            .filter(
              (r) =>
                [norm, inputNorm].includes(r.doi) ||
                [norm, inputNorm].includes(r.id.toLowerCase()),
            )
            .map((r) => (
              <aside className="card" key={r.id}>
                <h2>
                  <a href={"/investigations/blacklight#" + r.id}>
                    Blacklight replay · {r.name}
                  </a>
                </h2>
                <p>{r.result}. The cause remains open.</p>
                <p>{r.question}</p>
              </aside>
            ))}
          {(!observed || casesForPaper.length > 0) && (
            <section id="cases">
              <h2 className={styles.sectionTitle}>Findings on this paper</h2>
              {casesForPaper.length === 0 && (
                <p>
                  {data
                    ? reports?.recheck ? "The recheck appears above. No separate case has been published." : "We haven’t published a finding on this paper yet."
                    : "No saved cases."}{" "}
                  <a href={"/validate?q=" + query}>Check a result</a> ·{" "}
                  <a href={"/studio?q=" + query}>Investigate with AI</a>
                </p>
              )}
              {casesForPaper.map((c) => (
                <PaperCase
                  review={reviewStanding(c, data)}
                  key={c.caseId}
                  c={c}
                  live={Boolean(data)}
                  reply={hasAuthorReply(c, data)}
                />
              ))}
            </section>
          )}
          <InlinePaperCheck
            doi={canonicalDoi}
            hasFindings={casesForPaper.length > 0 || Boolean(observed)}
          />
          <section id="updates">
            {observed?.update && (
              <p>
                <a href={"https://doi.org/" + observed.update.doi}>
                  {observed.update.text}
                </a>
              </p>
            )}
            <h2 className={styles.sectionTitle}>Journal updates</h2>
            {saved?.notice && (
              <p>
                <a href={original(saved)}>
                  PubMed lists a correction for this paper.
                </a>
              </p>
            )}
            {!observed?.update &&
              !saved?.notice &&
              !crossrefUpdates.length &&
              !meta?.isRetracted && (
                <p>
                  {meta
                    ? "No publisher notices found."
                    : "Could not check publisher notices."}
                </p>
              )}
            {crossrefUpdates.length > 0 && (
              <a href="#notices">
                View publisher notices ({crossrefUpdates.length})
              </a>
            )}
            {meta?.isRetracted && (
              <p>
                Retraction recorded.{" "}
                <a href={sourceUrl}>Check the publisher’s record</a>
              </p>
            )}
            {correspondence.map((c) => (
              <div key={c.caseId}>
                <a href={c.canonicalPath}>{c.location}</a>
                <Correspondence item={c} />
                {c.publicUpdates?.map((link, index) => (
                  <p key={link}>
                    <a href={link}>Public update {index + 1}</a>
                  </p>
                ))}
              </div>
            ))}
          </section>
          {data && (
            <>
              {authorResponses > 0 && (
                <p>
                  {authorResponses} self-declared author{" "}
                  {authorResponses === 1 ? "response" : "responses"} in the
                  discussion.
                </p>
              )}
              <PaperThread doi={canonicalDoi} initialComments={paperComments} introduction={pubpeerUrl && (
                <p>Also on <a href={pubpeerUrl} rel="noreferrer" target="_blank">{pubpeerLabel}</a>. Add its URL as a source to cite an outside comment.</p>
              )}/>
            </>
          )}
          <section data-quotable id="sources">
            <h2 className={styles.sectionTitle}>Sources and citation</h2>
            <h3 id="authors">Authors and paper IDs</h3>
            {graphContext && graphContext.authorships.length > 0 ? (
              <p>
                {graphContext.authorships.map((a, idx) => (
                  <span
                    key={`${a.researcher.id}-${a.position}-${a.researcher.name}`}
                  >
                    {idx > 0 && ", "}
                    <a
                      href={
                        "/patterns?tab=researcher&researcher=" +
                        encodeURIComponent(
                          a.researcher.orcid || a.researcher.id,
                        )
                      }
                    >
                      {a.researcher.name}
                    </a>
                    {a.researcher.orcid && (
                      <>
                        {" "}
                        <a
                          href={"https://orcid.org/" + a.researcher.orcid}
                          target="_blank"
                          rel="noreferrer"
                          title={"ORCID " + a.researcher.orcid}
                        >
                          (ORCID)
                        </a>
                      </>
                    )}
                  </span>
                ))}
              </p>
            ) : (
              meta &&
              meta.authors.length > 0 && <p>{meta.authors.join(", ")}</p>
            )}
            {graphContext && graphContext.funders.length > 0 && (
              <p>
                <strong>Funders</strong>{" "}
                {graphContext.funders.map(({ funder, awardIds }, idx) => (
                  <span key={funder.id}>
                    {idx > 0 && " · "}
                    <a
                      href={
                        "/patterns?tab=funders&funder=" +
                        encodeURIComponent(funder.id)
                      }
                    >
                      {funder.name}
                    </a>
                    {awardIds.length > 0 &&
                      ` (${awardIds.slice(0, 3).join(", ")})`}
                  </span>
                ))}
              </p>
            )}
            {graphContext && graphContext.institutions.length > 0 && (
              <p>
                <strong>Institutions</strong>{" "}
                {graphContext.institutions
                  .slice(0, 6)
                  .map((inst) => inst.name)
                  .join(" · ")}
                {graphContext.institutions.length > 6 &&
                  ` (+${graphContext.institutions.length - 6} more)`}
              </p>
            )}
            <div className="id-strip">
              <code>{canonicalDoi}</code>
              {pmid && (
                <a
                  href={"https://pubmed.ncbi.nlm.nih.gov/" + pmid + "/"}
                  target="_blank"
                  rel="noreferrer"
                >
                  PMID:{pmid} ↗
                </a>
              )}
              {pmcid && (
                <a
                  href={"https://pmc.ncbi.nlm.nih.gov/articles/" + pmcid + "/"}
                  target="_blank"
                  rel="noreferrer"
                >
                  {pmcid} ↗
                </a>
              )}
            </div>
      {preserved ? (
        <p>
          <a href={preserved.url}>
            {preserved.tables.length > 0
              ? `Read preserved text and ${preserved.tables.length} ${preserved.tables.length === 1 ? "table" : "tables"}`
              : "Read preserved text"}
          </a>{" "}
          · <a href={preserved.api}>JSON index</a>
        </p>
      ) : (
        <p>
          We don’t mirror this paper ourselves — you might find it on{" "}
          <a href={manyCopiesSearchUrl(canonicalDoi)} target="_blank" rel="noreferrer">
            Many Copies ↗
          </a>
          .
        </p>
      )}
            <div className="meta">
          {graphContext?.field && (
            <a
              className="pill"
              href={
                "/patterns?tab=fields&field=" +
                encodeURIComponent(graphContext.field.id)
              }
            >
              {graphContext.field.name}
            </a>
          )}
          {graphContext?.publisher && (
            <a
              className="pill pill-muted"
              href={
                "/patterns?tab=venues&publisher=" +
                encodeURIComponent(graphContext.publisher)
              }
            >
              {graphContext.publisher}
            </a>
          )}
            </div>
        {(paperFailureModes.length > 0 ||
          (graphContext && graphContext.funders.length > 0)) && (
          <div className={`meta ${styles.metaTags}`}>
            {paperFailureModes.map((modeId) => {
              const mode = failureModeMeta(modeId);
              return (
                <a
                  key={modeId}
                  className="pill"
                  href={
                    "/patterns?tab=modes&mode=" + encodeURIComponent(modeId)
                  }
                  title={mode.summary}
                >
                  {mode.shortLabel}
                </a>
              );
            })}
            {graphContext?.funders.slice(0, 3).map(({ funder }) => (
              <a
                key={funder.id}
                className="pill pill-muted"
                href={
                  "/patterns?tab=funders&funder=" +
                  encodeURIComponent(funder.id)
                }
              >
                Funded by {funder.name}
              </a>
            ))}
            {graphContext && graphContext.funders.length > 3 && (
              <span className="pill pill-muted">
                +{graphContext.funders.length - 3} more funders
              </span>
            )}
          </div>
        )}

            {casesForPaper[0] && canonicalDoi.startsWith("10.") && (
              <CitationTrail
                key={canonicalDoi}
                doi={canonicalDoi}
                location={casesForPaper[0].location}
              />
            )}
            <div className="paper-utility-bar">
              <span className="tracker-footer-label">
                Downloads and updates
              </span>
              {recordJsonHref && <a href={recordJsonHref}>JSON record</a>}
              {agentBriefHref && <a href={agentBriefHref}>Agent brief</a>}
              <a href={rssUrl}>
                <Rss size={12} aria-hidden="true" /> Paper RSS
              </a>
              <a href={pubpeerUrl} target="_blank" rel="noreferrer">
                {pubpeerLabel}
              </a>
              <Copy label="Copy link" value={canonicalUrl} />
            </div>

            {paperRecord && (
              <div className="notice">
                <b>Citation note ({paperRecord.as_of.slice(0, 10)})</b>
                <p>{paperRecord.for_citation}</p>
                <div className="actions">
                  <Copy
                    label="Copy citation note"
                    value={paperRecord.for_citation}
                  />
                </div>
              </div>
            )}

            {paperRecord &&
              (paperRecord.identifiers_mentioned.list.length > 0 ||
                paperRecord.shares_source_with.length > 0) && (
                <div className="card">
                  <b>Datasets, registries &amp; code mentioned</b>
                  {paperRecord.identifiers_mentioned.list.length > 0 && (
                    <div className="id-strip">
                      {paperRecord.identifiers_mentioned.list.map((ident) => (
                        <a
                          key={ident.canonicalKey}
                          href={ident.url}
                          target="_blank"
                          rel="noreferrer"
                          className="pill"
                        >
                          {ident.registry}: {ident.id} ↗
                        </a>
                      ))}
                    </div>
                  )}
                  {paperRecord.shares_source_with.length > 0 && (
                    <p className="empty-note">
                      Shares a dataset or codebase with{" "}
                      {paperRecord.shares_source_with.length} other audited
                      paper
                      {paperRecord.shares_source_with.length === 1
                        ? ""
                        : "s"}{" "}
                      (treat as one source, not independent replications):{" "}
                      {paperRecord.shares_source_with.map((peer, idx) => (
                        <span key={peer.paper_id}>
                          {idx > 0 ? ", " : ""}
                          <a href={paperLink(peer.doi)}>
                            {paperTitleForDoi(peer.doi, peer.title)}
                          </a>
                        </span>
                      ))}
                      .
                    </p>
                  )}
                </div>
              )}

            {meta?.abstract && <>
              <h3>Abstract</h3>
              <p className="abstract-box">{meta.abstract}</p>
            </>}
            <h3 id="paper-tools">Check or share this paper</h3>
            <div className={styles.paperTools}>
              <a href={"/contribute?doi=" + query}>Report a calculation</a>
              <a href={"/studio?q=" + query}>Investigate with AI</a>
              <a href={"/lab?q=" + query}>Inspect figures and data</a>
              <a href={"/screen?source=" + query}>Check references</a>
              <a href={"/audit?q=" + query}>Quick statistical scan</a>
              <Copy label="Copy paper link" value={canonicalUrl} />
              <div className="badge-preview">
                <img src={"/api/badge?doi=" + encodeURIComponent(canonicalDoi)} alt="PubBug badge" loading="lazy" />
                <Copy label="Copy Markdown badge" value={badgeMarkdown} />
              </div>
            </div>
          </section>
          {relatedPapers.length > 0 && (
            <section id="related" className={styles.related}>
              <h2 className={styles.sectionTitle}>
                Related papers with findings
              </h2>
              <ul className={styles.relatedList}>
                {relatedPapers.map((item) => (
                  <li key={item.doi} className={styles.relatedItem}>
                    <a
                      href={paperLink(item.doi)}
                      className={styles.relatedTitle}
                    >
                      {truncateText(item.title, 110)}
                    </a>
                    <span className={styles.relatedMeta}>
                      {truncateText(item.hint, 96)}
                      {item.journal ? ` · ${item.journal}` : ""}
                      {item.year > 0 ? ` (${item.year})` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
