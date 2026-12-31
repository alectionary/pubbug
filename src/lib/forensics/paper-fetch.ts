import { getProcessMap } from "../process-cache";

export interface RetractedReference {
  openAlexId: string;
  doi?: string | undefined;
  title: string;
  year?: number | undefined;
}

export interface CrossrefUpdate {
  type: string;
  label: string;
  doi: string;
  date?: string | undefined;
}

export interface ResolvedPaper {
  source: "doi" | "arxiv" | "pmid" | "pmcid" | "raw";
  identifier: string;
  title: string;
  authors: string[];
  journal: string;
  publishedYear: number;
  doi: string;
  arxivId?: string | undefined;
  pmid?: string | undefined;
  pmcid?: string | undefined;
  openAccessUrl?: string | undefined;
  abstract: string;
  fullTextExcerpt: string;
  fullTextSource: string;
  fullTextTruncated?: boolean | undefined;
  fullTextOriginalLength?: number | undefined;
  fullTextFallbackReason?: string | undefined;
  citedByCount: number;
  isRetracted: boolean;
  updates: CrossrefUpdate[];
  retractedReferences: RetractedReference[];
  totalReferencesChecked: number;
}

const MAX_SCAN_CHARS = 180000;
const MAX_TAIL_TABLE_CHARS = 180000;

export function truncatePreservingTables(
  text: string,
  maxChars = MAX_SCAN_CHARS,
): { text: string; truncated: boolean; originalLength?: number | undefined } {
  if (text.length <= maxChars) {
    return { text, truncated: false };
  }
  const head = text.slice(0, maxChars);
  const tailLines = text.slice(maxChars).replace(/\r\n?/g, "\n").split("\n");
  const blocks: string[] = [];
  let totalTail = 0;
  let i = 0;
  while (i < tailLines.length && totalTail < MAX_TAIL_TABLE_CHARS) {
    const line = tailLines[i] ?? "";
    if (!line.includes("\t")) {
      i++;
      continue;
    }
    const start = i;
    const blockLines: string[] = [];
    for (let k = Math.max(0, start - 2); k < start; k++) {
      const cap = tailLines[k]?.trim();
      if (cap && !cap.includes("\t")) blockLines.push(cap);
    }
    while (i < tailLines.length && (tailLines[i] ?? "").includes("\t")) {
      blockLines.push(tailLines[i] ?? "");
      i++;
    }
    if (blockLines.filter((l) => l.includes("\t")).length >= 2) {
      const blockStr = blockLines.join("\n");
      if (totalTail + blockStr.length + 2 > MAX_TAIL_TABLE_CHARS) {
        const remaining = MAX_TAIL_TABLE_CHARS - totalTail;
        if (remaining > 200) blocks.push(blockStr.slice(0, remaining));
        break;
      }
      blocks.push(blockStr);
      totalTail += blockStr.length + 2;
    }
  }
  const combined = blocks.length > 0 ? `${head}\n\n${blocks.join("\n\n")}` : head;
  return {
    text: combined,
    truncated: true,
    originalLength: text.length,
  };
}

function extractCrossrefUpdates(
  crMsg: Record<string, unknown> | undefined,
): CrossrefUpdate[] {
  if (!crMsg) return [];
  const list: CrossrefUpdate[] = [];
  const seen = new Set<string>();
  const rawUpdatedBy = Array.isArray(crMsg["updated-by"])
    ? (crMsg["updated-by"] as Array<Record<string, unknown>>)
    : [];
  for (const item of rawUpdatedBy) {
    const doi = typeof item.DOI === "string" ? item.DOI : "";
    const type = typeof item.type === "string" ? item.type : "update";
    const label = typeof item.label === "string" ? item.label : type;
    if (!doi || seen.has(doi.toLowerCase())) continue;
    seen.add(doi.toLowerCase());
    const parts = (item.updated as { "date-parts"?: number[][] } | undefined)?.[
      "date-parts"
    ]?.[0];
    const date = parts ? parts.join("-") : undefined;
    list.push({ type, label, doi, date });
  }
  return list;
}

function stripTags(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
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

export function parseIdentifier(input: string): {
  source: "doi" | "arxiv" | "pmid" | "pmcid" | "raw";
  value: string;
} {
  const trimmed = input.trim();
  const doiMatch = trimmed.match(
    /^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)?(10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+)$/i,
  );
  const doiVal = doiMatch?.[1];
  if (doiVal !== undefined) {
    return { source: "doi", value: doiVal };
  }
  const pmcMatch = trimmed.match(
    /^(?:https?:\/\/(?:pmc\.ncbi\.nlm\.nih\.gov\/articles|www\.ncbi\.nlm\.nih\.gov\/pmc\/articles|ncbi\.nlm\.nih\.gov\/pmc\/articles|europepmc\.org\/articles?\/PMC)\/|pmcid[:\s]*)?(PMC\d{4,10})(?:\/.*)?$/i,
  );
  const pmcVal = pmcMatch?.[1];
  if (pmcVal !== undefined) {
    return { source: "pmcid", value: pmcVal.toUpperCase() };
  }
  const arxivUrlMatch = trimmed.match(
    /^https?:\/\/arxiv\.org\/(?:abs|pdf|html)\/(\d{4}\.\d{4,5}(?:v\d+)?)/i,
  );
  const arxivUrlVal = arxivUrlMatch?.[1];
  if (arxivUrlVal !== undefined) {
    return { source: "arxiv", value: arxivUrlVal };
  }
  const arxivIdMatch = trimmed.match(/^(?:arxiv:)?(\d{4}\.\d{4,5}(?:v\d+)?)$/i);
  const arxivIdVal = arxivIdMatch?.[1];
  if (arxivIdVal !== undefined) {
    return { source: "arxiv", value: arxivIdVal };
  }
  const pmidMatch = trimmed.match(
    /^(?:pmid[:\s]*|https?:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/)?(\d{5,9})\/?$/i,
  );
  const pmidVal = pmidMatch?.[1];
  if (pmidVal !== undefined) {
    return { source: "pmid", value: pmidVal };
  }
  return { source: "raw", value: trimmed };
}

async function fetchJsonWithTimeout(
  url: string,
  timeoutMs = 8000,
): Promise<Record<string, unknown> | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent": "PubBug/1 (https://github.com/dnncha/pubbug)",
        Accept: "application/json",
      },
      cache: "no-store",
    });
    if (!res.ok) {
      await res.body?.cancel();
      return null;
    }
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchTextWithTimeout(
  url: string,
  timeoutMs = 8000,
): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent": "PubBug/1 (https://github.com/dnncha/pubbug)",
      },
      cache: "no-store",
    });
    if (!res.ok) {
      await res.body?.cancel();
      return null;
    }
    return await res.text();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function checkRetractedReferences(referencedWorks: string[]): Promise<{
  retracted: RetractedReference[];
  checked: number;
}> {
  const sample = referencedWorks
    .slice(0, 40)
    .map((id) => id.replace("https://openalex.org/", ""))
    .filter(Boolean);
  if (sample.length === 0) {
    return { retracted: [], checked: 0 };
  }
  const filter = `openalex:${sample.join("|")},is_retracted:true`;
  const data = await fetchJsonWithTimeout(
    `https://api.openalex.org/works?filter=${encodeURIComponent(filter)}&select=id,doi,title,publication_year&per-page=40`,
  );
  const results = Array.isArray(data?.results)
    ? (data.results as Array<Record<string, unknown>>)
    : [];
  const retracted: RetractedReference[] = results.map((w) => ({
    openAlexId: String(w.id ?? ""),
    doi:
      typeof w.doi === "string"
        ? w.doi.replace("https://doi.org/", "")
        : undefined,
    title: stripTitleMarkup(String(w.title ?? "")) || "Untitled retracted work",
    year:
      typeof w.publication_year === "number" ? w.publication_year : undefined,
  }));
  return {
    retracted,
    checked: Array.isArray(data?.results) ? sample.length : 0,
  };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function fetchAttempt(
  url: string,
  timeoutMs: number,
  deadline: number,
): Promise<{ body: string | null; note: string }> {
  let note = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) return { body: null, note: "deadline reached" };
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      Math.min(remaining, timeoutMs),
    );
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: {
          "User-Agent": "PubBug/1 (https://github.com/dnncha/pubbug)",
        },
        cache: "no-store",
      });
      if (res.ok) return { body: await res.text(), note: "ok" };
      note = "HTTP " + res.status;
      if (res.status < 500 && res.status !== 429) break;
    } catch {
      note = controller.signal.aborted
        ? "timeout after " + timeoutMs + " ms"
        : "network error";
    } finally {
      clearTimeout(timer);
    }
    if (attempt === 0 && deadline - Date.now() > 600) await sleep(600);
  }
  return { body: null, note };
}

function decodeCodePoint(code: number): string {
  return code <= 0x10ffff ? String.fromCodePoint(code) : " ";
}

function cellSpanAttr(attrs: string, name: "colspan" | "rowspan", max: number): number {
  const m = attrs.match(new RegExp(`\\b${name}\\s*=\\s*["'](\\d+)["']`, "i"));
  const n = m ? Number(m[1]) : 1;
  return Number.isFinite(n) && n >= 1 ? Math.min(max, Math.floor(n)) : 1;
}

function decodeHtmlEntities(s: string): string {
  return s
    .replace(/&nbsp;/g, " ")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => decodeCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => decodeCodePoint(Number(d)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

const TITLE_MATH_EDGE_RE = /<\/?(?:mml:)?math\b[^>]*>/gi;
const TITLE_MATH_ANNOTATION_RE =
  /<((?:mml:)?annotation(?:-xml)?)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
const TITLE_FACE_TAG_RE =
  /<\/?(?:mml:[a-z]+|jats:[a-z-]+|m(?:i|n|o|s|row|text|space|sub|sup|subsup|under|over|underover|frac|sqrt|root|style|error|padded|phantom|fenced|enclose|table|tr|td|multiscripts|prescripts)|none|semantics|i|b|u|em|strong|italic|bold|sub|sup|inf|sc|scp|tt|span|br)(?:\s[^>]*)?\/?>/gi;

export function stripTitleMarkup(title: string): string {
  let text = decodeHtmlEntities(title || "")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
  if (text.includes("<")) {
    text = text.replace(TITLE_MATH_ANNOTATION_RE, "");
    text = text.replace(TITLE_MATH_EDGE_RE, " ");
    text = text.replace(TITLE_FACE_TAG_RE, "");
  }
  return text.replace(/\s+/g, " ").trim();
}

function jatsTableToTabLines(tableXml: string): string {
  const activeRowspans: number[] = [];
  const outRows: string[] = [];
  const trRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  const cellRe = /<(t[dh])\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1>)/gi;

  for (const trMatch of tableXml.matchAll(trRe)) {
    const trInner = trMatch[1] ?? "";
    const rowCells: string[] = [];
    let col = 0;

    const advanceSpans = () => {
      while ((activeRowspans[col] ?? 0) > 0) {
        rowCells[col] = "";
        activeRowspans[col] = (activeRowspans[col] ?? 1) - 1;
        col++;
      }
    };

    for (const cm of trInner.matchAll(cellRe)) {
      advanceSpans();
      const attrs = cm[2] ?? "";
      const inner = cm[3];
      const colspan = cellSpanAttr(attrs, "colspan", 25);
      const rowspan = cellSpanAttr(attrs, "rowspan", 50);
      const text =
        inner === undefined
          ? ""
          : inner
              .replace(/<[^>]+>/g, " ")
              .replace(/[\s\u00a0]+/g, " ")
              .trim();
      for (let k = 0; k < colspan; k++) {
        rowCells[col] = k === 0 ? text : "";
        if (rowspan > 1) {
          activeRowspans[col] = rowspan - 1;
        }
        col++;
      }
    }

    while (col < activeRowspans.length) {
      if ((activeRowspans[col] ?? 0) > 0) {
        rowCells[col] = "";
        activeRowspans[col] = (activeRowspans[col] ?? 1) - 1;
      }
      col++;
    }

    if (rowCells.some((c) => c.length > 0)) {
      outRows.push(rowCells.join("\t"));
    }
  }

  return `\n${outRows.join("\n")}\n`;
}

function jatsFragmentToText(xml: string): string {
  const cleaned = xml
    .replace(/<ref-list[\s\S]*?<\/ref-list>/gi, " ")
    .replace(/<(?:script|style)[\s\S]*?<\/(?:script|style)>/gi, " ")
    .replace(/<table(?=\s|>)[^>]*>[\s\S]*?<\/table>/gi, (m) => jatsTableToTabLines(m))
    .replace(/<t[dh](?=\s|\/|>)([^>]*)\/>/gi, (_, attrs: string) => "\t".repeat(cellSpanAttr(attrs, "colspan", 25)))
    .replace(/<\/t[dh]>/gi, "\t")
    .replace(/<\/(?:tr|p|title|label|caption|sec|abstract)>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  return decodeHtmlEntities(cleaned)
    .replace(/[ \u00a0]+/g, " ")
    .replace(/ ?\t ?/g, "\t")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
}

export function jatsToText(xml: string, pmcid: string): string {
  const article = xml.match(/<article(?:\s[^>]*)?>([\s\S]*?)<\/article>/i)?.[1];
  if (!article || /<html\b/i.test(xml)) return "";
  const id = article.match(
    /<article-id\b[^>]*pub-id-type=["']pmc(?:id)?["'][^>]*>\s*(?:PMC)?(\d+)\s*<\/article-id>/i,
  )?.[1];
  if (!id || "PMC" + id !== pmcid) return "";
  const body = article.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i)?.[1];
  const floats = article.match(/<floats-group\b[^>]*>([\s\S]*?)<\/floats-group>/i)?.[1];
  if (!body && !floats) return "";
  return jatsFragmentToText([body ?? "", floats ?? ""].filter(Boolean).join("\n"));
}

type BiocPassage = {
  text?: string;
  infons?: {
    section_type?: string;
    type?: string;
    xml?: string;
  };
};

export function extractBiocDocumentText(
  doc: { id?: string | number; passages?: BiocPassage[] } | undefined,
  pmcid: string,
): { text: string; hasTablePassages: boolean; hasTabDelimitedTables: boolean } {
  if (
    !doc ||
    (doc.id !== pmcid && String(doc.id) !== pmcid.slice(3)) ||
    !Array.isArray(doc.passages)
  ) {
    return { text: "", hasTablePassages: false, hasTabDelimitedTables: false };
  }
  let hasTablePassages = false;
  const chunks: string[] = [];
  for (const p of doc.passages) {
    const sec = p.infons?.section_type ?? "";
    if (sec === "REF" || sec === "REFERENCES") continue;
    const isTable =
      sec === "TABLE" ||
      (p.infons?.type ?? "").toLowerCase() === "table";
    if (isTable) hasTablePassages = true;
    const rawXml = p.infons?.xml;
    if (isTable && typeof rawXml === "string" && /<tr\b/i.test(rawXml)) {
      const converted = jatsFragmentToText(rawXml);
      if (converted) {
        chunks.push(converted);
        continue;
      }
    }
    if (p.text) chunks.push(p.text);
  }
  const text = chunks.join("\n");
  const hasTabDelimitedTables = /\t[^\n]*\t/.test(text);
  return { text, hasTablePassages, hasTabDelimitedTables };
}

async function fetchPmcFullText(
  pmcid: string,
  deadline: number,
): Promise<{ text: string; source: string; notes: string[] }> {
  const bioc = await fetchAttempt(
    "https://www.ncbi.nlm.nih.gov/research/bionlp/RESTful/pmcoa.cgi/BioC_json/" +
      pmcid +
      "/unicode",
    4500,
    deadline,
  );
  const notes: string[] = [];
  let biocFallbackText = "";
  if (bioc.body) {
    try {
      const doc = JSON.parse(bioc.body)?.[0]?.documents?.[0];
      const extracted = extractBiocDocumentText(doc, pmcid);
      const needsJatsForTables =
        !extracted.hasTabDelimitedTables &&
        (extracted.hasTablePassages || /\bTable\s+\d+\b/i.test(extracted.text));
      if (extracted.text.length > 2000 && !needsJatsForTables) {
        return {
          text: extracted.text,
          source: "PMC BioC full text (" + pmcid + ")",
          notes,
        };
      }
      if (extracted.text.length > 2000) {
        biocFallbackText = extracted.text;
        notes.push("BioC: prose loaded without tab-delimited tables; checking JATS XML for structured tables");
      } else {
        notes.push(
          "BioC: " +
            (extracted.text
              ? "only " + extracted.text.length + " chars"
              : "no document for " + pmcid),
        );
      }
    } catch {
      notes.push("BioC: not JSON (paper probably outside the PMC OA subset)");
    }
  } else notes.push("BioC: " + bioc.note);

  const xmlSources: [string, string, number][] = [
    [
      "NCBI efetch",
      "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pmc&retmode=xml&tool=pubbug&email=hello@pubbug.org&id=" +
        pmcid,
      4500,
    ],
    [
      "Europe PMC",
      "https://www.ebi.ac.uk/europepmc/webservices/rest/" +
        encodeURIComponent(pmcid) +
        "/fullTextXML",
      12000,
    ],
  ];
  for (const [label, url, timeoutMs] of xmlSources) {
    const res = await fetchAttempt(url, timeoutMs, deadline);
    if (!res.body) {
      notes.push(label + ": " + res.note);
      continue;
    }
    const text = jatsToText(res.body, pmcid);
    if (text)
      return { text, source: label + " full text (" + pmcid + ")", notes };
    notes.push(label + ": no matching article body");
  }
  if (biocFallbackText) {
    return {
      text: biocFallbackText,
      source: "PMC BioC full text (" + pmcid + ")",
      notes,
    };
  }
  return { text: "", source: "", notes };
}

async function resolvePmcidFallback(
  doi: string,
  pmid: string | undefined,
): Promise<string | undefined> {
  const queries: string[] = [];
  if (doi && !doi.startsWith("PMID:"))
    queries.push(
      "https://pmc.ncbi.nlm.nih.gov/tools/idconv/api/v1/articles/?format=json&tool=pubbug&email=hello@pubbug.org&ids=" +
        encodeURIComponent(doi),
    );
  if (pmid)
    queries.push(
      "https://pmc.ncbi.nlm.nih.gov/tools/idconv/api/v1/articles/?format=json&tool=pubbug&email=hello@pubbug.org&ids=" +
        pmid,
    );
  for (const url of queries) {
    const data = (await fetchJsonWithTimeout(url, 2500)) as {
      records?: { pmcid?: string }[];
    } | null;
    const id = data?.records?.[0]?.pmcid;
    if (typeof id === "string" && /^PMC\d+$/i.test(id)) return id.toUpperCase();
  }
  const q =
    doi && !doi.startsWith("PMID:")
      ? 'DOI:"' + doi + '"'
      : pmid
        ? "EXT_ID:" + pmid + " AND SRC:MED"
        : "";
  if (q) {
    const data = (await fetchJsonWithTimeout(
      "https://www.ebi.ac.uk/europepmc/webservices/rest/search?format=json&resultType=lite&query=" +
        encodeURIComponent(q),
      2500,
    )) as {
      resultList?: { result?: { pmcid?: string; doi?: string; id?: string }[] };
    } | null;
    const id = data?.resultList?.result?.find((item) =>
      doi ? item.doi?.toLowerCase() === doi.toLowerCase() : item.id === pmid,
    )?.pmcid;
    if (typeof id === "string" && /^PMC\d+$/i.test(id)) return id.toUpperCase();
  }
  return undefined;
}

async function resolveArxiv(arxivId: string): Promise<ResolvedPaper> {
  const doi = `10.48550/arXiv.${arxivId.replace(/v\d+$/i, "")}`;
  const [atomXml, htmlDoc, oa] = await Promise.all([
    fetchTextWithTimeout(
      `https://export.arxiv.org/api/query?id_list=${encodeURIComponent(arxivId)}`,
    ),
    fetchTextWithTimeout(
      `https://arxiv.org/html/${encodeURIComponent(arxivId)}`,
      7000,
    ),
    fetchJsonWithTimeout(
      `https://api.openalex.org/works/https://doi.org/${encodeURIComponent(doi)}`,
    ),
  ]);
  const entryMatch = atomXml?.match(/<entry>([\s\S]*?)<\/entry>/i);
  const entry = entryMatch?.[1] ?? "";
  const title = stripTags(
    entry.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? `arXiv:${arxivId}`,
  );
  const abstract = stripTags(
    entry.match(/<summary>([\s\S]*?)<\/summary>/i)?.[1] ?? "",
  );
  const published = entry.match(/<published>(\d{4})/i)?.[1];
  const authors = [...entry.matchAll(/<name>([\s\S]*?)<\/name>/gi)].map((m) =>
    stripTags(m[1] ?? ""),
  );

  let fullTextExcerpt = abstract;
  let fullTextSource = "arXiv Atom Abstract";
  let fullTextTruncated = false;
  let fullTextOriginalLength: number | undefined;
  let fullTextFallbackReason: string | undefined;
  if (htmlDoc && htmlDoc.length > 2000 && !htmlDoc.includes("No HTML for")) {
    const cleaned = stripTags(htmlDoc);
    if (cleaned.length > abstract.length) {
      const sliced = truncatePreservingTables(cleaned, MAX_SCAN_CHARS);
      fullTextTruncated = sliced.truncated;
      fullTextOriginalLength = sliced.originalLength;
      fullTextExcerpt = sliced.text;
      fullTextSource = "arXiv HTML full text";
    }
  } else {
    fullTextFallbackReason =
      "arXiv HTML full text was unavailable or timed out; only the abstract was scanned.";
  }

  const refs = Array.isArray(oa?.referenced_works)
    ? (oa.referenced_works as string[])
    : [];
  const { retracted, checked } = await checkRetractedReferences(refs);

  return {
    source: "arxiv",
    identifier: arxivId,
    title,
    authors: authors.length > 0 ? authors : ["Unknown authors"],
    journal: "arXiv Preprint",
    publishedYear: published
      ? parseInt(published, 10)
      : new Date().getFullYear(),
    doi,
    arxivId,
    openAccessUrl: `https://arxiv.org/abs/${arxivId}`,
    abstract,
    fullTextExcerpt,
    fullTextSource,
    fullTextTruncated,
    fullTextOriginalLength,
    fullTextFallbackReason,
    citedByCount:
      typeof oa?.cited_by_count === "number" ? oa.cited_by_count : 0,
    isRetracted: Boolean(oa?.is_retracted),
    updates: [],
    retractedReferences: retracted,
    totalReferencesChecked: checked,
  };
}

async function resolveDoiOrPmid(
  source: "doi" | "pmid" | "pmcid",
  value: string,
): Promise<ResolvedPaper> {
  const oaUrl =
    source === "doi"
      ? `https://api.openalex.org/works/https://doi.org/${encodeURIComponent(value)}`
      : source === "pmcid"
        ? `https://api.openalex.org/works/pmcid:${encodeURIComponent(value)}`
        : `https://api.openalex.org/works/pmid:${encodeURIComponent(value)}`;
  const deadline = Date.now() + 47000;
  const oaPromise = fetchJsonWithTimeout(oaUrl);
  const crDirectPromise =
    source === "doi"
      ? fetchJsonWithTimeout(
          `https://api.crossref.org/works/${encodeURIComponent(value)}`,
        )
      : Promise.resolve(null);

  const oa = await oaPromise;

  const refs = Array.isArray(oa?.referenced_works)
    ? (oa.referenced_works as string[])
    : [];
  const retractedPromise = checkRetractedReferences(refs);

  let doi = source === "doi" ? value : "";
  if (!doi && typeof oa?.doi === "string") {
    doi = oa.doi.replace("https://doi.org/", "");
  }

  const crPromise =
    source === "doi"
      ? crDirectPromise
      : doi
        ? fetchJsonWithTimeout(
            `https://api.crossref.org/works/${encodeURIComponent(doi)}`,
          )
        : Promise.resolve(null);

  const ids = oa?.ids as { pmcid?: string; pmid?: string } | undefined;
  const pmidDigits =
    (source === "pmid" ? value : undefined) ||
    ids?.pmid?.match(/(\d{5,9})\/?$/)?.[1];
  const digits = ids?.pmcid?.match(/(?:^|\/)(?:PMC)?(\d+)\/?$/i)?.[1];
  let pmcid =
    source === "pmcid" ? value : digits ? "PMC" + digits : undefined;

  if (!pmcid) {
    pmcid = await resolvePmcidFallback(doi, pmidDigits);
  }

  const pmcPromise = pmcid
    ? fetchPmcFullText(pmcid, deadline)
    : Promise.resolve(null);

  const [cr, pmc, { retracted, checked }] = await Promise.all([
    crPromise,
    pmcPromise,
    retractedPromise,
  ]);
  const crMsg =
    (cr?.message as Record<string, unknown> | undefined) ?? undefined;

  const crTitle = Array.isArray(crMsg?.title)
    ? stripTitleMarkup(String(crMsg.title[0] ?? ""))
    : "";
  const oaTitle =
    typeof oa?.title === "string" ? stripTitleMarkup(oa.title) : "";
  const title = oaTitle || crTitle || `${source.toUpperCase()}: ${value}`;

  const oaAuthors = Array.isArray(oa?.authorships)
    ? (oa.authorships as Array<{ author?: { display_name?: string } }>)
        .map((a) => a.author?.display_name ?? "")
        .filter(Boolean)
    : [];
  const crAuthors = Array.isArray(crMsg?.author)
    ? (crMsg.author as Array<{ given?: string; family?: string }>)
        .map((a) => [a.given, a.family].filter(Boolean).join(" ").trim())
        .filter(Boolean)
    : [];
  const authors =
    oaAuthors.length > 0
      ? oaAuthors
      : crAuthors.length > 0
        ? crAuthors
        : ["Unknown authors"];

  const primaryLoc = oa?.primary_location as
    | { source?: { display_name?: string } }
    | undefined;
  const crJournal = Array.isArray(crMsg?.["container-title"])
    ? String(crMsg["container-title"][0] ?? "")
    : "";
  const journal =
    primaryLoc?.source?.display_name || crJournal || "Published Literature";

  const publishedYear =
    (typeof oa?.publication_year === "number" && oa.publication_year) ||
    new Date().getFullYear();

  const oaAbstract = reconstructAbstract(
    oa?.abstract_inverted_index as Record<string, number[]> | undefined,
  );
  const crAbstract =
    typeof crMsg?.abstract === "string" ? stripTags(crMsg.abstract) : "";
  const abstract = oaAbstract || crAbstract || "";

  let fullTextExcerpt = abstract;
  let fullTextSource = abstract
    ? "OpenAlex / Crossref Abstract"
    : "Metadata Only";
  let fullTextTruncated = false;
  let fullTextOriginalLength: number | undefined;
  let fullTextFallbackReason: string | undefined;

  if (pmcid && pmc) {
    if (pmc.text) {
      const sliced = truncatePreservingTables(pmc.text, MAX_SCAN_CHARS);
      fullTextTruncated = sliced.truncated;
      fullTextOriginalLength = sliced.originalLength;
      fullTextExcerpt = sliced.text;
      fullTextSource = pmc.source;
    } else {
      fullTextFallbackReason =
        "PMC full-text retrieval failed for " +
        pmcid +
        " (" +
        pmc.notes.join("; ") +
        (abstract
          ? "). Only the abstract was scanned."
          : "). No abstract or full text was available.");
    }
  } else if (abstract) {
    fullTextFallbackReason =
      "No open-access PMC full text was found for this paper; only the abstract was scanned. Paste tables or results text above for full coverage.";
  }

  const updates = extractCrossrefUpdates(crMsg);
  const openAccessUrl = pmcid
    ? `https://pmc.ncbi.nlm.nih.gov/articles/${pmcid}/`
    : ((oa?.open_access as { oa_url?: string } | undefined)?.oa_url ??
      undefined);
  const isRetracted =
    Boolean(oa?.is_retracted) ||
    updates.some((u) => /retract/i.test(u.type) || /retract/i.test(u.label));

  return {
    source,
    identifier: value,
    title,
    authors,
    journal,
    publishedYear,
    doi: doi || (source === "pmcid" ? value : "PMID:" + value),
    pmid: pmidDigits,
    pmcid,
    openAccessUrl,
    abstract,
    fullTextExcerpt,
    fullTextSource,
    fullTextTruncated,
    fullTextOriginalLength,
    fullTextFallbackReason,
    citedByCount:
      typeof oa?.cited_by_count === "number" ? oa.cited_by_count : 0,
    isRetracted,
    updates,
    retractedReferences: retracted,
    totalReferencesChecked: checked,
  };
}

export async function lookupPaperMetadata(identifier: string) {
  const parsed = parseIdentifier(identifier);
  if (
    parsed.source !== "doi" &&
    parsed.source !== "pmid" &&
    parsed.source !== "pmcid"
  ) {
    return undefined;
  }
  const oaUrl =
    parsed.source === "doi"
      ? `https://api.openalex.org/works/https://doi.org/${encodeURIComponent(parsed.value)}`
      : parsed.source === "pmcid"
        ? `https://api.openalex.org/works/pmcid:${encodeURIComponent(parsed.value)}`
        : `https://api.openalex.org/works/pmid:${encodeURIComponent(parsed.value)}`;
  const oa = await fetchJsonWithTimeout(oaUrl, 3000);
  if (!oa) return undefined;
  const ids = oa.ids as { pmcid?: string; pmid?: string } | undefined;
  const pmid =
    (parsed.source === "pmid" ? parsed.value : undefined) ||
    ids?.pmid?.match(/(\d{5,9})\/?$/)?.[1];
  const pmcDigits = ids?.pmcid?.match(/(?:^|\/)(?:PMC)?(\d+)\/?$/i)?.[1];
  const pmcid =
    parsed.source === "pmcid"
      ? parsed.value
      : pmcDigits
        ? "PMC" + pmcDigits
        : undefined;
  const primaryLoc = oa.primary_location as
    | { source?: { display_name?: string } }
    | undefined;
  const paperTitle =
    typeof oa.title === "string"
      ? stripTitleMarkup(oa.title).slice(0, 300) || undefined
      : undefined;
  const journal =
    typeof primaryLoc?.source?.display_name === "string"
      ? primaryLoc.source.display_name.slice(0, 140)
      : undefined;
  const year =
    typeof oa.publication_year === "number" ? oa.publication_year : undefined;
  const source = pmcid
    ? `https://pmc.ncbi.nlm.nih.gov/articles/${pmcid}/`
    : parsed.source === "pmid"
      ? `https://pubmed.ncbi.nlm.nih.gov/${parsed.value}/`
      : `https://doi.org/${parsed.value}`;
  if (!paperTitle && !journal && !pmid && !pmcid) return undefined;
  return { paperTitle, journal, year, source, pmid, pmcid };
}

export async function resolvePaperInput(
  input: string,
  extraText?: string,
): Promise<ResolvedPaper> {
  const parsed = parseIdentifier(input);
  let resolved: ResolvedPaper;
  if (parsed.source === "arxiv") {
    resolved = await resolveArxiv(parsed.value);
  } else if (
    parsed.source === "doi" ||
    parsed.source === "pmid" ||
    parsed.source === "pmcid"
  ) {
    resolved = await resolveDoiOrPmid(parsed.source, parsed.value);
  } else {
    resolved = {
      source: "raw",
      identifier: "raw-manuscript-excerpt",
      title: "Pasted Manuscript / Results Excerpt",
      authors: ["Submitted Excerpt"],
      journal: "Direct Text Audit",
      publishedYear: new Date().getFullYear(),
      doi: "unassigned-excerpt",
      abstract: parsed.value.slice(0, 600),
      fullTextExcerpt: parsed.value,
      fullTextSource: "User-Supplied Text",
      citedByCount: 0,
      isRetracted: false,
      updates: [],
      retractedReferences: [],
      totalReferencesChecked: 0,
    };
  }

  if (extraText && extraText.trim().length > 0) {
    resolved = {
      ...resolved,
      fullTextExcerpt: `${resolved.fullTextExcerpt}\n\n${extraText.trim()}`,
      fullTextSource: `${resolved.fullTextSource} + User Excerpt`,
    };
  }

  return resolved;
}

export interface PubPeerSummary {
  url: string;
  totalComments: number | null;
  checked: boolean;
}

export interface PaperDossierMeta {
  doi: string;
  pmid?: string | undefined;
  pmcid?: string | undefined;
  title: string;
  authors: string[];
  journal: string;
  year?: number | undefined;
  abstract: string;
  citedByCount: number;
  isRetracted: boolean;
  updates: CrossrefUpdate[];
  openAccessUrl?: string | undefined;
  sourceUrl: string;
  referencedDois: string[];
  pubpeerUrl: string;
  pubpeer?: PubPeerSummary | undefined;
}

export function pubpeerSearchUrl(doi: string): string {
  return `https://pubpeer.com/search?q=${encodeURIComponent(doi)}`;
}

export interface FetchPaperDossierOptions {
  includePubPeer?: boolean | undefined;
  pubPeerTimeoutMs?: number | undefined;
}

const DEFAULT_PUBPEER_TIMEOUT_MS = 600;

export async function fetchPubPeerSummary(
  doi: string,
  timeoutMs = DEFAULT_PUBPEER_TIMEOUT_MS,
): Promise<PubPeerSummary> {
  const url = pubpeerSearchUrl(doi);
  if (!doi || !doi.startsWith("10.")) {
    return { url, totalComments: null, checked: false };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch("https://pubpeer.com/v3/publications?devkey=pubbug", {
      method: "POST",
      signal: controller.signal,
      headers: {
        "User-Agent": "PubBug/1 (https://github.com/dnncha/pubbug)",
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ dois: [doi] }),
      cache: "no-store",
    });
    if (!res.ok) {
      return { url, totalComments: null, checked: false };
    }
    const data = (await res.json()) as {
      feedbacks?: Array<{ total_comments?: unknown; url?: unknown }>;
    };
    if (!Array.isArray(data.feedbacks)) {
      return { url, totalComments: null, checked: false };
    }
    const first = data.feedbacks[0];
    if (!first) {
      return { url, totalComments: 0, checked: true };
    }
    const totalComments =
      typeof first.total_comments === "number" &&
      Number.isFinite(first.total_comments)
        ? Math.max(0, Math.trunc(first.total_comments))
        : null;
    const resolvedUrl =
      typeof first.url === "string" && /^https?:\/\//i.test(first.url)
        ? first.url
        : url;
    return {
      url: resolvedUrl,
      totalComments,
      checked: totalComments !== null,
    };
  } catch {
    return { url, totalComments: null, checked: false };
  } finally {
    clearTimeout(timer);
  }
}

const DOSSIER_CACHE_TTL_MS = 30 * 60 * 1000;
const DOSSIER_NEGATIVE_TTL_MS = 2 * 60 * 1000;
export const DOSSIER_CACHE_MAX = 200;

type DossierCacheEntry = {
  value: PaperDossierMeta | null;
  expiresAt: number;
};

const dossierCache = getProcessMap<string, DossierCacheEntry>("paper-fetch:dossierCache");
const dossierInFlight = getProcessMap<string, Promise<PaperDossierMeta | null>>("paper-fetch:dossierInFlight");

function readDossierCache(key: string): {
  hit: boolean;
  value: PaperDossierMeta | null;
} {
  const entry = dossierCache.get(key);
  if (!entry) return { hit: false, value: null };
  if (entry.expiresAt <= Date.now()) {
    dossierCache.delete(key);
    return { hit: false, value: null };
  }
  dossierCache.delete(key);
  dossierCache.set(key, entry);
  return { hit: true, value: entry.value };
}

function writeDossierCache(key: string, value: PaperDossierMeta | null): void {
  const now = Date.now();
  if (dossierCache.size >= DOSSIER_CACHE_MAX) {
    for (const [k, entry] of dossierCache.entries()) {
      if (entry.expiresAt <= now) dossierCache.delete(k);
    }
    while (dossierCache.size >= DOSSIER_CACHE_MAX) {
      const oldest = dossierCache.keys().next().value;
      if (oldest === undefined) break;
      dossierCache.delete(oldest);
    }
  }
  const ttl = value !== null ? DOSSIER_CACHE_TTL_MS : DOSSIER_NEGATIVE_TTL_MS;
  dossierCache.set(key, { value, expiresAt: now + ttl });
}

async function fetchPaperDossierUncached(
  parsed: ReturnType<typeof parseIdentifier>,
  options?: FetchPaperDossierOptions,
): Promise<PaperDossierMeta | null> {
  if (parsed.source === "raw") return null;
  const includePubPeer = options?.includePubPeer ?? true;
  const pubPeerTimeoutMs =
    options?.pubPeerTimeoutMs ?? DEFAULT_PUBPEER_TIMEOUT_MS;
  if (parsed.source === "arxiv") {
    const arxivDoi = `10.48550/arXiv.${parsed.value.replace(/v\d+$/i, "")}`;
    const [atomXml, oa, pubpeer] = await Promise.all([
      fetchTextWithTimeout(
        `https://export.arxiv.org/api/query?id_list=${encodeURIComponent(parsed.value)}`,
        4500,
      ),
      fetchJsonWithTimeout(
        `https://api.openalex.org/works/https://doi.org/${encodeURIComponent(arxivDoi)}`,
        4500,
      ),
      includePubPeer
        ? fetchPubPeerSummary(arxivDoi, pubPeerTimeoutMs)
        : Promise.resolve({
            url: pubpeerSearchUrl(arxivDoi),
            totalComments: null,
            checked: false,
          }),
    ]);
    const entry = atomXml?.match(/<entry>([\s\S]*?)<\/entry>/i)?.[1] ?? "";
    const title = stripTags(
      entry.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ??
        (typeof oa?.title === "string" ? oa.title : `arXiv:${parsed.value}`),
    );
    const abstract = stripTags(
      entry.match(/<summary>([\s\S]*?)<\/summary>/i)?.[1] ?? "",
    );
    const authors = [...entry.matchAll(/<name>([\s\S]*?)<\/name>/gi)].map((m) =>
      stripTags(m[1] ?? ""),
    );
    const yearMatch = entry.match(/<published>(\d{4})/i)?.[1];
    return {
      doi: arxivDoi,
      title,
      authors,
      journal: "arXiv Preprint",
      year: yearMatch
        ? parseInt(yearMatch, 10)
        : typeof oa?.publication_year === "number"
          ? oa.publication_year
          : undefined,
      abstract,
      citedByCount:
        typeof oa?.cited_by_count === "number" ? oa.cited_by_count : 0,
      isRetracted: Boolean(oa?.is_retracted),
      updates: [],
      openAccessUrl: `https://arxiv.org/abs/${parsed.value}`,
      sourceUrl: `https://arxiv.org/abs/${parsed.value}`,
      referencedDois: [],
      pubpeerUrl: pubpeer.url,
      pubpeer,
    };
  }
  const oaUrl =
    parsed.source === "doi"
      ? `https://api.openalex.org/works/https://doi.org/${encodeURIComponent(parsed.value)}`
      : parsed.source === "pmcid"
        ? `https://api.openalex.org/works/pmcid:${encodeURIComponent(parsed.value)}`
        : `https://api.openalex.org/works/pmid:${encodeURIComponent(parsed.value)}`;
  const [oa, crDirect, pubpeerDirect] = await Promise.all([
    fetchJsonWithTimeout(oaUrl, 4500),
    parsed.source === "doi"
      ? fetchJsonWithTimeout(
          `https://api.crossref.org/works/${encodeURIComponent(parsed.value)}`,
          4500,
        )
      : Promise.resolve(null),
    includePubPeer && parsed.source === "doi"
      ? fetchPubPeerSummary(parsed.value, pubPeerTimeoutMs)
      : Promise.resolve(null),
  ]);
  const doi =
    parsed.source === "doi"
      ? parsed.value
      : typeof oa?.doi === "string"
        ? oa.doi.replace("https://doi.org/", "")
        : parsed.source === "pmcid"
          ? parsed.value
          : "PMID:" + parsed.value;
  const [cr, pubpeer] = await Promise.all([
    crDirect !== null
      ? Promise.resolve(crDirect)
      : doi.startsWith("10.")
        ? fetchJsonWithTimeout(
            `https://api.crossref.org/works/${encodeURIComponent(doi)}`,
            4000,
          )
        : Promise.resolve(null),
    pubpeerDirect !== null
      ? Promise.resolve(pubpeerDirect)
      : includePubPeer
        ? fetchPubPeerSummary(doi, pubPeerTimeoutMs)
        : Promise.resolve({
            url: pubpeerSearchUrl(doi),
            totalComments: null,
            checked: false,
          }),
  ]);
  const crMsg =
    (cr?.message as Record<string, unknown> | undefined) ?? undefined;
  if (!oa && !crMsg) return null;
  const crTitle = Array.isArray(crMsg?.title)
    ? stripTitleMarkup(String(crMsg.title[0] ?? ""))
    : "";
  const oaTitle =
    typeof oa?.title === "string" ? stripTitleMarkup(oa.title) : "";
  const title = oaTitle || crTitle || doi;
  const oaAuthors = Array.isArray(oa?.authorships)
    ? (oa.authorships as Array<{ author?: { display_name?: string } }>)
        .map((a) => a.author?.display_name ?? "")
        .filter(Boolean)
    : [];
  const crAuthors = Array.isArray(crMsg?.author)
    ? (crMsg.author as Array<{ given?: string; family?: string }>)
        .map((a) => [a.given, a.family].filter(Boolean).join(" ").trim())
        .filter(Boolean)
    : [];
  const authors = oaAuthors.length > 0 ? oaAuthors : crAuthors;
  const primaryLoc = oa?.primary_location as
    | { source?: { display_name?: string } }
    | undefined;
  const crJournal = Array.isArray(crMsg?.["container-title"])
    ? String(crMsg["container-title"][0] ?? "")
    : "";
  const journal = primaryLoc?.source?.display_name || crJournal || "";
  const year =
    typeof oa?.publication_year === "number"
      ? oa.publication_year
      : ((crMsg?.issued as { "date-parts"?: number[][] } | undefined)?.[
          "date-parts"
        ]?.[0]?.[0] ?? undefined);
  const abstract =
    reconstructAbstract(
      oa?.abstract_inverted_index as Record<string, number[]> | undefined,
    ) || (typeof crMsg?.abstract === "string" ? stripTags(crMsg.abstract) : "");
  const ids = oa?.ids as { pmcid?: string; pmid?: string } | undefined;
  const pmid =
    (parsed.source === "pmid" ? parsed.value : undefined) ||
    ids?.pmid?.match(/(\d{5,9})\/?$/)?.[1];
  const pmcDigits = ids?.pmcid?.match(/(?:^|\/)(?:PMC)?(\d+)\/?$/i)?.[1];
  const pmcid =
    parsed.source === "pmcid"
      ? parsed.value
      : pmcDigits
        ? "PMC" + pmcDigits
        : undefined;
  const updates = extractCrossrefUpdates(crMsg);
  const isRetracted =
    Boolean(oa?.is_retracted) ||
    updates.some((u) => /retract/i.test(u.type) || /retract/i.test(u.label));
  const openAccessUrl = pmcid
    ? `https://pmc.ncbi.nlm.nih.gov/articles/${pmcid}/`
    : ((oa?.open_access as { oa_url?: string } | undefined)?.oa_url ??
      undefined);
  const sourceUrl = pmcid
    ? `https://pmc.ncbi.nlm.nih.gov/articles/${pmcid}/`
    : doi.startsWith("PMID:")
      ? `https://pubmed.ncbi.nlm.nih.gov/${doi.slice(5)}/`
      : `https://doi.org/${doi}`;
  const referencedDois = Array.isArray(crMsg?.reference)
    ? (crMsg.reference as Array<{ DOI?: string }>)
        .map((r) => (typeof r.DOI === "string" ? r.DOI.trim() : ""))
        .filter((x) => /^10\.\d{4,9}\//.test(x))
        .slice(0, 100)
    : [];
  return {
    doi,
    pmid,
    pmcid,
    title,
    authors,
    journal,
    year,
    abstract,
    citedByCount:
      typeof oa?.cited_by_count === "number" ? oa.cited_by_count : 0,
    isRetracted,
    updates,
    openAccessUrl,
    sourceUrl,
    referencedDois,
    pubpeerUrl: pubpeer.url,
    pubpeer,
  };
}

export async function fetchPaperDossier(
  identifier: string,
  options?: FetchPaperDossierOptions,
): Promise<PaperDossierMeta | null> {
  if (process.env.PUBBUG_LIVE === "0") return null;
  const parsed = parseIdentifier(identifier);
  if (parsed.source === "raw") return null;
  const includePubPeer = options?.includePubPeer ?? true;
  const baseKey = `${parsed.source}:${parsed.value.toLowerCase()}`;
  const fullKey = `${baseKey}:full`;
  const fullCached = readDossierCache(fullKey);
  if (fullCached.hit) return fullCached.value;
  const cacheKey = includePubPeer ? fullKey : `${baseKey}:no-pubpeer`;
  if (!includePubPeer) {
    const slimCached = readDossierCache(cacheKey);
    if (slimCached.hit) return slimCached.value;
  }
  const pending = dossierInFlight.get(cacheKey);
  if (pending) return pending;
  const promise = fetchPaperDossierUncached(parsed, options)
    .then((result) => {
      writeDossierCache(cacheKey, result);
      return result;
    })
    .finally(() => {
      dossierInFlight.delete(cacheKey);
    });
  dossierInFlight.set(cacheKey, promise);
  return promise;
}
