import type * as PdfJsDist from "pdfjs-dist";
import { loadPdfReader } from "../pdf-reader";

export type PdfLinkFindingDetector =
  | "pdf_broken_named_destination"
  | "pdf_out_of_range_page_dest"
  | "pdf_broken_page_ref"
  | "pdf_malformed_or_empty_uri"
  | "pdf_leaked_local_uri"
  | "pdf_placeholder_uri"
  | "pdf_mutable_git_blob_uri"
  | "pdf_empty_link_annotation"
  | "pdf_unresolved_reference_token";

export interface PdfLinkFinding {
  detector: PdfLinkFindingDetector;
  severity: "HIGH" | "MEDIUM";
  page: number;
  rect?: [number, number, number, number] | undefined;
  destName?: string | undefined;
  uri?: string | undefined;
  excerpt?: string | undefined;
  message: string;
}

export interface PdfLinksAuditOptions {
  filename?: string | undefined;
  flagMutableGitBlobs?: boolean | undefined;
  checkUnresolvedTexTokens?: boolean | undefined;
}

export interface PdfLinksAuditReport {
  filename: string;
  pageCount: number;
  totalLinkAnnotations: number;
  internalLinksChecked: number;
  externalLinksChecked: number;
  namedDestinationsCount: number;
  findings: PdfLinkFinding[];
  clean: boolean;
}

const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "0.0.0.0", "[::1]"]);
const PLACEHOLDER_HOSTS = new Set(["example.com", "example.org", "example.net"]);
const PLACEHOLDER_DOI_RE = /doi\.org\/10\.(?:xxxx|0000)(?:\/|$|\b)/i;
const PLACEHOLDER_TOKEN_RE = /(?:^|[^a-z0-9])(?:todo|tbd)(?:$|[^a-z0-9])/i;
const MUTABLE_GIT_BLOB_RE =
  /^https?:\/\/(?:[^/\s]+\.)?(?:github\.com|gitlab\.com)\/[^/\s]+\/[^/\s]+(?:\/-)?\/blob\/([^/\s?#]+)\//i;
const GIT_SHA_RE = /^[0-9a-f]{7,40}$/i;
const ALLOWED_SCHEMES = new Set(["http:", "https:", "ftp:", "mailto:"]);

const UNRESOLVED_TEX_REF_RE =
  /\b(?:Figures?|Figs?\.|Tables?|Tabs?\.|Sections?|Secs?\.|Chapters?|Ch\.|Theorems?|Thms?\.|Lemmas?|Propositions?|Props?\.|Corollaries|Corollary|Definitions?|Defs?\.|Algorithms?|Algs?\.|Appendices|Appendix|App\.|Equations?|Eqs?\.|Listings?|Lines?)\s+\(?\?\?\)?(?=$|[\s.,;:)\]!])|\[\s*\?(?:\s*,\s*\?)*\s*\]/gi;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

type PdfPageRef = Parameters<PdfJsDist.PDFDocumentProxy["getPageIndex"]>[0];

function isRefProxy(value: unknown): value is PdfPageRef {
  if (!isRecord(value)) return false;
  return typeof value.num === "number" && typeof value.gen === "number";
}

function extractRect(value: unknown): [number, number, number, number] | undefined {
  if (!Array.isArray(value) || value.length < 4) return undefined;
  const r0 = value[0];
  const r1 = value[1];
  const r2 = value[2];
  const r3 = value[3];
  if (
    typeof r0 === "number" &&
    typeof r1 === "number" &&
    typeof r2 === "number" &&
    typeof r3 === "number" &&
    Number.isFinite(r0) &&
    Number.isFinite(r1) &&
    Number.isFinite(r2) &&
    Number.isFinite(r3)
  ) {
    return [r0, r1, r2, r3];
  }
  return undefined;
}

async function resolvePdfRuntime(): Promise<typeof PdfJsDist> {
  if (typeof window !== "undefined") {
    return loadPdfReader();
  }
  const nodeModuleId = ["pdfjs-dist", "legacy", "build", "pdf.mjs"].join("/");
  return (await import(nodeModuleId)) as typeof PdfJsDist;
}

function isPlaceholderHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (PLACEHOLDER_HOSTS.has(lower)) return true;
  for (const host of PLACEHOLDER_HOSTS) {
    if (lower.endsWith(`.${host}`)) return true;
  }
  return false;
}

function auditExternalUri(
  rawUri: string,
  pageNumber: number,
  rect: [number, number, number, number] | undefined,
  flagMutableGitBlobs: boolean,
  findings: PdfLinkFinding[],
): void {
  const uri = rawUri.trim();
  if (uri.length === 0) {
    findings.push({
      detector: "pdf_malformed_or_empty_uri",
      severity: "HIGH",
      page: pageNumber,
      ...(rect ? { rect } : {}),
      uri: rawUri,
      message: "External link annotation has an empty URI.",
    });
    return;
  }

  if (/^file:/i.test(uri)) {
    findings.push({
      detector: "pdf_leaked_local_uri",
      severity: "HIGH",
      page: pageNumber,
      ...(rect ? { rect } : {}),
      uri,
      message: `Link annotation points to a local file URI (${uri}).`,
    });
    return;
  }

  if (/^mailto:/i.test(uri)) {
    const address = uri.slice("mailto:".length).split("?")[0]?.trim() ?? "";
    if (!address || !address.includes("@")) {
      findings.push({
        detector: "pdf_malformed_or_empty_uri",
        severity: "HIGH",
        page: pageNumber,
        ...(rect ? { rect } : {}),
        uri,
        message: `Malformed mailto URI (${uri}).`,
      });
      return;
    }
    const domain = address.split("@")[1]?.toLowerCase() ?? "";
    if (isPlaceholderHostname(domain) || PLACEHOLDER_TOKEN_RE.test(address)) {
      findings.push({
        detector: "pdf_placeholder_uri",
        severity: "HIGH",
        page: pageNumber,
        ...(rect ? { rect } : {}),
        uri,
        message: `Placeholder mailto URI detected (${uri}).`,
      });
    }
    return;
  }

  let parsed: URL;
  try {
    parsed = new URL(uri);
  } catch {
    findings.push({
      detector: "pdf_malformed_or_empty_uri",
      severity: "HIGH",
      page: pageNumber,
      ...(rect ? { rect } : {}),
      uri,
      message: `Link annotation contains an unparseable URI (${uri}).`,
    });
    return;
  }

  if (!ALLOWED_SCHEMES.has(parsed.protocol.toLowerCase()) || parsed.hostname.length === 0) {
    findings.push({
      detector: "pdf_malformed_or_empty_uri",
      severity: "HIGH",
      page: pageNumber,
      ...(rect ? { rect } : {}),
      uri,
      message: `Link annotation contains an invalid or unsupported URI (${uri}).`,
    });
    return;
  }

  const host = parsed.hostname.toLowerCase();
  if (LOCAL_HOSTNAMES.has(host)) {
    findings.push({
      detector: "pdf_leaked_local_uri",
      severity: "HIGH",
      page: pageNumber,
      ...(rect ? { rect } : {}),
      uri,
      message: `Link annotation leaks a local development endpoint (${uri}).`,
    });
    return;
  }

  if (
    isPlaceholderHostname(host) ||
    PLACEHOLDER_DOI_RE.test(uri) ||
    PLACEHOLDER_TOKEN_RE.test(`${parsed.hostname}${parsed.pathname}${parsed.search}${parsed.hash}`)
  ) {
    findings.push({
      detector: "pdf_placeholder_uri",
      severity: "HIGH",
      page: pageNumber,
      ...(rect ? { rect } : {}),
      uri,
      message: `Link annotation contains a placeholder URI (${uri}).`,
    });
    return;
  }

  if (flagMutableGitBlobs) {
    const match = MUTABLE_GIT_BLOB_RE.exec(uri);
    const branchRef = match?.[1];
    if (branchRef && !GIT_SHA_RE.test(branchRef)) {
      findings.push({
        detector: "pdf_mutable_git_blob_uri",
        severity: "MEDIUM",
        page: pageNumber,
        ...(rect ? { rect } : {}),
        uri,
        message: `Git blob link uses mutable ref "${branchRef}" instead of an immutable commit SHA.`,
      });
    }
  }
}

function reconstructPageText(
  content: Awaited<ReturnType<PdfJsDist.PDFPageProxy["getTextContent"]>>,
): string {
  let out = "";
  let prevEndX: number | undefined;
  let prevY: number | undefined;
  for (const item of content.items) {
    if (!("str" in item)) continue;
    const str = item.str;
    if (str.length === 0) {
      if (item.hasEOL && !out.endsWith("\n")) {
        out += "\n";
        prevEndX = undefined;
        prevY = undefined;
      }
      continue;
    }
    const tr = Array.isArray(item.transform) ? item.transform : [];
    const x = typeof tr[4] === "number" ? tr[4] : undefined;
    const y = typeof tr[5] === "number" ? tr[5] : undefined;
    const width = typeof item.width === "number" && Number.isFinite(item.width) ? item.width : 0;

    if (out.length > 0 && !out.endsWith("\n")) {
      if (prevY !== undefined && y !== undefined && Math.abs(y - prevY) > 4) {
        out += "\n";
      } else if (
        prevEndX !== undefined &&
        x !== undefined &&
        x - prevEndX > 1.5 &&
        !out.endsWith(" ") &&
        !str.startsWith(" ")
      ) {
        out += " ";
      }
    }
    out += str;
    if (item.hasEOL) {
      out += "\n";
      prevEndX = undefined;
      prevY = undefined;
    } else {
      prevEndX = x !== undefined ? x + width : undefined;
      prevY = y;
    }
  }
  return out;
}

function scanUnresolvedTexTokens(
  pageText: string,
  pageNumber: number,
  findings: PdfLinkFinding[],
): void {
  const flat = pageText.replace(/\s+/g, " ");
  UNRESOLVED_TEX_REF_RE.lastIndex = 0;
  let match = UNRESOLVED_TEX_REF_RE.exec(flat);
  while (match !== null) {
    const token = match[0];
    const start = Math.max(0, match.index - 40);
    const end = Math.min(flat.length, match.index + token.length + 40);
    const excerpt = flat.slice(start, end).trim();
    findings.push({
      detector: "pdf_unresolved_reference_token",
      severity: "HIGH",
      page: pageNumber,
      excerpt,
      message: `Unresolved LaTeX cross-reference or citation token "${token}" detected on page ${pageNumber}.`,
    });
    match = UNRESOLVED_TEX_REF_RE.exec(flat);
  }
}

export async function auditPdfHyperlinks(
  buffer: ArrayBuffer | Uint8Array,
  options?: PdfLinksAuditOptions,
): Promise<PdfLinksAuditReport> {
  const pdf = await resolvePdfRuntime();
  const data =
    buffer instanceof Uint8Array
      ? new Uint8Array(buffer)
      : new Uint8Array(buffer).slice();
  const task = pdf.getDocument({
    data,
    isEvalSupported: false,
    useSystemFonts: true,
  });

  const doc = await task.promise;
  const filename = options?.filename ?? "document.pdf";
  const flagMutableGitBlobs = options?.flagMutableGitBlobs === true;
  const checkUnresolvedTexTokens = options?.checkUnresolvedTexTokens !== false;

  const findings: PdfLinkFinding[] = [];
  let totalLinkAnnotations = 0;
  let internalLinksChecked = 0;
  let externalLinksChecked = 0;
  let namedDestinationsCount = 0;
  const pageCount = doc.numPages;

  try {
    const rawDestinations: Record<string, unknown[]> = await doc.getDestinations();
    const destinations = isRecord(rawDestinations) ? rawDestinations : {};
    namedDestinationsCount = Object.keys(destinations).length;

    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber++) {
      const page = await doc.getPage(pageNumber);
      const rawAnnots: unknown[] = await page.getAnnotations({ intent: "display" });

      for (const rawAnnot of rawAnnots) {
        if (!isRecord(rawAnnot)) continue;
        if (rawAnnot.subtype !== "Link") continue;
        totalLinkAnnotations++;

        const rect = extractRect(rawAnnot.rect);
        const dest = rawAnnot.dest;
        const hasUrlField =
          typeof rawAnnot.url === "string" || typeof rawAnnot.unsafeUrl === "string";
        const hasAction = typeof rawAnnot.action === "string" && rawAnnot.action.trim().length > 0;

        if (typeof dest === "string") {
          internalLinksChecked++;
          if (!Object.hasOwn(destinations, dest)) {
            findings.push({
              detector: "pdf_broken_named_destination",
              severity: "HIGH",
              page: pageNumber,
              ...(rect ? { rect } : {}),
              destName: dest,
              message: `Named internal destination "${dest}" on page ${pageNumber} does not exist in document destinations.`,
            });
            continue;
          }
          const targetDest = destinations[dest];
          if (!Array.isArray(targetDest) || targetDest.length === 0) {
            findings.push({
              detector: "pdf_broken_named_destination",
              severity: "HIGH",
              page: pageNumber,
              ...(rect ? { rect } : {}),
              destName: dest,
              message: `Named internal destination "${dest}" on page ${pageNumber} resolves to an empty destination.`,
            });
            continue;
          }
          const targetPage = targetDest[0];
          if (isRefProxy(targetPage)) {
            try {
              const targetIdx = await doc.getPageIndex(targetPage);
              if (!Number.isInteger(targetIdx) || targetIdx < 0 || targetIdx >= pageCount) {
                findings.push({
                  detector: "pdf_out_of_range_page_dest",
                  severity: "HIGH",
                  page: pageNumber,
                  ...(rect ? { rect } : {}),
                  destName: dest,
                  message: `Named destination "${dest}" resolves to out-of-range page index ${targetIdx} (pageCount=${pageCount}).`,
                });
              }
            } catch {
              findings.push({
                detector: "pdf_broken_page_ref",
                severity: "HIGH",
                page: pageNumber,
                ...(rect ? { rect } : {}),
                destName: dest,
                message: `Named destination "${dest}" points to a broken page object reference.`,
              });
            }
          } else if (typeof targetPage === "number") {
            if (!Number.isInteger(targetPage) || targetPage < 0 || targetPage >= pageCount) {
              findings.push({
                detector: "pdf_out_of_range_page_dest",
                severity: "HIGH",
                page: pageNumber,
                ...(rect ? { rect } : {}),
                destName: dest,
                message: `Named destination "${dest}" points to out-of-range page index ${targetPage} (pageCount=${pageCount}).`,
              });
            }
          }
        } else if (Array.isArray(dest)) {
          internalLinksChecked++;
          const targetPage: unknown = dest[0];
          if (dest.length === 0 || targetPage === null || targetPage === undefined) {
            findings.push({
              detector: "pdf_broken_page_ref",
              severity: "HIGH",
              page: pageNumber,
              ...(rect ? { rect } : {}),
              message: `Explicit destination array on page ${pageNumber} has no valid target page.`,
            });
          } else if (isRefProxy(targetPage)) {
            try {
              const targetIdx = await doc.getPageIndex(targetPage);
              if (!Number.isInteger(targetIdx) || targetIdx < 0 || targetIdx >= pageCount) {
                findings.push({
                  detector: "pdf_out_of_range_page_dest",
                  severity: "HIGH",
                  page: pageNumber,
                  ...(rect ? { rect } : {}),
                  message: `Explicit destination on page ${pageNumber} resolves to out-of-range page index ${targetIdx} (pageCount=${pageCount}).`,
                });
              }
            } catch {
              findings.push({
                detector: "pdf_broken_page_ref",
                severity: "HIGH",
                page: pageNumber,
                ...(rect ? { rect } : {}),
                message: `Explicit destination on page ${pageNumber} points to a broken page object reference.`,
              });
            }
          } else if (typeof targetPage === "number") {
            if (!Number.isInteger(targetPage) || targetPage < 0 || targetPage >= pageCount) {
              findings.push({
                detector: "pdf_out_of_range_page_dest",
                severity: "HIGH",
                page: pageNumber,
                ...(rect ? { rect } : {}),
                message: `Explicit destination on page ${pageNumber} points to out-of-range page index ${targetPage} (pageCount=${pageCount}).`,
              });
            }
          }
        } else if (hasUrlField) {
          externalLinksChecked++;
          const rawUri =
            typeof rawAnnot.url === "string" && rawAnnot.url.trim().length > 0
              ? rawAnnot.url
              : typeof rawAnnot.unsafeUrl === "string"
                ? rawAnnot.unsafeUrl
                : "";
          auditExternalUri(rawUri, pageNumber, rect, flagMutableGitBlobs, findings);
        } else if (!hasAction) {
          findings.push({
            detector: "pdf_empty_link_annotation",
            severity: "MEDIUM",
            page: pageNumber,
            ...(rect ? { rect } : {}),
            message: `Link annotation on page ${pageNumber} has no destination, URI, or action.`,
          });
        }
      }

      if (checkUnresolvedTexTokens) {
        const textContent = await page.getTextContent();
        const pageText = reconstructPageText(textContent);
        scanUnresolvedTexTokens(pageText, pageNumber, findings);
      }
    }
  } finally {
    await doc.destroy();
  }

  return {
    filename,
    pageCount,
    totalLinkAnnotations,
    internalLinksChecked,
    externalLinksChecked,
    namedDestinationsCount,
    findings,
    clean: findings.length === 0,
  };
}
