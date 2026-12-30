export type BibReference = {
  key: string;
  title: string;
  doi?: string | undefined;
  pmid?: string | undefined;
  arxiv?: string | undefined;
  year?: number | undefined;
  journal?: string | undefined;
};

export type BibParseResult = {
  format: "bibtex" | "ris" | "identifiers";
  totalEntries: number;
  identifiers: string[];
  references: BibReference[];
};

const DOI_RE = /\b(10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+)\b/i;
const ARXIV_RE = /\b(?:arxiv[:\s]*)(\d{4}\.\d{4,5}(?:v\d+)?)\b/i;
const PMID_RE = /\b(?:pmid[:\s]*)(\d{5,9})\b/i;

function cleanField(raw: string): string {
  return raw
    .replace(/^[\s{"']+/, "")
    .replace(/[\s}"',]+$/, "")
    .replace(/[{}]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanDoi(raw: string): string | undefined {
  const m = raw.match(DOI_RE);
  if (!m?.[1]) return undefined;
  return m[1].replace(/[.,;)\]}]+$/, "");
}

export function* bibtexEntries(text: string) {
  let position = 0;
  const entries = text.split(/(?=@[A-Za-z]+\s*[{(])/);
  for (const chunk of entries) {
    const head = chunk.match(/^@([A-Za-z]+)\s*[{(]\s*([^,\s]+)?/);
    if (!head) continue;
    const entryType = (head[1] || "").toLowerCase();
    if (entryType === "comment" || entryType === "preamble" || entryType === "string") continue;
    position++;
    const key = head[2] || `ref-${position}`;
    const getField = (name: string): string => {
      const re = new RegExp(`\\b${name}\\s*=\\s*(\\{[^{}]*(?:\\{[^{}]*\\}[^{}]*)*\\}|"[^"]*"|[^,\\n}]+)`, "i");
      const m = chunk.match(re);
      return m?.[1] ? cleanField(m[1]) : "";
    };
    yield { key, getField };
  }
}

function parseBibtex(text: string): BibReference[] {
  const refs: BibReference[] = [];
  for (const {key,getField} of bibtexEntries(text)) {
    const title = getField("title") || key;
    const doiRaw = getField("doi") || getField("url");
    const doi = cleanDoi(doiRaw);
    const pmidMatch = (getField("pmid") || getField("note")).match(/\b(\d{5,9})\b/);
    const eprint = getField("eprint");
    const archivePrefix = getField("archiveprefix");
    const arxivId =
      /^arxiv$/i.test(archivePrefix) && /^\d{4}\.\d{4,5}(?:v\d+)?$/i.test(eprint)
        ? eprint
        : (
            `${archivePrefix} ${eprint} ${getField("url")}`.match(ARXIV_RE)?.[1] ||
            undefined
          );
    const yearNum = Number.parseInt(getField("year"), 10);
    const journal = getField("journal") || getField("booktitle") || undefined;
    refs.push({
      key,
      title,
      ...(doi ? { doi } : {}),
      ...(pmidMatch?.[1] && getField("pmid") ? { pmid: pmidMatch[1] } : {}),
      ...(arxivId ? { arxiv: arxivId } : {}),
      ...(Number.isFinite(yearNum) && yearNum > 1800 && yearNum < 2100 ? { year: yearNum } : {}),
      ...(journal ? { journal } : {}),
    });
  }
  return refs;
}

function parseRis(text: string): BibReference[] {
  const refs: BibReference[] = [];
  const blocks = text.split(/\nER\s*-\s*/);
  for (const block of blocks) {
    if (!/\bTY\s*-\s*/.test(block)) continue;
    let title = "";
    let doi: string | undefined;
    let journal: string | undefined;
    let year: number | undefined;
    for (const line of block.split(/\r?\n/)) {
      const m = line.match(/^([A-Z0-9]{2})\s*-\s*(.+)$/);
      if (!m) continue;
      const tag = m[1];
      const val = (m[2] || "").trim();
      if ((tag === "TI" || tag === "T1") && !title) title = val;
      if (tag === "DO" && !doi) doi = cleanDoi(val);
      if (tag === "UR" && !doi) doi = cleanDoi(val);
      if ((tag === "JO" || tag === "JF" || tag === "T2") && !journal) journal = val;
      if ((tag === "PY" || tag === "Y1") && !year) {
        const y = Number.parseInt(val.slice(0, 4), 10);
        if (Number.isFinite(y) && y > 1800 && y < 2100) year = y;
      }
    }
    if (!title && !doi) continue;
    refs.push({
      key: `ris-${refs.length + 1}`,
      title: title || doi || `Reference ${refs.length + 1}`,
      ...(doi ? { doi } : {}),
      ...(year ? { year } : {}),
      ...(journal ? { journal } : {}),
    });
  }
  return refs;
}

export function parseReferenceFile(text: string): BibParseResult {
  const trimmed = text.trim();
  let format: BibParseResult["format"] = "identifiers";
  let references: BibReference[] = [];

  if (/@[A-Za-z]+\s*[{(]/.test(trimmed)) {
    format = "bibtex";
    references = parseBibtex(trimmed);
  } else if (/^TY\s*-\s*/m.test(trimmed)) {
    format = "ris";
    references = parseRis(trimmed);
  }

  const seen = new Set<string>();
  const identifiers: string[] = [];
  const pushId = (id: string | undefined) => {
    if (!id) return;
    const norm = id.trim();
    const key = norm.toLowerCase();
    if (!norm || seen.has(key)) return;
    seen.add(key);
    identifiers.push(norm);
  };

  for (const ref of references) {
    pushId(ref.doi);
    if (!ref.doi && ref.pmid) pushId(`PMID:${ref.pmid}`);
    if (!ref.doi && !ref.pmid && ref.arxiv) pushId(`arXiv:${ref.arxiv}`);
  }

  for (const line of trimmed.split(/\r?\n/)) {
    const doi = cleanDoi(line);
    if (doi) {
      pushId(doi);
      continue;
    }
    const pm = line.match(PMID_RE);
    if (pm?.[1]) {
      pushId(`PMID:${pm[1]}`);
      continue;
    }
    const ax = line.match(ARXIV_RE);
    if (ax?.[1]) {
      pushId(`arXiv:${ax[1]}`);
    }
  }

  return {
    format,
    totalEntries: references.length || identifiers.length,
    identifiers,
    references,
  };
}
