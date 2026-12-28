import { referenceIds } from "./reference-input";
import { normalizeIdentifier } from "../proof";

export type PaperLookupRow = {
  id: string;
  title: string;
  identifiers: string[];
  caseIds: string[];
};

export function paperIdentifier(raw: string) {
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return "";
  }
  const value = decoded.trim().replace(/^https?:\/\/pmc\.ncbi\.nlm\.nih\.gov\/articles\/(PMC\d+)\/?$/i, "$1");
  if (/^PMC\d{4,10}$/i.test(value)) return value.toUpperCase();
  const id = normalizeIdentifier(/^\d{5,9}$/.test(value) ? "PMID:" + value :
    /^\d{4}\.\d{4,5}(?:v\d+)?$/i.test(value) ? "arXiv:" + value : value);
  return /^(10\.\d{4,9}\/[-._;()/:a-z0-9]+|PMID:\d{5,9})$/i.test(id) ? id : "";
}

export function searchIdentifier(raw: string) {
  const text = raw.trim();
  const link = /^https?:\/\/(?:dx\.doi\.org|doi\.org|pubmed\.ncbi\.nlm\.nih\.gov|pmc\.ncbi\.nlm\.nih\.gov|arxiv\.org)\//i.test(text);
  const value = link ? text.replace(/[?#].*$/, "").replace(/\.pdf$/i, match => /arxiv\.org\/pdf\//i.test(text) ? "" : match) : text;
  const direct = paperIdentifier(value);
  if (direct && !/[.,;)]$/.test(value)) return direct;
  if (text.length > 2000 || (/^https?:\/\//i.test(text) && !link)) return "";
  const ids = referenceIds(value);
  if (ids.length !== 1 || !ids[0]) return direct;
  if (!direct && !link && !/\b(?:doi\s*:|10\.\d{4,9}\/|pmid\s*[:=]|arxiv\s*:)/i.test(text)) return "";
  return ids[0];
}

const cleanTitle = (s: string) => s.normalize("NFKC").toLowerCase().replace(/\s+/gu, " ").trim().replace(/[.]$/, "");

export function sameTitle(a: string, b: string) {
  return Boolean(b.trim()) && cleanTitle(a) === cleanTitle(b);
}

export function directPaper(query: string, rows: PaperLookupRow[], identifier = searchIdentifier(query)) {
  if (identifier) return rows.find(row => row.identifiers.includes(identifier.toLowerCase()))?.id || identifier;
  const exact = rows.filter(row => sameTitle(row.title, query) || row.caseIds.some(id => id && id.toLowerCase() === query.trim().toLowerCase()));
  return exact.length === 1 ? exact[0]?.id : undefined;
}
