import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, delimiter, extname, isAbsolute, join, relative, resolve } from "node:path";
import { promisify } from "node:util";
import { InProcessPubBugEngineAdapter } from "./engine-adapter";
import { initProject, loadManifest, MANIFEST_FILENAME, saveManifest, STATE_DIRNAME } from "./manifest";
import { runChecks } from "./orchestrator";
import { extractDoiFromUrl, isValidPubBugDoi, normalizeDoi } from "./pubbug-handoff";
import type { PubBugEngineAdapter, WorkflowMode } from "./types";

const execFileAsync = promisify(execFile);
const ALLOWED_UPLOAD_EXTS = new Set([".pdf", ".docx", ".tex", ".qmd", ".rmd", ".md", ".txt"]);

interface BrowserDownloadError extends Error {
  needsBrowserDownload?: boolean;
  openUrl?: string;
}

export function getDefaultWorkspaceDir(): string {
  return process.env.THESIS_WORKBENCH_HOME
    ? resolve(process.env.THESIS_WORKBENCH_HOME)
    : join(homedir(), "ThesisWorkbench", "projects");
}

function slugifyName(name: string, fallback = "dissertation"): string {
  const s = String(name || "")
    .toLowerCase()
    .replace(/\.[^.]+$/, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return s || fallback;
}

function uniqueProjectDir(workspaceDir: string, baseSlug: string): string {
  let candidate = join(workspaceDir, baseSlug);
  if (!existsSync(candidate)) return candidate;
  const stamp = new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 12);
  candidate = join(workspaceDir, `${baseSlug}-${stamp}`);
  let n = 2;
  while (existsSync(candidate)) {
    candidate = join(workspaceDir, `${baseSlug}-${stamp}-${n++}`);
  }
  return candidate;
}

export async function listHubProjects(
  options: {
    workspaceDir?: string;
    activeDir?: string | null;
    examplesDir?: string | null;
  } = {},
) {
  const workspaceDir = options.workspaceDir ?? getDefaultWorkspaceDir();
  const activeDir = options.activeDir ?? null;
  const defaultExamples = join(process.cwd(), "examples");
  const examplesDir =
    options.examplesDir !== undefined
      ? options.examplesDir
      : existsSync(defaultExamples)
        ? defaultExamples
        : null;

  const projects: Array<{
    dir: string;
    title: string;
    manifestTitle: string;
    author: string;
    mode: WorkflowMode;
    chapterCount: number;
    disagreementCount: number;
    kind: string;
    badge: string;
    active: boolean;
  }> = [];
  const seen = new Set<string>();

  const tryAdd = async (dir: string, kind: string, badge: string, displayTitle = "") => {
    const abs = resolve(dir);
    if (seen.has(abs)) return;
    if (!existsSync(join(abs, MANIFEST_FILENAME))) return;
    seen.add(abs);
    try {
      const { manifest } = await loadManifest(abs);
      projects.push({
        dir: abs,
        title: displayTitle || manifest.title,
        manifestTitle: manifest.title,
        author: manifest.author || "",
        mode: manifest.mode,
        chapterCount: manifest.chapters.length,
        disagreementCount: manifest.disagreements.length,
        kind,
        badge,
        active: activeDir ? resolve(activeDir) === abs : false,
      });
    } catch {
      // Skip unreadable manifests cleanly
    }
  };

  if (examplesDir) {
    const resolvedExamples = resolve(examplesDir);
    await tryAdd(
      join(resolvedExamples, "okusipe-2026"),
      "example",
      "Sample climate-policy dissertation · reversed ANOVAs, page crops & interactive checks",
      "Explore an Example Dissertation",
    );
    await tryAdd(
      join(resolvedExamples, "psychometric-dissertation"),
      "example",
      "Sample thesis draft · see how statistical flags and outdated-table alerts work",
      "Explore an In-Progress Draft Example",
    );
  }

  if (activeDir) {
    await tryAdd(activeDir, "local", "Current project");
  }

  if (existsSync(workspaceDir)) {
    const entries = await readdir(workspaceDir, { withFileTypes: true }).catch(() => []);
    const sorted = entries.toSorted((a, b) => b.name.localeCompare(a.name));
    for (const entry of sorted) {
      if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
      await tryAdd(join(workspaceDir, entry.name), "local", "Local project");
    }
  }

  return projects;
}

export async function createProjectFromUpload(options: {
  workspaceDir?: string;
  filename: string;
  buffer: Buffer | Uint8Array;
  title?: string;
  doi?: string;
  mode?: WorkflowMode;
  pubbugBin?: string;
  adapter?: PubBugEngineAdapter;
}) {
  const workspaceDir = options.workspaceDir ?? getDefaultWorkspaceDir();
  const mode = options.mode ?? "author_draft";
  const pubbugBin = options.pubbugBin ?? "auto";
  const doi = options.doi ?? "";

  const safeBase = basename(String(options.filename || "dissertation.pdf")).replace(
    /[^a-zA-Z0-9._ -]/g,
    "_",
  );
  const ext = extname(safeBase).toLowerCase();
  if (!ALLOWED_UPLOAD_EXTS.has(ext)) {
    throw new Error(
      `Unsupported file type "${ext || "unknown"}". Please drop a PDF, Word (.docx), LaTeX (.tex), or Markdown (.md/.txt) file.`,
    );
  }
  if (!options.buffer || options.buffer.length === 0) {
    throw new Error("Uploaded file is empty.");
  }
  if (ext === ".pdf") {
    const head = Buffer.from(options.buffer).subarray(0, 1024).toString("latin1");
    if (!head.includes("%PDF-")) {
      throw new Error(
        "This file is not a valid PDF (it may be an HTML download page or corrupted file). Open the link in your browser, save the actual PDF, and drop it here.",
      );
    }
  }

  await mkdir(workspaceDir, { recursive: true });
  const slug = slugifyName(options.title || safeBase, "dissertation");
  const projectDir = uniqueProjectDir(workspaceDir, slug);
  const sourcesDir = join(projectDir, "sources");
  await mkdir(sourcesDir, { recursive: true });
  await writeFile(join(sourcesDir, safeBase), options.buffer);

  const adapter = options.adapter || new InProcessPubBugEngineAdapter({ pubbugBin });
  const { manifest } = await initProject(projectDir, { mode, pubbugBin, adapter });
  manifest.title = String(options.title || safeBase.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " "));
  if (doi) {
    manifest.doi = normalizeDoi(doi);
  }
  await saveManifest(projectDir, manifest);

  const report = await runChecks(projectDir, { pubbugBin, adapter, useCache: false });
  return { projectDir, manifest, report };
}

export function isBlockedHost(hostname: string): boolean {
  const raw = String(hostname || "").toLowerCase().trim();
  const h = raw.replace(/^\[|\]$/g, "");
  if (!h) return true;
  if (
    h === "localhost" ||
    h === "0.0.0.0" ||
    h === "::1" ||
    h === "::" ||
    h.endsWith(".local") ||
    h.endsWith(".internal")
  ) {
    return true;
  }
  if (
    h.startsWith("0.") ||
    h.startsWith("127.") ||
    h.startsWith("10.") ||
    h.startsWith("169.254.") ||
    h.startsWith("192.168.")
  ) {
    return true;
  }
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(h)) return true;
  if (/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(h)) return true;
  if (h.startsWith("::ffff:")) return true;
  if (/^(?:fc|fd|fe[89ab])[0-9a-f]*:/i.test(h)) return true;
  return false;
}

export function discoverPdfFromHtml(
  html: string,
  baseUrl: string,
): { pdfUrl: string | null; title: string } {
  const text = String(html || "");
  let title = "";
  const citationTitle =
    text.match(/<meta[^>]+name=["']citation_title["'][^>]+content=["']([^"']+)["']/i) ||
    text.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']citation_title["']/i);
  if (citationTitle?.[1]) {
    title = citationTitle[1].replace(/\s+/g, " ").trim();
  } else {
    const titleTag = text.match(/<title[^>]*>([^<]+)<\/title>/i);
    if (titleTag?.[1]) title = titleTag[1].replace(/\s+/g, " ").trim();
  }

  const patterns = [
    /<meta[^>]+name=["']citation_pdf_url["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+name=["']citation_pdf_url["']/i,
    /href=["']([^"']*viewcontent\.cgi[^"']*)["']/i,
    /href=["']([^"']+\.pdf(?:\?[^"']*)?)["']/i,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m?.[1]) {
      const rawHref = m[1].replace(/&amp;/g, "&").trim();
      try {
        return { pdfUrl: new URL(rawHref, baseUrl).href, title };
      } catch {
        // continue
      }
    }
  }
  return { pdfUrl: null, title };
}

function extractDispositionFilename(headerVal: string | null | undefined): string {
  const raw = String(headerVal || "");
  if (!raw) return "";
  const star = raw.match(/filename\*\s*=\s*(?:UTF-8''|utf-8'')([^;\s]+)/i);
  if (star?.[1]) {
    try {
      return decodeURIComponent(star[1].replace(/^["']|["']$/g, ""));
    } catch {
      return star[1].replace(/^["']|["']$/g, "");
    }
  }
  const plain = raw.match(/filename\s*=\s*"([^"]+)"|filename\s*=\s*([^;\s]+)/i);
  return (plain?.[1] || plain?.[2] || "").trim();
}

function findExecutableOnPath(name: string, searchPath = process.env.PATH || ""): string | null {
  if (!searchPath) return null;
  const exts = process.platform === "win32" ? [".exe", ".cmd", ".bat", ""] : [""];
  for (const dir of String(searchPath).split(delimiter)) {
    if (!dir) continue;
    for (const ext of exts) {
      const candidate = join(dir, `${name}${ext}`);
      if (existsSync(candidate)) return candidate;
    }
  }
  return null;
}

function isSafeExternalHttpUrl(rawUrl: string): boolean {
  try {
    const u = new URL(String(rawUrl || ""));
    return (u.protocol === "https:" || u.protocol === "http:") && !isBlockedHost(u.hostname);
  } catch {
    return false;
  }
}

export interface OpenAlexCandidate {
  url: string;
  displayUrl: string;
  source: string;
}

export async function resolveOpenAlexPdfCandidates(
  doi: string,
  options: {
    fetchImpl?: typeof fetch;
    fetchTimeoutMs?: number;
    openAlexApiKey?: string;
  } = {},
): Promise<{ doi: string; title: string; candidates: OpenAlexCandidate[] }> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const fetchTimeoutMs = options.fetchTimeoutMs ?? 12_000;
  const normDoi = normalizeDoi(doi);
  if (!isValidPubBugDoi(normDoi) || typeof fetchImpl !== "function") {
    return { doi: normDoi, title: "", candidates: [] };
  }
  const apiKey = String(options.openAlexApiKey || "").trim();
  const baseWorkUrl = `https://api.openalex.org/works/https://doi.org/${encodeURIComponent(normDoi)}`;
  const workUrl = apiKey ? `${baseWorkUrl}?api_key=${encodeURIComponent(apiKey)}` : baseWorkUrl;

  const opts: RequestInit = {
    headers: {
      "User-Agent": "ThesisWorkbench/0.1 (local academic reproducibility check)",
      Accept: "application/json",
    },
    redirect: "follow",
  };
  if (
    Number.isFinite(fetchTimeoutMs) &&
    fetchTimeoutMs > 0 &&
    typeof AbortSignal?.timeout === "function"
  ) {
    opts.signal = AbortSignal.timeout(fetchTimeoutMs);
  }

  let data: Record<string, unknown> | null = null;
  try {
    const res = await fetchImpl(workUrl, opts);
    if (!res?.ok) return { doi: normDoi, title: "", candidates: [] };
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    return { doi: normDoi, title: "", candidates: [] };
  }

  const title = typeof data?.title === "string" ? data.title.replace(/\s+/g, " ").trim() : "";
  const seen = new Set<string>();
  const candidates: OpenAlexCandidate[] = [];
  const pushCandidate = (url: unknown, source: string, displayUrl?: string) => {
    const clean = String(url || "").trim();
    const disp = displayUrl ?? clean;
    if (!clean || !isSafeExternalHttpUrl(clean)) return;
    const key = disp.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push({ url: clean, displayUrl: disp, source });
  };

  const bestOa = data?.best_oa_location as { pdf_url?: string } | undefined;
  if (bestOa?.pdf_url) {
    pushCandidate(bestOa.pdf_url, "openalex_best_oa");
  }
  if (Array.isArray(data?.locations)) {
    for (const loc of data.locations as Array<{ pdf_url?: string }>) {
      if (loc?.pdf_url) pushCandidate(loc.pdf_url, "openalex_location");
    }
  }
  const idsObj = data?.ids as { pmcid?: string } | undefined;
  const pmcDigits = String(idsObj?.pmcid || "").match(/(?:^|\/)(?:PMC)?(\d+)\/?$/i)?.[1];
  if (pmcDigits) {
    pushCandidate(
      `https://europepmc.org/backend/ptpmcrender.fcgi?accid=PMC${pmcDigits}&blobtype=pdf`,
      "europepmc",
    );
  }
  const oaObj = data?.open_access as { oa_url?: string } | undefined;
  if (oaObj?.oa_url) {
    pushCandidate(oaObj.oa_url, "openalex_oa_url");
  }
  const workId = String(data?.id || "").match(/\/(W\d+)$/i)?.[1];
  if (apiKey && workId) {
    const displayUrl = `https://content.openalex.org/works/${workId}.pdf`;
    pushCandidate(`${displayUrl}?api_key=${encodeURIComponent(apiKey)}`, "openalex_content", displayUrl);
  }

  return { doi: normDoi, title, candidates };
}

export interface FetchPdfFallbackResult {
  ok: boolean;
  reason?: string;
  buffer?: Buffer | Uint8Array;
  filename?: string;
  pdfUrl?: string;
  source?: string;
}

export async function runFetchPdfFallback(
  doi: string,
  options: {
    unpaywallEmail?: string;
    timeoutMs?: number;
    searchPath?: string;
    execFileImpl?: (
      file: string,
      args: string[],
      opts: { timeout: number },
    ) => Promise<unknown>;
  } = {},
): Promise<FetchPdfFallbackResult> {
  const normDoi = normalizeDoi(doi);
  if (!isValidPubBugDoi(normDoi)) {
    return { ok: false, reason: "A valid published DOI is required for fetchpdf fallback." };
  }
  const binPath = findExecutableOnPath("fetchpdf", options.searchPath ?? (process.env.PATH || ""));
  if (!binPath) {
    return { ok: false, reason: "fetchpdf CLI is not installed on PATH." };
  }

  const outDir = await mkdtemp(join(tmpdir(), "thesis-wb-fetchpdf-"));
  const execImpl = options.execFileImpl ?? execFileAsync;
  try {
    const args = ["-o", outDir, "--no-playwright", "--no-cookies", "--tracksource"];
    const email = String(options.unpaywallEmail || "").trim();
    if (email) args.push("--email", email);
    args.push(normDoi);

    await execImpl(binPath, args, { timeout: options.timeoutMs ?? 30_000 });
    const entries = await readdir(outDir).catch(() => []);
    for (const name of entries) {
      if (!name.toLowerCase().endsWith(".pdf")) continue;
      const buf = await readFile(join(outDir, name));
      if (buf.subarray(0, 16).toString("latin1").includes("%PDF-")) {
        return {
          ok: true,
          buffer: buf,
          filename: name,
          pdfUrl: `https://doi.org/${normDoi}`,
          source: "fetchpdf",
        };
      }
    }
    return { ok: false, reason: "fetchpdf did not produce a valid PDF file." };
  } catch (err: unknown) {
    return { ok: false, reason: err instanceof Error ? err.message : String(err) };
  } finally {
    await rm(outDir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function createProjectFromUrl(options: {
  workspaceDir?: string;
  inputUrl: string;
  pubbugBin?: string;
  adapter?: PubBugEngineAdapter;
  fetchImpl?: typeof fetch;
  fetchTimeoutMs?: number;
  openAlexFallback?: boolean | undefined;
  openAlexApiKey?: string | undefined;
  fetchpdfFallback?: boolean | undefined;
  unpaywallEmail?: string | undefined;
  fetchpdfRunner?: (
    doi: string,
    opts: { unpaywallEmail?: string; timeoutMs?: number },
  ) => Promise<FetchPdfFallbackResult>;
  env?: Record<string, string | undefined>;
}) {
  const workspaceDir = options.workspaceDir ?? getDefaultWorkspaceDir();
  const pubbugBin = options.pubbugBin ?? "auto";
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const fetchTimeoutMs = options.fetchTimeoutMs ?? 20_000;
  const env = options.env ?? process.env;
  const fetchpdfRunner = options.fetchpdfRunner ?? runFetchPdfFallback;

  const resolvedOpenAlexKey = String(options.openAlexApiKey ?? env?.OPENALEX_API_KEY ?? "").trim();
  const resolvedUnpaywallEmail = String(
    options.unpaywallEmail ?? env?.UNPAYWALL_EMAIL ?? "",
  ).trim();
  const rawInput = String(options.inputUrl || "").trim();
  const inputLooksBareDoi = !/^https?:\/\//i.test(rawInput) && isValidPubBugDoi(rawInput);
  const initialDoi = inputLooksBareDoi ? normalizeDoi(rawInput) : extractDoiFromUrl(rawInput);
  const normalizedInputUrl = inputLooksBareDoi ? `https://doi.org/${initialDoi}` : rawInput;

  let parsed: URL;
  try {
    parsed = new URL(normalizedInputUrl);
  } catch {
    throw new Error(
      "Please paste a valid web address starting with https:// or a published DOI (10.xxxx/...)",
    );
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Only http:// and https:// dissertation links are supported.");
  }
  if (isBlockedHost(parsed.hostname)) {
    throw new Error("Private/local network URLs cannot be fetched via URL import.");
  }

  const headers = {
    "User-Agent": "ThesisWorkbench/0.1 (local academic reproducibility check)",
    Accept: "application/pdf,text/html;q=0.9,*/*;q=0.8",
  };
  const makeBrowserErr = (msg: string, openUrl: string): BrowserDownloadError => {
    const err = new Error(msg) as BrowserDownloadError;
    err.needsBrowserDownload = true;
    err.openUrl = openUrl;
    return err;
  };
  const fetchWithTimeout = async (url: string, hostLabel: string): Promise<Response> => {
    const opts: RequestInit = { headers, redirect: "follow" };
    if (
      Number.isFinite(fetchTimeoutMs) &&
      fetchTimeoutMs > 0 &&
      typeof AbortSignal?.timeout === "function"
    ) {
      opts.signal = AbortSignal.timeout(fetchTimeoutMs);
    }
    try {
      return await fetchImpl(url, opts);
    } catch (err: unknown) {
      const rec = err as { name?: string; message?: string };
      const isTimeout = Boolean(
        rec &&
          (rec.name === "TimeoutError" ||
            rec.name === "AbortError" ||
            /timed?\s*out/i.test(String(rec.message || ""))),
      );
      throw makeBrowserErr(
        isTimeout
          ? `Timed out waiting for ${hostLabel} (${Math.round(fetchTimeoutMs / 1000)}s). Open the page in your browser, save the PDF, and drop it here.`
          : `Could not reach ${hostLabel} directly. Open the page in your browser, save the PDF, and drop it here.`,
        parsed.href,
      );
    }
  };

  let pdfUrl = parsed.href;
  let pdfBuffer: Buffer | null = null;
  let discoveredTitle = "";
  let discoveredDoi = initialDoi;
  let dispositionName = "";
  let recoverySource = "direct";
  let directError: BrowserDownloadError | null = null;

  try {
    const firstRes = await fetchWithTimeout(parsed.href, parsed.hostname);
    if (!firstRes.ok) {
      const isCf =
        Boolean(firstRes.headers.get("cf-mitigated")) ||
        firstRes.status === 403 ||
        firstRes.status === 401;
      throw makeBrowserErr(
        isCf
          ? `${parsed.hostname} requires a browser check before downloading. Open it in your browser, save the PDF, and drop it here.`
          : `Could not download from ${parsed.hostname} (HTTP ${firstRes.status}). Save the PDF in your browser and drop it here.`,
        parsed.href,
      );
    }

    const ct = String(firstRes.headers.get("content-type") || "").toLowerCase();
    const cdName = extractDispositionFilename(firstRes.headers.get("content-disposition"));
    pdfUrl = firstRes.url || parsed.href;
    try {
      if (isBlockedHost(new URL(pdfUrl).hostname)) {
        throw new Error("Redirect target points to a blocked local address.");
      }
    } catch (err: unknown) {
      if (err instanceof Error && /blocked local address/i.test(err.message)) throw err;
    }
    if (!discoveredDoi) discoveredDoi = extractDoiFromUrl(pdfUrl);
    dispositionName = cdName;

    const isBinaryCandidate =
      ct.includes("application/pdf") ||
      ct.includes("application/octet-stream") ||
      pdfUrl.toLowerCase().endsWith(".pdf") ||
      cdName.toLowerCase().endsWith(".pdf");

    const fetchDiscoveredHtmlPdf = async (html: string): Promise<void> => {
      const found = discoverPdfFromHtml(html, pdfUrl);
      discoveredTitle = found.title;
      if (!discoveredDoi) discoveredDoi = extractDoiFromUrl(pdfUrl, html);
      if (!found.pdfUrl) {
        throw makeBrowserErr(
          `No direct PDF link found on ${parsed.hostname}. Open the page in your browser, save the PDF, and drop it here.`,
          parsed.href,
        );
      }
      const targetParsed = new URL(found.pdfUrl);
      if (isBlockedHost(targetParsed.hostname)) {
        throw new Error("Resolved PDF link points to a blocked local address.");
      }
      const pdfRes = await fetchWithTimeout(targetParsed.href, targetParsed.hostname);
      if (!pdfRes.ok) {
        const isCf =
          Boolean(pdfRes.headers.get("cf-mitigated")) ||
          pdfRes.status === 403 ||
          pdfRes.status === 401;
        throw makeBrowserErr(
          isCf
            ? `${targetParsed.hostname} requires a human browser check before downloading PDFs. Click below to open the page, save the PDF, and drop it here.`
            : `Server returned HTTP ${pdfRes.status}. Open the page in your browser, save the PDF, and drop it here.`,
          parsed.href,
        );
      }
      pdfUrl = pdfRes.url || targetParsed.href;
      if (isBlockedHost(new URL(pdfUrl).hostname)) {
        throw new Error("Redirect target points to a blocked local address.");
      }
      dispositionName =
        extractDispositionFilename(pdfRes.headers.get("content-disposition")) || dispositionName;
      pdfBuffer = Buffer.from(await pdfRes.arrayBuffer());
    };

    if (isBinaryCandidate && typeof firstRes.arrayBuffer === "function") {
      const rawBuf = Buffer.from(await firstRes.arrayBuffer());
      const looksPdf = rawBuf.subarray(0, 16).toString("latin1").includes("%PDF-");
      if (
        looksPdf ||
        ct.includes("application/pdf") ||
        pdfUrl.toLowerCase().endsWith(".pdf") ||
        cdName.toLowerCase().endsWith(".pdf")
      ) {
        pdfBuffer = rawBuf;
      } else {
        await fetchDiscoveredHtmlPdf(rawBuf.toString("utf8"));
      }
    } else {
      await fetchDiscoveredHtmlPdf(await firstRes.text());
    }

    if (pdfBuffer) {
      const headStr = pdfBuffer.subarray(0, 16).toString("latin1");
      if (!headStr.includes("%PDF-")) {
        pdfBuffer = null;
        throw makeBrowserErr(
          `${parsed.hostname} returned a web page instead of a PDF (likely a login or browser check). Open it in your browser, save the PDF, and drop it here.`,
          parsed.href,
        );
      }
    }
  } catch (err: unknown) {
    const bErr = err as BrowserDownloadError;
    if (!bErr || !bErr.needsBrowserDownload) throw err;
    directError = bErr;
  }

  const offlineLocked = String(env?.PUBBUG_OFFLINE_ONLY || "") === "1";
  const allowOpenAlex =
    !offlineLocked &&
    isValidPubBugDoi(discoveredDoi) &&
    (options.openAlexFallback === true ||
      (options.openAlexFallback !== false &&
        (inputLooksBareDoi ||
          parsed.hostname.toLowerCase() === "doi.org" ||
          parsed.hostname.toLowerCase() === "dx.doi.org" ||
          String(env?.PUBBUG_OPENALEX_FALLBACK || "") === "1")));

  if (!pdfBuffer && allowOpenAlex) {
    const oa = await resolveOpenAlexPdfCandidates(discoveredDoi, {
      fetchImpl,
      fetchTimeoutMs: Math.min(fetchTimeoutMs, 12_000),
      openAlexApiKey: resolvedOpenAlexKey,
    });
    if (!discoveredTitle && oa.title) discoveredTitle = oa.title;
    for (const candidate of oa.candidates) {
      try {
        const res = await fetchWithTimeout(candidate.url, new URL(candidate.displayUrl).hostname);
        if (!res?.ok || typeof res.arrayBuffer !== "function") continue;
        const resolvedUrl = res.url || candidate.displayUrl;
        if (!isSafeExternalHttpUrl(resolvedUrl)) continue;
        const buf = Buffer.from(await res.arrayBuffer());
        if (!buf.subarray(0, 16).toString("latin1").includes("%PDF-")) continue;
        pdfBuffer = buf;
        pdfUrl = candidate.source === "openalex_content" ? candidate.displayUrl : resolvedUrl;
        dispositionName =
          extractDispositionFilename(res.headers?.get?.("content-disposition")) || dispositionName;
        recoverySource = candidate.source;
        break;
      } catch {
        // Try next candidate cleanly
      }
    }
  }

  const allowFetchPdf =
    !offlineLocked &&
    isValidPubBugDoi(discoveredDoi) &&
    (options.fetchpdfFallback === true ||
      (options.fetchpdfFallback !== false && String(env?.PUBBUG_FETCHPDF_FALLBACK || "") === "1"));

  if (!pdfBuffer && allowFetchPdf && typeof fetchpdfRunner === "function") {
    const recovered = await fetchpdfRunner(discoveredDoi, {
      unpaywallEmail: resolvedUnpaywallEmail,
      timeoutMs: Math.max(fetchTimeoutMs, 20_000),
    });
    if (recovered?.ok && recovered.buffer) {
      const buf = Buffer.from(recovered.buffer);
      if (buf.subarray(0, 16).toString("latin1").includes("%PDF-")) {
        pdfBuffer = buf;
        pdfUrl = recovered.pdfUrl || `https://doi.org/${discoveredDoi}`;
        dispositionName = recovered.filename || dispositionName;
        recoverySource = recovered.source || "fetchpdf";
      }
    }
  }

  if (!pdfBuffer) {
    throw (
      directError ||
      makeBrowserErr(
        `Could not retrieve PDF from ${parsed.hostname}. Save the PDF in your browser and drop it here.`,
        parsed.href,
      )
    );
  }

  const fallbackName = `${slugifyName(discoveredTitle || dispositionName || basename(new URL(pdfUrl).pathname) || "dissertation")}.pdf`;
  const result = await createProjectFromUpload({
    workspaceDir,
    filename: fallbackName,
    buffer: pdfBuffer,
    title: discoveredTitle || fallbackName.replace(/\.pdf$/i, ""),
    ...(discoveredDoi ? { doi: discoveredDoi } : {}),
    mode: "external_replication",
    pubbugBin,
    ...(options.adapter ? { adapter: options.adapter } : {}),
  });

  return {
    ...result,
    sourceUrl: parsed.href,
    pdfUrl,
    recoverySource,
  };
}

export async function deleteLocalProject(options: {
  workspaceDir?: string;
  targetDir: string;
}): Promise<{ deleted: string }> {
  const hub = resolve(options.workspaceDir ?? getDefaultWorkspaceDir());
  const abs = resolve(String(options.targetDir || ""));
  const rel = relative(hub, abs);
  if (
    !rel ||
    isAbsolute(rel) ||
    rel.startsWith("..") ||
    rel.includes("../") ||
    rel.includes("..\\")
  ) {
    throw new Error("Only local projects inside your Thesis Workbench workspace can be deleted.");
  }
  await rm(abs, { recursive: true, force: true });
  return { deleted: abs };
}

export async function clearAllLocalProjects(
  options: { workspaceDir?: string } = {},
): Promise<{ deletedCount: number }> {
  const hub = resolve(options.workspaceDir ?? getDefaultWorkspaceDir());
  if (!existsSync(hub)) return { deletedCount: 0 };
  const entries = await readdir(hub, { withFileTypes: true }).catch(() => []);
  let deletedCount = 0;
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
    await rm(join(hub, entry.name), { recursive: true, force: true });
    deletedCount++;
  }
  return { deletedCount };
}

export async function clearProjectCache(projectDir: string): Promise<{ cleared: string }> {
  const abs = resolve(projectDir);
  for (const dirName of [STATE_DIRNAME, ".thesis-check"]) {
    const cacheDir = join(abs, dirName);
    if (existsSync(cacheDir)) {
      await rm(cacheDir, { recursive: true, force: true });
    }
  }
  return { cleared: abs };
}
