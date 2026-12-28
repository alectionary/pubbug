import { runByokStream, type ByokProvider } from "@/lib/byok";
import type { LogicFinding } from "@/lib/forensics/logic-checks";
import {
  CLI_PROVIDERS,
  PROVIDER_NAMES,
  type CliProvider,
} from "@/lib/studio-constants";
import type { inspect as inspectFn } from "../notebook/check";
import { readPages } from "../notebook/read-pages";
import type { Source } from "@/lib/author-review";

export const accepted =
  ".pdf,.docx,.txt,.md,.qmd,.rmd,.tex,.xml,.csv,.tsv,.xlsx,.r,.py,.ipynb,.bib,.ris,.json,.jl,.do,.sas,.inp,.out";

function decodeXmlEntities(raw: string): string {
  return raw.replace(
    /&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g,
    (match, entity: string) => {
      if (entity === "amp") return "&";
      if (entity === "lt") return "<";
      if (entity === "gt") return ">";
      if (entity === "quot") return '"';
      if (entity === "apos") return "'";
      if (entity.startsWith("#x") || entity.startsWith("#X")) {
        const code = Number.parseInt(entity.slice(2), 16);
        return Number.isFinite(code) ? String.fromCodePoint(code) : match;
      }
      if (entity.startsWith("#")) {
        const code = Number.parseInt(entity.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : match;
      }
      return match;
    },
  );
}

export function extractDocxXmlText(xml: string): string {
  const tokens = xml.match(/<[^>]+>|[^<]+/g) ?? [];
  const blocks: string[] = [];
  let tblDepth = 0;
  let tcDepth = 0;
  let delDepth = 0;
  let inP = false;
  let inT = false;
  let inDelText = false;
  let inInstrText = false;
  let currentParagraph = "";
  let cellParagraphs: string[] = [];
  let currentRow: string[] = [];

  for (const token of tokens) {
    if (token.startsWith("<")) {
      if (token.startsWith("<?") || token.startsWith("<!")) continue;
      const closing = token.startsWith("</");
      const selfClosing = token.endsWith("/>");
      const nameMatch = /^<\/?\s*(?:[A-Za-z0-9_-]+:)?([A-Za-z0-9_-]+)/.exec(
        token,
      );
      const local = nameMatch?.[1]?.toLowerCase() ?? "";

      if (local === "del") {
        if (!closing && !selfClosing) {
          delDepth += 1;
        } else if (closing && delDepth > 0) {
          delDepth -= 1;
        }
        continue;
      }

      if (local === "deltext") {
        if (!closing && !selfClosing) {
          inDelText = true;
        } else if (closing) {
          inDelText = false;
        }
        continue;
      }

      if (local === "instrtext") {
        if (!closing && !selfClosing) {
          inInstrText = true;
        } else if (closing) {
          inInstrText = false;
        }
        continue;
      }

      if (local === "tbl") {
        if (!closing && !selfClosing) {
          tblDepth += 1;
        } else if (closing && tblDepth > 0) {
          tblDepth -= 1;
        }
        continue;
      }

      if (local === "tr" && tblDepth > 0) {
        if (!closing && !selfClosing) {
          currentRow = [];
        } else if (closing) {
          if (currentRow.some((cell) => cell.length > 0)) {
            blocks.push(currentRow.join("\t"));
          }
          currentRow = [];
        }
        continue;
      }

      if (local === "tc" && tblDepth > 0) {
        if (!closing && !selfClosing) {
          tcDepth += 1;
          if (tcDepth === 1) cellParagraphs = [];
        } else if (closing && tcDepth > 0) {
          tcDepth -= 1;
          if (tcDepth === 0) {
            currentRow.push(
              cellParagraphs
                .map((p) => p.replace(/\s+/g, " ").trim())
                .filter(Boolean)
                .join(" "),
            );
            cellParagraphs = [];
          }
        }
        continue;
      }

      if (local === "p") {
        if (!closing && !selfClosing) {
          inP = true;
          currentParagraph = "";
        } else if (closing && inP) {
          inP = false;
          inT = false;
          if (tcDepth > 0) {
            cellParagraphs.push(currentParagraph);
          } else {
            blocks.push(currentParagraph);
          }
          currentParagraph = "";
        }
        continue;
      }

      if (local === "t") {
        if (!closing && !selfClosing) {
          inT = true;
        } else if (closing) {
          inT = false;
        }
        continue;
      }

      if (local === "tab" && inP && delDepth === 0 && !inDelText && !inInstrText) {
        currentParagraph += tcDepth > 0 ? " " : "\t";
        continue;
      }

      if (
        (local === "br" || local === "cr") &&
        inP &&
        delDepth === 0 &&
        !inDelText &&
        !inInstrText
      ) {
        currentParagraph += tcDepth > 0 ? " " : "\n";
        continue;
      }
    } else if (inP && inT && delDepth === 0 && !inDelText && !inInstrText) {
      currentParagraph += decodeXmlEntities(token);
    }
  }

  return blocks.join("\n");
}

export async function read(
  file: File,
  progress: (s: string) => void,
): Promise<Source> {
  const name = file.name;
  const ext = name.slice(name.lastIndexOf(".")).toLowerCase();
  if (!accepted.split(",").includes(ext) || file.size > 30000000)
    throw Error("Choose a supported file under 30 MB.");
  let text = "",
    coverage = "Plain text";
  if (ext === ".pdf") {
    const pages = await readPages(file, progress);
    text = pages.map((p, n) => "[Page " + (n + 1) + "]\n" + p).join("\n");
    coverage =
      pages.filter(Boolean).length +
      " of " +
      pages.length +
      " pages with text. Images excluded.";
  } else if (ext === ".xlsx") {
    const { parseXlsx } = await import("@/lib/forensics/spreadsheet");
    const sheets = await parseXlsx(new Uint8Array(await file.arrayBuffer()));
    text = sheets
      .map((s) => s.name + "\n" + s.rows.map((r) => r.join("\t")).join("\n"))
      .join("\n\n");
    coverage =
      sheets.length +
      " sheets · extracted values only. Check the preview for missing cells.";
  } else if (ext === ".docx") {
    const { unzipSync } = await import("fflate");
    const bytes = unzipSync(new Uint8Array(await file.arrayBuffer()), {
      filter: (f) =>
        f.name === "word/document.xml" && f.originalSize < 50000000,
    })["word/document.xml"];
    if (!bytes)
      throw Error("Could not read the Word document. Export as text or PDF.");
    text = extractDocxXmlText(new TextDecoder().decode(bytes));
    coverage =
      "Word body text and tab-delimited tables extracted. Check equations, footnotes, and tracked changes separately.";
  } else text = await file.text();
  if (!text.trim() || text.includes("\0"))
    throw Error("No readable text in " + name + ".");
  return { name, text: text.trim(), coverage };
}

export type CompanionSession = {
  token: string;
  providers: CliProvider[];
  provider: CliProvider;
};

export type SendTarget =
  | {
      mode: "companion";
      token: string;
      provider: CliProvider;
      model?: string | undefined;
    }
  | {
      mode: "byok";
      provider: ByokProvider;
      apiKey: string;
      model: string;
      baseUrl?: string | undefined;
    };

export function readyCompanionProviders(data: unknown): CliProvider[] {
  if (!data || typeof data !== "object") return [];
  const record = data as Record<string, unknown>;
  const source =
    record.providers &&
    typeof record.providers === "object" &&
    !Array.isArray(record.providers)
      ? (record.providers as Record<string, unknown>)
      : record;
  return CLI_PROVIDERS.filter((provider) => Boolean(source[provider]));
}

export function defaultCompanionProvider(
  providers: readonly CliProvider[],
  preferred?: CliProvider,
): CliProvider | undefined {
  if (preferred && providers.includes(preferred)) return preferred;
  if (providers.includes("codex")) return "codex";
  return providers[0];
}

const bridge = "http://127.0.0.1:3976";
const options = {
  method: "POST",
  redirect: "error",
  credentials: "omit",
  referrerPolicy: "no-referrer",
} as const;

export async function pair(code: string): Promise<CompanionSession> {
  const res = await fetch(bridge + "/pair", {
    ...options,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
    signal: AbortSignal.timeout(20000),
  });
  const data = (await res.json()) as Record<string, unknown>;
  const providers = readyCompanionProviders(data);
  const provider = defaultCompanionProvider(providers);
  if (
    !res.ok ||
    typeof data.sessionToken !== "string" ||
    !data.sessionToken ||
    !provider
  ) {
    throw Error(
      "Check the pairing code and sign in to at least one local agent.",
    );
  }
  return {
    token: data.sessionToken,
    providers,
    provider,
  };
}

export const COMPANION_PROMPT_LIMIT = 235000;

const COMPANION_OMIT_MARKER =
  "\n[... omitted middle passage to fit local Companion 240,000-character limit ...]\n";
const CODE_OR_BIB_EXT_RE = /\.(?:r|py|ipynb|jl|do|sas|bib|ris|json)$/i;
const QUANT_CUE_RE =
  /\b(?:Table|Figure|Chapter|Appendix|RMSEA|CFI|TLI|SRMR|OR|HR|RR|CI|SD|SE|IQR|ANOVA|p\s*[=<>≤≥]|[Nn]\s*=)\b|%|\t|±|χ²|chi2/g;

export function splitPdfPages(text: string): { pages: string[]; paged: boolean } {
  const markerRe = /(?:^|\r?\n)\[Page (\d+)\](?:\r?\n|$)/g;
  const matches = [...text.matchAll(markerRe)];
  if (!matches.length) return { pages: [text], paged: false };
  const pages: string[] = [];
  const firstMatch = matches[0];
  if (firstMatch && firstMatch.index !== undefined && firstMatch.index > 0) {
    const lead = text.slice(0, firstMatch.index).trim();
    if (lead) pages[0] = lead;
  }
  for (let i = 0; i < matches.length; i += 1) {
    const current = matches[i];
    if (!current || current.index === undefined) continue;
    const pageNum = Number(current[1]);
    if (!Number.isInteger(pageNum) || pageNum < 1 || pageNum > 5000) continue;
    const bodyStart = current.index + current[0].length;
    const next = matches[i + 1];
    const bodyEnd =
      next && next.index !== undefined ? next.index : text.length;
    const body = text.slice(bodyStart, bodyEnd);
    const idx = pageNum - 1;
    pages[idx] = pages[idx] ? pages[idx] + "\n" + body : body;
  }
  for (let i = 0; i < pages.length; i += 1) {
    if (pages[i] === undefined) pages[i] = "";
  }
  return { pages, paged: true };
}

export type LocalSourceFinding = ReturnType<typeof inspectFn>["flags"][number] & {
  fileIndex: number;
};

const SAMPLE_SIZE_DRIFT_LABEL =
  "Degrees of freedom exceed declared sample size N";
const RADICAL_BEFORE_RE = /(?:[√∛∜]|sqrt\s*\()\s*$/i;

function isProductPrecededByRadical(text: string, quote: string): boolean {
  const needle = quote.trim();
  if (!needle) return false;
  let pos = text.indexOf(needle);
  if (pos < 0) return false;
  while (pos >= 0) {
    const before = text.slice(Math.max(0, pos - 6), pos);
    if (!RADICAL_BEFORE_RE.test(before)) return false;
    pos = text.indexOf(needle, pos + needle.length);
  }
  return true;
}

function locateDriftOnPages(
  pages: readonly string[],
  finding: Pick<LogicFinding, "excerpt" | "reported">,
): { pageIndex: number; quote: string } {
  const statToken =
    finding.excerpt.match(
      /\b(?:[tF]|chi2|χ²)\s*\([^)]+\)\s*(?:=\s*[-−]?\d+(?:\.\d+)?)?/i,
    )?.[0] ?? "";
  const dfNum = finding.reported.match(/df\s*=\s*(\d+)/i)?.[1] ?? "";
  const dfStatRe = dfNum
    ? new RegExp(
        `\\b(?:[tF]|chi2|χ²)\\s*\\((?:\\d+\\s*,\\s*)?${dfNum}\\s*\\)`,
        "i",
      )
    : null;

  for (let i = 0; i < pages.length; i += 1) {
    const pageText = pages[i] ?? "";
    if (!pageText) continue;
    if (pageText.includes(finding.excerpt)) {
      return { pageIndex: i, quote: finding.excerpt };
    }
  }
  if (statToken) {
    for (let i = 0; i < pages.length; i += 1) {
      const pageText = pages[i] ?? "";
      const hit = pageText.indexOf(statToken);
      if (hit >= 0) {
        const lineStart = pageText.lastIndexOf("\n", hit) + 1;
        const nextNl = pageText.indexOf("\n", hit + statToken.length);
        const lineEnd = nextNl < 0 ? pageText.length : nextNl;
        return {
          pageIndex: i,
          quote: pageText.slice(lineStart, lineEnd).trim(),
        };
      }
    }
  }
  if (finding.reported) {
    for (let i = 0; i < pages.length; i += 1) {
      const pageText = pages[i] ?? "";
      if (pageText.includes(finding.reported)) {
        return { pageIndex: i, quote: finding.reported };
      }
    }
  }
  if (dfStatRe) {
    for (let i = 0; i < pages.length; i += 1) {
      const pageText = pages[i] ?? "";
      const match = dfStatRe.exec(pageText);
      if (match && match.index !== undefined) {
        const lineStart = pageText.lastIndexOf("\n", match.index) + 1;
        const nextNl = pageText.indexOf("\n", match.index + match[0].length);
        const lineEnd = nextNl < 0 ? pageText.length : nextNl;
        return {
          pageIndex: i,
          quote: pageText.slice(lineStart, lineEnd).trim(),
        };
      }
    }
  }
  return { pageIndex: 0, quote: finding.excerpt };
}

export function inspectLocalSourcesWith(
  files: Source[],
  inspect: typeof inspectFn,
  runLogicChecksFn?: (text: string) => LogicFinding[],
) {
  const allFlags: LocalSourceFinding[] = [];
  const allMatches: LocalSourceFinding[] = [];
  const seenContext = new Set<string>();
  const context: ReturnType<typeof inspectFn>["context"] = [];
  const coverages: string[] = [];
  const unresolved: LocalSourceFinding[] = [];
  let missingPages = 0;

  for (const [fileIndex, file] of files.entries()) {
    if (!file.text.trim()) continue;
    if (fileIndex > 0 && CODE_OR_BIB_EXT_RE.test(file.name)) continue;
    const { pages, paged } = splitPdfPages(file.text);
    const result = inspect(pages, paged);
    for (const row of result.unresolved) {
      unresolved.push({ ...row, fileIndex, where: fileIndex ? file.name + " · " + row.where : row.where });
    }
    missingPages += result.missingPages;
    coverages.push(
      fileIndex === 0 ? result.coverage : file.name + ": " + result.coverage,
    );
    const multiPage = paged && pages.length > 1;
    const seenDrift = new Set<string>();
    for (const flag of result.flags) {
      if (multiPage && runLogicChecksFn && flag.label === SAMPLE_SIZE_DRIFT_LABEL) continue;
      if (
        multiPage &&
        !runLogicChecksFn &&
        flag.label === SAMPLE_SIZE_DRIFT_LABEL &&
        !file.text.includes(flag.quote)
      ) {
        const located = locateDriftOnPages(pages, {
          excerpt: flag.quote,
          reported: flag.reason.match(/df\s*=\s*\d+/i)?.[0] ?? "",
        });
        const pageWhere = `Page ${located.pageIndex + 1}`;
        allFlags.push({
          ...flag,
          quote: located.quote,
          fileIndex,
          where: fileIndex === 0 ? pageWhere : file.name + " · " + pageWhere,
        });
        continue;
      }
      if (
        flag.label === "Product" &&
        isProductPrecededByRadical(file.text, flag.quote)
      ) {
        continue;
      }
      allFlags.push({
        ...flag,
        fileIndex,
        where: fileIndex === 0 ? flag.where : file.name + " · " + flag.where,
      });
    }
    if (multiPage && runLogicChecksFn) {
      const fullDocDrift = runLogicChecksFn(file.text).filter(
        (f) => f.detector === "sample_size_drift",
      );
      for (const drift of fullDocDrift) {
        const { pageIndex, quote } = locateDriftOnPages(pages, drift);
        const pageWhere = `Page ${pageIndex + 1}`;
        const where =
          fileIndex === 0 ? pageWhere : file.name + " · " + pageWhere;
        const dedupeKey = `${where}\0${drift.reported}\0${quote}`;
        if (seenDrift.has(dedupeKey)) continue;
        seenDrift.add(dedupeKey);
        allFlags.push({
          label: drift.label,
          quote,
          reason: drift.explanation,
          advice: drift.assumption,
          where,
          fileIndex,
        });
      }
    }
    for (const match of result.matches) {
      allMatches.push({
        ...match,
        fileIndex,
        where: fileIndex === 0 ? match.where : file.name + " · " + match.where,
      });
    }
    for (const guardrail of result.context) {
      if (seenContext.has(guardrail.id)) continue;
      seenContext.add(guardrail.id);
      context.push(guardrail);
    }
  }

  return {
    flags: allFlags,
    matches: allMatches,
    context,
    coverage: coverages.join(" · ") || "0 characters scanned.",
    unresolved,
    inconclusive: unresolved.length,
    missingPages,
  };
}

export async function inspectLocalSourcesAsync(files: Source[]) {
  const [{ inspect }, { runLogicChecks }] = await Promise.all([
    import("../notebook/check"),
    import("@/lib/forensics/logic-checks"),
  ]);
  return inspectLocalSourcesWith(files, inspect, runLogicChecks);
}

type TextBlock = {
  start: number;
  end: number;
  score: number;
};

function lineRecords(text: string): { start: number; end: number; line: string }[] {
  const records: { start: number; end: number; line: string }[] = [];
  let start = 0;
  while (start <= text.length) {
    const nl = text.indexOf("\n", start);
    const end = nl < 0 ? text.length : nl;
    records.push({ start, end, line: text.slice(start, end) });
    if (nl < 0) break;
    start = nl + 1;
  }
  return records;
}

function scoreBlock(text: string): number {
  const tabHits = (text.match(/\t/g) ?? []).length;
  const quantHits = (text.match(QUANT_CUE_RE) ?? []).length;
  const numHits = Math.min(40, (text.match(/\d+(?:\.\d+)?/g) ?? []).length);
  const pageHit = /^\[Page \d+\]/m.test(text) ? 4 : 0;
  return tabHits * 6 + quantHits * 3 + numHits * 0.3 + pageHit;
}

function compactVerbatimText(text: string, budget: number): string {
  if (text.length <= budget) return text;
  if (budget <= 0) return "";
  const lines = lineRecords(text);
  if (budget <= COMPANION_OMIT_MARKER.length + 64) {
    let end = 0;
    for (const rec of lines) {
      if (rec.end > budget) break;
      end = rec.end;
    }
    if (end > 0) return text.slice(0, end);
    const cut = text.lastIndexOf(" ", budget);
    return text.slice(0, cut > 0 ? cut : budget);
  }

  const headBudget = Math.floor(budget * 0.35);
  let headCount = 0;
  let headEnd = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const rec = lines[i];
    if (!rec) break;
    if (rec.end > headBudget) break;
    headCount = i + 1;
    headEnd = rec.end;
  }

  const tailBudget = Math.floor(budget * 0.25);
  let tailStartIdx = lines.length;
  let tailStart = text.length;
  for (let i = lines.length - 1; i >= headCount; i -= 1) {
    const rec = lines[i];
    if (!rec) break;
    if (text.length - rec.start > tailBudget) break;
    tailStartIdx = i;
    tailStart = rec.start;
  }

  const blocks: TextBlock[] = [];
  let blockStart = -1;
  let blockLineCount = 0;
  for (let i = headCount; i < tailStartIdx; i += 1) {
    const rec = lines[i];
    if (!rec) continue;
    const isPage = /^\[Page \d+\]$/.test(rec.line.trim());
    const isBlank = !rec.line.trim();
    if (blockStart < 0) {
      if (!isBlank) {
        blockStart = rec.start;
        blockLineCount = 1;
      }
      continue;
    }
    if ((isPage || isBlank || blockLineCount >= 16) && i > headCount) {
      const prev = lines[i - 1];
      if (prev && prev.end > blockStart) {
        const slice = text.slice(blockStart, prev.end);
        blocks.push({ start: blockStart, end: prev.end, score: scoreBlock(slice) });
      }
      blockStart = isBlank ? -1 : rec.start;
      blockLineCount = isBlank ? 0 : 1;
    } else {
      blockLineCount += 1;
    }
  }
  if (blockStart >= 0 && tailStartIdx > headCount) {
    const last = lines[tailStartIdx - 1];
    if (last && last.end > blockStart) {
      const slice = text.slice(blockStart, last.end);
      blocks.push({ start: blockStart, end: last.end, score: scoreBlock(slice) });
    }
  }

  const ranked = blocks.toSorted((a, b) => b.score - a.score || a.start - b.start);
  let used =
    headEnd +
    (tailStart < text.length ? text.length - tailStart : 0) +
    COMPANION_OMIT_MARKER.length;
  const chosen: TextBlock[] = [];
  for (const block of ranked) {
    const len = block.end - block.start;
    const extraMarker = COMPANION_OMIT_MARKER.length;
    if (len <= 0 || used + len + extraMarker > budget) continue;
    chosen.push(block);
    used += len + extraMarker;
  }

  const segments: { start: number; end: number }[] = [];
  if (headEnd > 0) segments.push({ start: 0, end: headEnd });
  for (const block of chosen.toSorted((a, b) => a.start - b.start)) {
    segments.push({ start: block.start, end: block.end });
  }
  if (tailStart < text.length) {
    segments.push({ start: tailStart, end: text.length });
  }
  if (!segments.length) {
    const cut = text.lastIndexOf(" ", budget);
    return text.slice(0, cut > 0 ? cut : budget);
  }

  const merged: { start: number; end: number }[] = [];
  for (const seg of segments) {
    const prev = merged.at(-1);
    if (prev && seg.start <= prev.end + 1) {
      prev.end = Math.max(prev.end, seg.end);
    } else {
      merged.push({ ...seg });
    }
  }

  const out = merged
    .map((seg) => text.slice(seg.start, seg.end))
    .join(COMPANION_OMIT_MARKER);
  if (out.length <= budget) return out;
  return out.slice(0, budget);
}

export function fitCompanionPrompt(
  prompt: string,
  maxChars = COMPANION_PROMPT_LIMIT,
): string {
  if (prompt.length <= maxChars) return prompt;
  const dataMarker = "\nDATA\n";
  const taskMarker = "\nTASK\n";
  const dataStart = prompt.indexOf(dataMarker);
  const taskStart = dataStart >= 0 ? prompt.lastIndexOf(taskMarker) : -1;
  if (dataStart < 0 || taskStart <= dataStart) {
    return compactVerbatimText(prompt, maxChars);
  }

  const prefix = prompt.slice(0, dataStart + dataMarker.length);
  const rawJson = prompt.slice(dataStart + dataMarker.length, taskStart);
  const suffix = prompt.slice(taskStart);

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return compactVerbatimText(prompt, maxChars);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return compactVerbatimText(prompt, maxChars);
  }

  const payload = parsed as Record<string, unknown>;
  const rawFiles = payload.files;
  if (!Array.isArray(rawFiles) || !rawFiles.length) {
    return compactVerbatimText(prompt, maxChars);
  }

  const files: Record<string, unknown>[] = [];
  const originals: string[] = [];
  for (const item of rawFiles) {
    const copy: Record<string, unknown> =
      item && typeof item === "object"
        ? Object.assign({}, item as Record<string, unknown>)
        : { text: "" };
    files.push(copy);
    originals.push(typeof copy.text === "string" ? copy.text : "");
  }
  const totalOriginal = originals.reduce((sum, t) => sum + t.length, 0);
  if (!totalOriginal) return compactVerbatimText(prompt, maxChars);

  const emptyFiles: Record<string, unknown>[] = [];
  for (const f of files) {
    emptyFiles.push(Object.assign({}, f, { text: "" }));
  }
  const emptyPayload = {
    ...payload,
    files: emptyFiles,
  };
  let baseLen = prefix.length + JSON.stringify(emptyPayload).length + suffix.length;
  let workingPayload: Record<string, unknown> = payload;

  if (baseLen >= maxChars - 2048 && Array.isArray(payload.readings)) {
    const shrunkReadings: unknown[] = [];
    for (const r of payload.readings) {
      if (!r || typeof r !== "object") {
        shrunkReadings.push(r);
        continue;
      }
      const rec = r as Record<string, unknown>;
      shrunkReadings.push(
        typeof rec.report === "string"
          ? Object.assign({}, rec, { report: compactVerbatimText(rec.report, 2000) })
          : rec,
      );
    }
    workingPayload = { ...payload, readings: shrunkReadings };
    baseLen =
      prefix.length +
      JSON.stringify({
        ...workingPayload,
        files: emptyFiles,
      }).length +
      suffix.length;
  }

  let available = Math.max(0, Math.floor((maxChars - baseLen) * 0.92));
  let built = prompt;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const compactedFiles: Record<string, unknown>[] = [];
    for (let idx = 0; idx < files.length; idx += 1) {
      const f = files[idx];
      const orig = originals[idx] ?? "";
      const share =
        files.length === 1
          ? available
          : idx === 0
            ? Math.max(
                Math.floor(available * 0.6),
                Math.floor((available * orig.length) / totalOriginal),
              )
            : Math.floor((available * orig.length) / totalOriginal);
      const budget = Math.min(orig.length, Math.max(0, share));
      compactedFiles.push(
        Object.assign({}, f, { text: compactVerbatimText(orig, budget) }),
      );
    }
    built =
      prefix +
      JSON.stringify({ ...workingPayload, files: compactedFiles }) +
      suffix;
    if (built.length <= maxChars) return built;
    const ratio = (maxChars - baseLen) / Math.max(1, built.length - baseLen);
    available = Math.max(0, Math.floor(available * ratio * 0.94));
  }

  return built.length <= maxChars ? built : compactVerbatimText(built, maxChars);
}

export async function send(
  target: SendTarget,
  prompt: string,
  signal: AbortSignal,
): Promise<string> {
  if (target.mode === "byok") {
    return runByokStream(
      {
        provider: target.provider,
        apiKey: target.apiKey,
        model: target.model,
        ...(target.baseUrl ? { baseUrl: target.baseUrl } : {}),
        persist: false,
      },
      prompt,
      { onDelta: () => {}, onProgress: () => {} },
      signal,
    );
  }
  const outgoingPrompt =
    prompt.length > COMPANION_PROMPT_LIMIT
      ? fitCompanionPrompt(prompt, COMPANION_PROMPT_LIMIT)
      : prompt;
  const res = await fetch(bridge + "/run", {
    ...options,
    headers: {
      "Content-Type": "application/json",
      "X-PubBug-Session": target.token,
    },
    body: JSON.stringify({
      id: crypto.randomUUID(),
      provider: target.provider,
      ...(target.model ? { model: target.model } : {}),
      prompt: outgoingPrompt,
    }),
    signal,
  });
  if (!res.ok || !res.body) {
    if (outgoingPrompt.length > 240000) {
      throw Error(
        "Companion refused the run because the prompt exceeds 240,000 characters. Split the draft or use a direct API or local model.",
      );
    }
    throw Error(
      "Companion refused the run. Check the connection and pair again.",
    );
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    buffer += value ?? "\n";
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.trim()) continue;
      const event = JSON.parse(line) as {
        kind?: string;
        message?: string;
        text?: string;
      };
      if (event.kind === "error")
        throw Error(
          event.message ||
            PROVIDER_NAMES[target.provider] +
              " could not complete this reading.",
        );
      if (event.kind === "result" && typeof event.text === "string")
        return event.text;
    }
    if (done) throw Error("Companion disconnected before returning a report.");
  }
}

export function approveCompanion(
  signal: AbortSignal,
): Promise<CompanionSession> {
  return new Promise<CompanionSession>((resolve, reject) => {
    const popup = window.open(bridge, "_blank", "popup,width=495,height=420");
    if (!popup) {
      reject(
        Error("The browser blocked Companion. Use the six-digit code below."),
      );
      return;
    }
    const timer = setTimeout(
      () =>
        finish(
          "Connection timed out. Start Companion or enter the code below.",
        ),
      90000,
    );
    const closed = setInterval(() => {
      if (popup.closed)
        finish("Companion closed. Enter a pairing code or reconnect.");
    }, 1200);
    function stop() {
      finish("Connection stopped.");
    }
    function finish(error: string, session?: CompanionSession) {
      clearTimeout(timer);
      clearInterval(closed);
      signal.removeEventListener("abort", stop);
      window.removeEventListener("message", receive);
      if (session) resolve(session);
      else reject(Error(error));
    }
    function receive(event: MessageEvent) {
      if (
        event.origin !== bridge ||
        event.source !== popup ||
        event.data?.kind !== "connected"
      )
        return;
      const providers = readyCompanionProviders(event.data);
      const provider = defaultCompanionProvider(providers);
      if (!provider) {
        finish(
          "Sign in to a local CLI agent first, then reconnect.",
        );
        return;
      }
      const token = event.data.sessionToken;
      if (typeof token === "string" && token.length > 0) {
        finish("", { token, providers, provider });
      }
    }
    signal.addEventListener("abort", stop, { once: true });
    window.addEventListener("message", receive);
  });
}

export async function activeCompanion(
  token: string,
  signal: AbortSignal,
): Promise<CliProvider[]> {
  try {
    const response = await fetch(bridge + "/status", {
      ...options,
      headers: {
        "Content-Type": "application/json",
        "X-PubBug-Session": token,
      },
      body: "{}",
      signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
    });
    if (!response.ok) return [];
    return readyCompanionProviders(await response.json());
  } catch {
    return [];
  }
}
