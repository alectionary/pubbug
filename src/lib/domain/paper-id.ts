import { normalizeIdentifier } from "../proof";

export type PaperIdKind = "pmid" | "doi" | "pmcid" | "arxiv";

export type CanonicalPaperId =
  | `pmid-${string}`
  | `doi-${string}`
  | `pmcid-${string}`
  | `arxiv-${string}`;

export type ParsedPaperId = {
  kind: PaperIdKind;
  slug: CanonicalPaperId;
  canonicalKey: string;
  normalizedQuery?: string | undefined;
};

export type PaperIdentifierCarrier = {
  doi?: string | null | undefined;
  pmid?: string | null | undefined;
  pmcid?: string | null | undefined;
  arxivId?: string | null | undefined;
};

function slugifyToken(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function doiToPaperSlug(doi: string): CanonicalPaperId | null {
  const norm = normalizeIdentifier(doi);
  if (!/^10\.\d{4,9}\//i.test(norm)) return null;
  const body = slugifyToken(norm);
  if (!body.startsWith("10-")) return null;
  return `doi-${body}`;
}

export function pmidToPaperSlug(pmid: string): CanonicalPaperId | null {
  const digits = pmid.trim().replace(/^pmid[:\-\s]*/i, "");
  if (!/^\d{1,9}$/.test(digits)) return null;
  return `pmid-${digits}`;
}

export function pmcidToPaperSlug(pmcid: string): CanonicalPaperId | null {
  const m = pmcid.trim().match(/^(?:pmcid[:\-\s]*)?(pmc\d{4,9})$/i);
  if (!m?.[1]) return null;
  return `pmcid-${m[1].toLowerCase()}`;
}

export function arxivToPaperSlug(arxiv: string): CanonicalPaperId | null {
  const m = arxiv
    .trim()
    .match(/^(?:arxiv[:\-\s]*|10\.48550\/arxiv\.)?(\d{4}\.\d{4,5})(?:v\d+)?$/i);
  if (!m?.[1]) return null;
  return `arxiv-${slugifyToken(m[1])}`;
}

export function toPaperSlugId(raw: string): CanonicalPaperId | null {
  const trimmed = raw.trim().replace(/\.json$/i, "");
  const already = parsePaperSlugId(trimmed);
  if (already) return already.slug;
  return (
    pmidToPaperSlug(trimmed) ||
    pmcidToPaperSlug(trimmed) ||
    doiToPaperSlug(trimmed) ||
    arxivToPaperSlug(trimmed)
  );
}

export function parsePaperSlugId(raw: string): ParsedPaperId | null {
  const clean = decodeURIComponent(raw).trim().replace(/\.json$/i, "").toLowerCase();
  const pmid = clean.match(/^pmid-(\d{1,9})$/);
  if (pmid?.[1]) {
    return {
      kind: "pmid",
      slug: `pmid-${pmid[1]}`,
      canonicalKey: `pmid-${pmid[1]}`,
      normalizedQuery: `PMID:${pmid[1]}`,
    };
  }
  const pmcid = clean.match(/^pmcid-(pmc\d{4,9})$/);
  if (pmcid?.[1]) {
    return {
      kind: "pmcid",
      slug: `pmcid-${pmcid[1]}`,
      canonicalKey: `pmcid-${pmcid[1]}`,
      normalizedQuery: pmcid[1].toUpperCase(),
    };
  }
  const arxiv = clean.match(/^arxiv-(\d{4})-(\d{4,5})$/);
  if (arxiv?.[1] && arxiv[2]) {
    const dotted = `${arxiv[1]}.${arxiv[2]}`;
    return {
      kind: "arxiv",
      slug: `arxiv-${arxiv[1]}-${arxiv[2]}`,
      canonicalKey: `arxiv-${arxiv[1]}-${arxiv[2]}`,
      normalizedQuery: `10.48550/arXiv.${dotted}`,
    };
  }
  const doi = clean.match(/^doi-(10-\d{4,9}-[a-z0-9-]+)$/);
  if (doi?.[1]) {
    return {
      kind: "doi",
      slug: `doi-${doi[1]}`,
      canonicalKey: `doi-${doi[1]}`,
    };
  }
  return null;
}

export function paperIdsForWork(work: PaperIdentifierCarrier): CanonicalPaperId[] {
  const ids: CanonicalPaperId[] = [];
  const push = (id: CanonicalPaperId | null) => {
    if (id && !ids.includes(id)) ids.push(id);
  };
  if (work.pmid) push(pmidToPaperSlug(work.pmid));
  if (work.doi) push(doiToPaperSlug(work.doi));
  if (work.pmcid) push(pmcidToPaperSlug(work.pmcid));
  if (work.arxivId) push(arxivToPaperSlug(work.arxivId));
  return ids;
}

export function matchesPaperSlugId(
  rawSlug: string,
  work: PaperIdentifierCarrier,
): boolean {
  const parsed = parsePaperSlugId(rawSlug);
  if (parsed) {
    return paperIdsForWork(work).includes(parsed.slug);
  }
  const slug = toPaperSlugId(rawSlug);
  if (!slug) return false;
  return paperIdsForWork(work).includes(slug);
}

export function paperRecordJsonPath(id: CanonicalPaperId): string {
  return `/paper/${id}.json`;
}

export function paperAgentBriefPath(id: CanonicalPaperId): string {
  return `/paper/${id}/agent.txt`;
}
