import { normalizeIdentifier } from "../proof";
import { unifiedCases, type CommunitySnapshot } from "../ledger";
import { scanNumbers } from "./numbers";
import { runStatCheck } from "./statcheck";
import { runGrimScan } from "./grim";
import { runPhraseScan } from "./phrases";
import { scanMlMetrics, scanRegressionCi } from "./advanced";
import { runLogicChecks } from "./logic-checks";

export interface CollaboratorCandidate {
  openAlexId: string;
  name: string;
  orcid?: string | undefined;
  institution?: string | undefined;
  country?: string | undefined;
  worksCount: number;
  citedByCount: number;
  hIndex?: number | undefined;
}

export interface CollaboratorWorkLead {
  detector: string;
  label: string;
  severity: "CRITICAL" | "HIGH" | "MEDIUM";
  excerpt: string;
  detail: string;
}

export interface CollaboratorPubBugCase {
  caseId: string;
  canonicalPath: string;
  title: string;
  status: string;
}

export interface CollaboratorScreenedWork {
  openAlexId: string;
  doi?: string | undefined;
  title: string;
  year?: number | undefined;
  journal?: string | undefined;
  citedByCount: number;
  isRetracted: boolean;
  pubbugCases: CollaboratorPubBugCase[];
  automatedLeads: CollaboratorWorkLead[];
  coauthors: string[];
  abstractScanned: boolean;
}

export interface CollaboratorRiskCoauthor {
  name: string;
  openAlexId?: string | undefined;
  retractedTogether: number;
  pubbugFlaggedTogether: number;
}

export interface CollaboratorReport {
  query: string;
  resolved: CollaboratorCandidate;
  alternatives: CollaboratorCandidate[];
  summary: {
    totalWorks: number;
    screenedWorks: number;
    retractedCount: number;
    pubbugCaseCount: number;
    papersWithAutomatedLeads: number;
    totalAutomatedLeads: number;
    abstractsScanned: number;
  };
  works: CollaboratorScreenedWork[];
  flaggedCoauthors: CollaboratorRiskCoauthor[];
  coverageNote: string;
  auditedAt: string;
}

interface RawOpenAlexAuthor {
  id?: string;
  display_name?: string;
  orcid?: string | null;
  works_count?: number;
  cited_by_count?: number;
  summary_stats?: { h_index?: number };
  last_known_institutions?: Array<{
    display_name?: string;
    country_code?: string;
  }>;
}

interface RawOpenAlexWork {
  id?: string;
  doi?: string | null;
  title?: string | null;
  publication_year?: number | null;
  cited_by_count?: number | null;
  is_retracted?: boolean | null;
  primary_location?: {
    source?: { display_name?: string | null } | null;
  } | null;
  abstract_inverted_index?: Record<string, number[]> | null;
  authorships?: Array<{
    author?: { id?: string; display_name?: string };
  }>;
}

function reconstructAbstract(
  invertedIndex: Record<string, number[]> | null | undefined,
): string {
  if (!invertedIndex) return "";
  const pairs: Array<[number, string]> = [];
  for (const [word, positions] of Object.entries(invertedIndex)) {
    for (const pos of positions) {
      pairs.push([pos, word]);
    }
  }
  return pairs
    .toSorted((a, b) => a[0] - b[0])
    .map((p) => p[1])
    .join(" ");
}

function shortOpenAlexId(raw: string | undefined): string {
  if (!raw) return "";
  return raw.replace(/^https?:\/\/openalex\.org\//i, "").trim();
}

function cleanOrcid(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined;
  const m = raw.match(/(\d{4}-\d{4}-\d{4}-\d{3}[0-9X])/i);
  return m?.[1] ? m[1].toUpperCase() : undefined;
}

function mapCandidate(raw: RawOpenAlexAuthor): CollaboratorCandidate {
  const inst = raw.last_known_institutions?.[0];
  const orcid = cleanOrcid(raw.orcid);
  const hIndex =
    typeof raw.summary_stats?.h_index === "number"
      ? raw.summary_stats.h_index
      : undefined;
  return {
    openAlexId: shortOpenAlexId(raw.id),
    name: raw.display_name || "Unknown researcher",
    ...(orcid !== undefined ? { orcid } : {}),
    ...(inst?.display_name ? { institution: inst.display_name } : {}),
    ...(inst?.country_code ? { country: inst.country_code } : {}),
    worksCount: typeof raw.works_count === "number" ? raw.works_count : 0,
    citedByCount:
      typeof raw.cited_by_count === "number" ? raw.cited_by_count : 0,
    ...(hIndex !== undefined ? { hIndex } : {}),
  };
}

async function fetchOpenAlexJson<T>(
  url: string,
  timeoutMs = 9000,
): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent": "PubBug/1 (https://pubbug.org; mailto:team@pubbug.org)",
        Accept: "application/json",
      },
      cache: "no-store",
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function parseCollaboratorQuery(raw: string): {
  kind: "orcid" | "openalex" | "name";
  value: string;
} {
  const trimmed = raw.trim();
  const orcidMatch = trimmed.match(
    /(?:https?:\/\/orcid\.org\/)?(\d{4}-\d{4}-\d{4}-\d{3}[0-9X])/i,
  );
  if (orcidMatch?.[1]) {
    return { kind: "orcid", value: orcidMatch[1].toUpperCase() };
  }
  const oaMatch = trimmed.match(
    /(?:https?:\/\/openalex\.org\/(?:authors\/)?)?(A\d{6,14})\b/i,
  );
  if (oaMatch?.[1]) {
    return { kind: "openalex", value: oaMatch[1].toUpperCase() };
  }
  return { kind: "name", value: trimmed };
}

function scanAbstractLeads(text: string): CollaboratorWorkLead[] {
  if (!text || text.length < 25) return [];
  const leads: CollaboratorWorkLead[] = [];

  for (const n of scanNumbers(text).slice(0, 3)) {
    leads.push({
      detector: "numbers",
      label: "Reported count / percentage mismatch",
      severity: "HIGH",
      excerpt: n.excerpt.slice(0, 180),
      detail: n.result,
    });
  }
  for (const s of runStatCheck(text).slice(0, 3)) {
    leads.push({
      detector: "statcheck",
      label: s.isDecisionError
        ? "Reported p-value decision error"
        : "Reported p-value mismatch",
      severity: s.isDecisionError ? "CRITICAL" : "HIGH",
      excerpt: s.rawMatch.slice(0, 180),
      detail: s.explanation,
    });
  }
  for (const g of runGrimScan(text).slice(0, 2)) {
    leads.push({
      detector: "grim",
      label: "Impossible integer-scale mean (GRIM)",
      severity: "HIGH",
      excerpt: g.rawMatch.slice(0, 180),
      detail: g.explanation,
    });
  }
  for (const m of scanMlMetrics(text).slice(0, 2)) {
    leads.push({
      detector: m.detector,
      label: m.label,
      severity: m.severity,
      excerpt: m.excerpt.slice(0, 180),
      detail: m.explanation,
    });
  }
  for (const r of scanRegressionCi(text).slice(0, 2)) {
    leads.push({
      detector: r.detector,
      label: r.label,
      severity: r.severity,
      excerpt: r.excerpt.slice(0, 180),
      detail: r.explanation,
    });
  }
  for (const l of runLogicChecks(text).slice(0, 3)) {
    leads.push({
      detector: l.detector,
      label: l.label,
      severity: l.severity,
      excerpt: l.excerpt.slice(0, 180),
      detail: l.explanation,
    });
  }
  for (const p of runPhraseScan(text).slice(0, 2)) {
    leads.push({
      detector: "phrases",
      label:
        p.kind === "LLM_ARTIFACT"
          ? "Leaked LLM artifact"
          : `Tortured phrase ("${p.phrase}")`,
      severity: p.severity,
      excerpt: p.snippet.slice(0, 180),
      detail:
        p.kind === "LLM_ARTIFACT"
          ? p.canonicalTerm
          : `Unusual wording for "${p.canonicalTerm}".`,
    });
  }

  return leads;
}

export async function screenCollaborator(
  query: string,
  snapshot: CommunitySnapshot | null = null,
): Promise<CollaboratorReport> {
  const parsed = parseCollaboratorQuery(query);
  let resolvedRaw: RawOpenAlexAuthor | null = null;
  let candidateRaws: RawOpenAlexAuthor[] = [];

  if (parsed.kind === "orcid") {
    resolvedRaw = await fetchOpenAlexJson<RawOpenAlexAuthor>(
      `https://api.openalex.org/authors/https://orcid.org/${encodeURIComponent(parsed.value)}`,
    );
    if (resolvedRaw) candidateRaws = [resolvedRaw];
  } else if (parsed.kind === "openalex") {
    resolvedRaw = await fetchOpenAlexJson<RawOpenAlexAuthor>(
      `https://api.openalex.org/authors/${encodeURIComponent(parsed.value)}`,
    );
    if (resolvedRaw) candidateRaws = [resolvedRaw];
  } else {
    const searchRes = await fetchOpenAlexJson<{ results?: RawOpenAlexAuthor[] }>(
      `https://api.openalex.org/authors?search=${encodeURIComponent(parsed.value)}&per-page=6`,
    );
    candidateRaws = Array.isArray(searchRes?.results) ? searchRes.results : [];
    resolvedRaw = candidateRaws[0] ?? null;
  }

  if (!resolvedRaw || !resolvedRaw.id) {
    throw new Error(
      "Could not find a matching researcher in OpenAlex. Try their full name, 16-digit ORCID, or OpenAlex author ID.",
    );
  }

  const resolved = mapCandidate(resolvedRaw);
  const alternatives = candidateRaws
    .slice(1, 6)
    .map(mapCandidate)
    .filter((c) => c.openAlexId && c.openAlexId !== resolved.openAlexId);

  const selectFields =
    "id,doi,title,publication_year,cited_by_count,is_retracted,primary_location,abstract_inverted_index,authorships";
  const [topRes, retractedRes] = await Promise.all([
    fetchOpenAlexJson<{ results?: RawOpenAlexWork[] }>(
      `https://api.openalex.org/works?filter=author.id:${encodeURIComponent(resolved.openAlexId)}&sort=cited_by_count:desc&per-page=35&select=${selectFields}`,
    ),
    fetchOpenAlexJson<{ results?: RawOpenAlexWork[] }>(
      `https://api.openalex.org/works?filter=author.id:${encodeURIComponent(resolved.openAlexId)},is_retracted:true&per-page=25&select=${selectFields}`,
    ),
  ]);

  const byWorkId = new Map<string, RawOpenAlexWork>();
  for (const w of retractedRes?.results ?? []) {
    if (w.id) byWorkId.set(shortOpenAlexId(w.id), w);
  }
  for (const w of topRes?.results ?? []) {
    const wid = shortOpenAlexId(w.id);
    if (wid && !byWorkId.has(wid)) byWorkId.set(wid, w);
  }

  const casesByDoi = new Map<string, CollaboratorPubBugCase[]>();
  for (const c of unifiedCases(snapshot)) {
    const norm = normalizeIdentifier(c.doi).toLowerCase();
    if (!norm) continue;
    const list = casesByDoi.get(norm) ?? [];
    list.push({
      caseId: c.pbId || c.caseId,
      canonicalPath: c.canonicalPath,
      title: c.title,
      status: c.status,
    });
    casesByDoi.set(norm, list);
  }

  const coauthorRiskMap = new Map<
    string,
    {
      name: string;
      openAlexId?: string | undefined;
      retractedTogether: number;
      pubbugFlaggedTogether: number;
    }
  >();

  const screened: CollaboratorScreenedWork[] = [];
  let abstractsScanned = 0;

  for (const [wid, rawWork] of byWorkId) {
    const rawDoi =
      typeof rawWork.doi === "string"
        ? rawWork.doi.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "").trim()
        : undefined;
    const normDoi = rawDoi ? normalizeIdentifier(rawDoi).toLowerCase() : "";
    const pubbugCases = normDoi ? (casesByDoi.get(normDoi) ?? []) : [];
    const abstractText = reconstructAbstract(rawWork.abstract_inverted_index);
    const abstractScanned = abstractText.length >= 25;
    if (abstractScanned) abstractsScanned++;
    const automatedLeads = abstractScanned
      ? scanAbstractLeads(abstractText)
      : [];
    const isRetracted = Boolean(rawWork.is_retracted);

    const coauthors: string[] = [];
    for (const auth of rawWork.authorships ?? []) {
      const aid = shortOpenAlexId(auth.author?.id);
      const aname = auth.author?.display_name?.trim();
      if (!aname || aid === resolved.openAlexId) continue;
      coauthors.push(aname);
      if (isRetracted || pubbugCases.length > 0) {
        const key = aid || aname.toLowerCase();
        const prev = coauthorRiskMap.get(key) ?? {
          name: aname,
          ...(aid ? { openAlexId: aid } : {}),
          retractedTogether: 0,
          pubbugFlaggedTogether: 0,
        };
        if (isRetracted) prev.retractedTogether += 1;
        if (pubbugCases.length > 0) prev.pubbugFlaggedTogether += 1;
        coauthorRiskMap.set(key, prev);
      }
    }

    const journal = rawWork.primary_location?.source?.display_name ?? undefined;
    const year =
      typeof rawWork.publication_year === "number"
        ? rawWork.publication_year
        : undefined;
    screened.push({
      openAlexId: wid,
      ...(rawDoi ? { doi: rawDoi } : {}),
      title: rawWork.title?.trim() || "Untitled work",
      ...(year !== undefined ? { year } : {}),
      ...(journal ? { journal } : {}),
      citedByCount:
        typeof rawWork.cited_by_count === "number" ? rawWork.cited_by_count : 0,
      isRetracted,
      pubbugCases,
      automatedLeads,
      coauthors: coauthors.slice(0, 8),
      abstractScanned,
    });
  }

  const sortedWorks = screened.toSorted((a, b) => {
    const scoreA =
      (a.isRetracted ? 1000 : 0) +
      a.pubbugCases.length * 500 +
      a.automatedLeads.length * 50;
    const scoreB =
      (b.isRetracted ? 1000 : 0) +
      b.pubbugCases.length * 500 +
      b.automatedLeads.length * 50;
    if (scoreA !== scoreB) return scoreB - scoreA;
    return b.citedByCount - a.citedByCount;
  });

  const retractedCount = sortedWorks.filter((w) => w.isRetracted).length;
  const pubbugCaseCount = sortedWorks.reduce(
    (sum, w) => sum + w.pubbugCases.length,
    0,
  );
  const papersWithAutomatedLeads = sortedWorks.filter(
    (w) => w.automatedLeads.length > 0,
  ).length;
  const totalAutomatedLeads = sortedWorks.reduce(
    (sum, w) => sum + w.automatedLeads.length,
    0,
  );

  const flaggedCoauthors = [...coauthorRiskMap.values()]
    .toSorted(
      (a, b) =>
        b.retractedTogether * 3 +
        b.pubbugFlaggedTogether * 2 -
        (a.retractedTogether * 3 + a.pubbugFlaggedTogether * 2),
    )
    .slice(0, 12);

  return {
    query: query.trim(),
    resolved,
    alternatives,
    summary: {
      totalWorks: resolved.worksCount,
      screenedWorks: sortedWorks.length,
      retractedCount,
      pubbugCaseCount,
      papersWithAutomatedLeads,
      totalAutomatedLeads,
      abstractsScanned,
    },
    works: sortedWorks,
    flaggedCoauthors,
    coverageNote: `Screened ${sortedWorks.length} of ${resolved.worksCount} indexed OpenAlex works (${abstractsScanned} abstracts scanned with deterministic math/stat/logic checks, plus all OpenAlex-indexed retractions and PubBug public cases). Paywalled full texts, figures, and source spreadsheets require per-paper deep validation. Automated flags and retractions do not establish individual author intent or responsibility.`,
    auditedAt: new Date().toISOString(),
  };
}
