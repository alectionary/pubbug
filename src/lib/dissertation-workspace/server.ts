import { execFile, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { delimiter, dirname, extname, isAbsolute, join, relative, resolve } from "node:path";
import { promisify } from "node:util";
import { applyBundle, buildAiHelperPrompt, extractBundleFromText } from "./ai-helper";
import {
  buildClientCopyPrompt,
  detectAiBackends,
  runAutonomousAnalysis,
  saveSettings,
  type RunAutonomousOptions,
} from "./ai-runner";
import { DEFAULT_DOSSIER_FILENAME, exportDossier, generateDossierMarkdown } from "./dossier";
import { findPubBugRepoRoot } from "./engine-info";
import {
  generateCodecheckCertificateHtml,
  generateCodecheckYaml,
  generateSsdeReadmeMarkdown,
} from "./exporters";
import { sha256File } from "./hash-graph";
import {
  clearAllLocalProjects,
  clearProjectCache,
  createProjectFromUpload,
  createProjectFromUrl,
  deleteLocalProject,
  getDefaultWorkspaceDir,
  listHubProjects,
} from "./hub";
import {
  loadManifest,
  MANIFEST_FILENAME,
  saveManifest,
  STATE_DIRNAME,
  VALID_DISAGREEMENT_STATUSES,
  VALID_MODES,
} from "./manifest";
import { NodeWorkspaceStore } from "./node-workspace-store";
import {
  getProjectStatus,
  rehearseDeclaredJob,
  runChecks,
  runDeclaredJob,
  runProjectPreflight,
  verifyChapter,
} from "./orchestrator";
import {
  buildPubBugHandoff,
  buildPubBugScreenHandoff,
  extractProjectReferenceIdentifiersFromStore,
  isValidPubBugDoi,
  normalizeDoi,
} from "./pubbug-handoff";
import type {
  BlockerEntry,
  CheckFinding,
  DisagreementEntry,
  DisagreementStatus,
  IncomingBundle,
  PubBugEngineAdapter,
  WorkflowMode,
} from "./types";

const execFileAsync = promisify(execFile);

function resolveDefaultUiHtmlPath(): string {
  if (typeof __dirname === "string" && __dirname) {
    const localCandidate = join(__dirname, "ui.html");
    if (existsSync(localCandidate)) return localCandidate;
  }
  return join(findPubBugRepoRoot(), "src", "lib", "dissertation-workspace", "ui.html");
}

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PDF_MAGIC = Buffer.from("%PDF-", "ascii");
const LOOPBACK_HOST_RE = /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/i;

interface RenderError extends Error {
  code?: string;
  totalPages?: number;
}

interface PdfRendererOptions {
  searchPath?: string;
  disableMacPdfKit?: boolean;
  timeoutMs?: number;
}

interface AiRunState {
  id: string;
  projectDir: string | null;
  state: string;
  backend: string;
  backendName: string;
  startedAt: number;
  finishedAt: number | null;
  message: string;
  summary: string;
  applied?: unknown;
  logs: Array<{ t: number; text: string }>;
  error: string;
}

function normalizeLoopbackHost(raw: unknown): string {
  return String(raw || "").trim().toLowerCase();
}

function validateLoopbackRequest(
  req: IncomingMessage,
  pathname: string,
  csrfToken: string,
): string | null {
  const hostHeader = normalizeLoopbackHost(req.headers?.host);
  if (hostHeader && !LOOPBACK_HOST_RE.test(hostHeader)) {
    return "Forbidden host header";
  }

  const originHeader = String(req.headers?.origin || "").trim();
  if (originHeader) {
    let parsedOrigin: URL;
    try {
      parsedOrigin = new URL(originHeader);
    } catch {
      return "Forbidden cross-origin request";
    }
    const originHost = normalizeLoopbackHost(parsedOrigin.host);
    if (parsedOrigin.protocol !== "http:" || !LOOPBACK_HOST_RE.test(originHost)) {
      return "Forbidden cross-origin request";
    }
    if (hostHeader && originHost !== hostHeader) {
      return "Origin does not match Host header";
    }
  }

  const secFetchSite = String(req.headers?.["sec-fetch-site"] || "").trim().toLowerCase();
  if (secFetchSite === "cross-site") {
    return "Forbidden cross-site request";
  }

  const method = String(req.method || "GET").toUpperCase();
  const isMutating = method !== "GET" && method !== "HEAD" && method !== "OPTIONS";
  const isApiRoute = pathname.startsWith("/api/");
  const suppliedToken = String(req.headers?.["x-pubbug"] || "").trim();
  if (isMutating || (isApiRoute && originHeader)) {
    if (!csrfToken || suppliedToken !== csrfToken) {
      return "Missing or invalid X-PubBug CSRF token";
    }
  }

  return null;
}

const MAC_PDFKIT_RENDER_SWIFT = `import Foundation
import PDFKit
import AppKit

let args = CommandLine.arguments
guard args.count >= 4, let pageNum = Int(args[2]), pageNum >= 1 else {
  fputs("INVALID_ARGS\\n", stderr)
  exit(2)
}
let pdfUrl = URL(fileURLWithPath: args[1])
let outUrl = URL(fileURLWithPath: args[3])
guard let doc = PDFDocument(url: pdfUrl) else {
  fputs("INVALID_PDF\\n", stderr)
  exit(4)
}
if pageNum > doc.pageCount {
  fputs("PAGE_OUT_OF_RANGE:\\(doc.pageCount)\\n", stderr)
  exit(3)
}
guard let page = doc.page(at: pageNum - 1) else {
  fputs("PAGE_OUT_OF_RANGE:\\(doc.pageCount)\\n", stderr)
  exit(3)
}
let bounds = page.bounds(for: .mediaBox)
let scale: CGFloat = 2.0
let width = max(1, Int(ceil(bounds.width * scale)))
let height = max(1, Int(ceil(bounds.height * scale)))
guard let rep = NSBitmapImageRep(
  bitmapDataPlanes: nil,
  pixelsWide: width,
  pixelsHigh: height,
  bitsPerSample: 8,
  samplesPerPixel: 4,
  hasAlpha: true,
  isPlanar: false,
  colorSpaceName: .deviceRGB,
  bytesPerRow: 0,
  bitsPerPixel: 0
) else {
  fputs("BITMAP_ERROR\\n", stderr)
  exit(5)
}
NSGraphicsContext.saveGraphicsState()
if let ctx = NSGraphicsContext(bitmapImageRep: rep) {
  NSGraphicsContext.current = ctx
  let cg = ctx.cgContext
  cg.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
  cg.fill(CGRect(x: 0, y: 0, width: width, height: height))
  cg.scaleBy(x: scale, y: scale)
  cg.translateBy(x: -bounds.origin.x, y: -bounds.origin.y)
  page.draw(with: .mediaBox, to: cg)
  ctx.flushGraphics()
}
NSGraphicsContext.restoreGraphicsState()
guard let pngData = rep.representation(using: .png, properties: [:]) else {
  fputs("PNG_ENCODE_ERROR\\n", stderr)
  exit(6)
}
try pngData.write(to: outUrl)
`;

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

async function isValidPngFile(filePath: string): Promise<boolean> {
  try {
    const buf = await readFile(filePath);
    return buf.length >= 8 && buf.subarray(0, 8).equals(PNG_MAGIC);
  } catch {
    return false;
  }
}

async function renderPdfPageToPng(
  pdfAbsPath: string,
  pageNum: number,
  outPngPath: string,
  options: PdfRendererOptions = {},
): Promise<{ renderer: string }> {
  const searchPath = options.searchPath ?? (process.env.PATH || "");
  const disableMacPdfKit = Boolean(options.disableMacPdfKit);
  const timeoutMs = options.timeoutMs ?? 30_000;
  const cacheDir = dirname(outPngPath);
  await mkdir(cacheDir, { recursive: true });
  const token = `${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  const tmpPrefix = join(cacheDir, `.render-${token}`);
  const tmpPng = `${tmpPrefix}.png`;
  let lastRenderErr: { code: string; message: string } | null = null;

  try {
    const pdftoppmBin = findExecutableOnPath("pdftoppm", searchPath);
    if (pdftoppmBin) {
      try {
        await execFileAsync(
          pdftoppmBin,
          [
            "-png",
            "-r",
            "144",
            "-f",
            String(pageNum),
            "-l",
            String(pageNum),
            "-singlefile",
            pdfAbsPath,
            tmpPrefix,
          ],
          { timeout: timeoutMs },
        );
        if (await isValidPngFile(tmpPng)) {
          await rename(tmpPng, outPngPath);
          return { renderer: "pdftoppm" };
        }
        lastRenderErr = {
          code: "page_out_of_range",
          message: `Page ${pageNum} does not exist in this PDF.`,
        };
      } catch (err: unknown) {
        const rec = err as { code?: string };
        if (rec?.code !== "ENOENT" && rec?.code !== "EPERM" && rec?.code !== "EACCES") {
          lastRenderErr = {
            code: "page_out_of_range",
            message: `Page ${pageNum} could not be rendered. Check that this page number exists in the PDF.`,
          };
        }
      }
      await rm(tmpPng, { force: true }).catch(() => {});
    }

    const gsBin = findExecutableOnPath("gs", searchPath);
    if (gsBin && !lastRenderErr) {
      try {
        await execFileAsync(
          gsBin,
          [
            "-dSAFER",
            "-dBATCH",
            "-dNOPAUSE",
            "-dQUIET",
            "-sDEVICE=png16m",
            "-r144",
            `-dFirstPage=${pageNum}`,
            `-dLastPage=${pageNum}`,
            `-sOutputFile=${tmpPng}`,
            pdfAbsPath,
          ],
          { timeout: timeoutMs },
        );
        if (await isValidPngFile(tmpPng)) {
          await rename(tmpPng, outPngPath);
          return { renderer: "gs" };
        }
        lastRenderErr = {
          code: "page_out_of_range",
          message: `Page ${pageNum} does not exist in this PDF.`,
        };
      } catch (err: unknown) {
        const rec = err as { code?: string };
        if (rec?.code !== "ENOENT" && rec?.code !== "EPERM" && rec?.code !== "EACCES") {
          lastRenderErr = {
            code: "page_out_of_range",
            message: `Page ${pageNum} could not be rendered. Check that this page number exists in the PDF.`,
          };
        }
      }
      await rm(tmpPng, { force: true }).catch(() => {});
    }

    if (
      process.platform === "darwin" &&
      !disableMacPdfKit &&
      !lastRenderErr &&
      existsSync("/usr/bin/swift")
    ) {
      const swiftScript = join(cacheDir, ".render-pdf-page.swift");
      const moduleCacheDir = join(tmpdir(), "thesis-workbench-swift-module-cache");
      await mkdir(moduleCacheDir, { recursive: true }).catch(() => {});
      await writeFile(swiftScript, MAC_PDFKIT_RENDER_SWIFT, "utf8");
      try {
        await execFileAsync(
          "/usr/bin/swift",
          ["-module-cache-path", moduleCacheDir, swiftScript, pdfAbsPath, String(pageNum), tmpPng],
          { timeout: timeoutMs },
        );
        if (await isValidPngFile(tmpPng)) {
          await rename(tmpPng, outPngPath);
          return { renderer: "pdfkit" };
        }
      } catch (err: unknown) {
        const rec = err as { code?: string; stderr?: string };
        const stderr = String(rec?.stderr || "");
        const oorMatch = stderr.match(/PAGE_OUT_OF_RANGE:(\d+)/);
        if (oorMatch) {
          const totalPages = Number(oorMatch[1]);
          const e = new Error(
            `Page ${pageNum} does not exist in this PDF (${totalPages} page${totalPages === 1 ? "" : "s"} total).`,
          ) as RenderError;
          e.code = "page_out_of_range";
          e.totalPages = totalPages;
          throw e;
        }
        if (stderr.includes("INVALID_PDF")) {
          const e = new Error("This file could not be opened as a valid PDF.") as RenderError;
          e.code = "invalid_pdf";
          throw e;
        }
        if (rec?.code !== "ENOENT" && rec?.code !== "EPERM" && rec?.code !== "EACCES") {
          lastRenderErr = {
            code: "render_failed",
            message: "Could not render this PDF page preview locally.",
          };
        }
      }
      await rm(tmpPng, { force: true }).catch(() => {});
    }

    if (lastRenderErr) {
      const e = new Error(lastRenderErr.message) as RenderError;
      e.code = lastRenderErr.code;
      throw e;
    }

    const unavail = new Error(
      "Printed page preview is not available on this computer because no local PDF renderer (pdftoppm, Ghostscript, or macOS PDFKit) was found.",
    ) as RenderError;
    unavail.code = "pdf_renderer_unavailable";
    throw unavail;
  } finally {
    await rm(tmpPng, { force: true }).catch(() => {});
  }
}

const ASSET_MIME = new Map<string, string>([
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".svg", "image/svg+xml"],
  [".webp", "image/webp"],
  [".pdf", "application/pdf"],
]);

const TEXT_PREVIEW_EXTS = new Set([
  ".csv",
  ".tsv",
  ".md",
  ".txt",
  ".tex",
  ".r",
  ".py",
  ".yaml",
  ".yml",
  ".json",
]);

function resolveSafeProjectPath(
  rootDir: string,
  relPath: string,
): { full: string; rel: string } | null {
  if (!relPath || typeof relPath !== "string") return null;
  const cleaned = relPath.replace(/^\/+/, "");
  const full = resolve(rootDir, cleaned);
  const rel = relative(rootDir, full);
  if (
    !rel ||
    isAbsolute(rel) ||
    rel.startsWith("..") ||
    rel.includes("..\\") ||
    rel.includes("../")
  ) {
    return null;
  }
  return { full, rel: rel.split("\\").join("/") };
}

function parseDelimited(text: string, sep = ","): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  const src = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i] ?? "";
    if (inQuotes) {
      if (ch === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === sep) {
      row.push(field);
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (row.some((cell) => cell.length > 0)) rows.push(row);
  }
  return rows;
}

function sendJson(res: ServerResponse, statusCode: number, payload: unknown): void {
  const body = JSON.stringify(payload, null, 2);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
    total += buf.length;
    if (total > 1024 * 1024) throw new Error("Request body too large");
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
}

async function readRawBody(req: IncomingMessage, maxBytes = 50 * 1024 * 1024): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
    total += buf.length;
    if (total > maxBytes) {
      throw new Error(`File exceeds ${Math.round(maxBytes / (1024 * 1024))} MB limit`);
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

export interface WorkbenchHandlerOptions {
  pubbugBin?: string;
  adapter?: PubBugEngineAdapter;
  workspaceDir?: string;
  examplesDir?: string | null;
  uiHtmlPath?: string;
  startOnHub?: boolean;
  settingsPath?: string;
  fetchImpl?: typeof fetch;
  aiRunnerOptions?: Partial<RunAutonomousOptions>;
  pdfRendererOptions?: PdfRendererOptions;
  apiPrefix?: string;
  csrfToken?: string;
}

export type WorkbenchRequestHandler = ((
  req: IncomingMessage,
  res: ServerResponse,
) => Promise<void>) & { csrfToken: string };

async function persistAiRun(dir: string | null, runObj: AiRunState | null): Promise<void> {
  if (!dir || !runObj) return;
  try {
    const stateDir = join(dir, STATE_DIRNAME);
    await mkdir(stateDir, { recursive: true });
    await writeFile(join(stateDir, "ai-run.json"), JSON.stringify(runObj, null, 2), "utf8");
  } catch {
    // non-fatal
  }
}

async function clearPersistedAiRun(dir: string | null): Promise<void> {
  if (!dir) return;
  try {
    await rm(join(dir, STATE_DIRNAME, "ai-run.json"), { force: true });
  } catch {
    // non-fatal
  }
}

async function loadPersistedAiRun(dir: string | null): Promise<AiRunState | null> {
  if (!dir) return null;
  try {
    const raw = await readFile(join(dir, STATE_DIRNAME, "ai-run.json"), "utf8");
    const parsed = JSON.parse(raw) as AiRunState;
    if (parsed && parsed.state === "running") {
      parsed.state = "interrupted";
      parsed.message =
        "Previous server session restarted before this run finished. Click Run with AI to re-run.";
      parsed.finishedAt = parsed.finishedAt || Date.now();
    }
    return parsed;
  } catch {
    return null;
  }
}

export function createWorkbenchHandler(
  projectDir: string | null | undefined,
  options: WorkbenchHandlerOptions = {},
): WorkbenchRequestHandler {
  const pubbugBin = options.pubbugBin;
  const adapter = options.adapter;
  const workspaceDir = options.workspaceDir ?? getDefaultWorkspaceDir();
  const uiHtmlPath = options.uiHtmlPath ?? resolveDefaultUiHtmlPath();
  const startOnHub = Boolean(options.startOnHub);
  const settingsPath = options.settingsPath;
  const fetchImpl = options.fetchImpl;
  const aiRunnerOptions = options.aiRunnerOptions ?? {};
  const pdfRendererOptions = options.pdfRendererOptions ?? {};
  const csrfToken = options.csrfToken ?? randomBytes(24).toString("hex");
  const cleanApiPrefix = String(options.apiPrefix || "/api").replace(/\/+$/, "") || "/api";
  const hubListOpts =
    options.examplesDir !== undefined ? { examplesDir: options.examplesDir } : {};

  let rootDir: string | null = projectDir ? resolve(projectDir) : null;
  if (rootDir && !existsSync(join(rootDir, MANIFEST_FILENAME))) {
    rootDir = null;
  }
  const hubDir = resolve(workspaceDir);
  let activeAiRun: AiRunState | null = null;
  let activeAiChild: ChildProcess | null = null;
  let processingInbox = false;

  async function processInboxIfPresent(dir: string | null): Promise<AiRunState | null> {
    if (!dir || processingInbox) return null;
    const inboxDir = join(dir, STATE_DIRNAME, "inbox");
    if (!existsSync(inboxDir)) return null;
    processingInbox = true;
    try {
      const entries = await readdir(inboxDir, { withFileTypes: true }).catch(() => []);
      const jsonFiles = entries
        .filter((e) => e.isFile() && e.name.toLowerCase().endsWith(".json"))
        .map((e) => e.name)
        .toSorted();
      if (jsonFiles.length === 0) return null;

      const processedDir = join(inboxDir, "processed");
      await mkdir(processedDir, { recursive: true });
      let lastApplied: AiRunState | null = null;
      for (const fname of jsonFiles) {
        const srcPath = join(inboxDir, fname);
        try {
          const raw = await readFile(srcPath, "utf8");
          const bundle = extractBundleFromText(raw);
          const applied = await applyBundle(dir, bundle, {
            ...(pubbugBin ? { pubbugBin } : {}),
            ...(adapter ? { adapter } : {}),
            backendName: "External AI Client (Auto-Synced)",
            rawResponseText: raw,
          });
          await rename(srcPath, join(processedDir, `${Date.now()}-${fname}`));
          const now = Date.now();
          activeAiRun = {
            id: `inbox-${now}`,
            projectDir: dir,
            state: "done",
            backend: "external_client",
            backendName: "External AI Client (Auto-Synced)",
            startedAt: now,
            finishedAt: now,
            message: `Auto-imported ${fname}: ${applied.applied.summary}`,
            summary: applied.applied.summary,
            applied: applied.applied,
            logs: [
              { t: 0, text: `Detected ${fname} in ${STATE_DIRNAME}/inbox/` },
              {
                t: 0,
                text: `Applied updates, ran offline PubBug checks & refreshed report: ${applied.applied.summary}`,
              },
            ],
            error: "",
          };
          await persistAiRun(dir, activeAiRun);
          lastApplied = activeAiRun;
        } catch (err: unknown) {
          const st = await stat(srcPath).catch(() => null);
          if (st && Date.now() - st.mtimeMs > 5000) {
            await rename(srcPath, join(processedDir, `failed-${Date.now()}-${fname}`)).catch(
              () => {},
            );
            const now = Date.now();
            const errMsg = err instanceof Error ? err.message : String(err);
            activeAiRun = {
              id: `inbox-err-${now}`,
              projectDir: dir,
              state: "error",
              backend: "external_client",
              backendName: "External AI Client",
              startedAt: now,
              finishedAt: now,
              message: `Could not apply ${fname}: ${errMsg}`,
              summary: "",
              logs: [{ t: 0, text: `Error applying ${fname}: ${errMsg}` }],
              error: errMsg,
            };
          }
        }
      }
      return lastApplied;
    } finally {
      processingInbox = false;
    }
  }

  const handler = (async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    if (typeof res.setHeader === "function") {
      res.setHeader("X-Content-Type-Options", "nosniff");
    }
    const rawUrl = new URL(req.url || "/", "http://127.0.0.1");
    const pathname =
      cleanApiPrefix !== "/api" && rawUrl.pathname.startsWith(`${cleanApiPrefix}/`)
        ? `/api${rawUrl.pathname.slice(cleanApiPrefix.length)}`
        : cleanApiPrefix !== "/api" && rawUrl.pathname.startsWith("/api/")
          ? "/__unmounted__"
          : rawUrl.pathname;
    const url = { pathname, searchParams: rawUrl.searchParams };
    const authError = validateLoopbackRequest(req, pathname, csrfToken);
    if (authError) {
      sendJson(res, 403, { error: authError });
      return;
    }
    try {
      if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
        const rawHtml = await readFile(uiHtmlPath, "utf8");
        const metaTag = `<meta name="pubbug-csrf" content="${csrfToken}" />`;
        const html = rawHtml.includes("</head>")
          ? rawHtml.replace("</head>", `  ${metaTag}\n</head>`)
          : `${metaTag}\n${rawHtml}`;
        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
        });
        res.end(html);
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/hub/projects") {
        const projects = await listHubProjects({
          workspaceDir: hubDir,
          activeDir: rootDir,
          ...hubListOpts,
        });
        const hasLiveRun = Boolean(activeAiRun && activeAiRun.state === "running");
        sendJson(res, 200, {
          startOnHub: hasLiveRun ? false : Boolean(startOnHub || !rootDir),
          activeDir: rootDir,
          workspaceDir: hubDir,
          projects,
        });
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/hub/delete") {
        const body = await readJsonBody(req);
        if (body.all === true) {
          const resClear = await clearAllLocalProjects({ workspaceDir: hubDir });
          if (rootDir && !relative(hubDir, rootDir).startsWith("..")) rootDir = null;
          const projects = await listHubProjects({
            workspaceDir: hubDir,
            activeDir: rootDir,
            ...hubListOpts,
          });
          sendJson(res, 200, { ok: true, ...resClear, projects });
          return;
        }
        const resDel = await deleteLocalProject({
          workspaceDir: hubDir,
          targetDir: String(body.dir || ""),
        });
        if (rootDir && resolve(rootDir) === resDel.deleted) rootDir = null;
        const projects = await listHubProjects({
          workspaceDir: hubDir,
          activeDir: rootDir,
          ...hubListOpts,
        });
        sendJson(res, 200, { ok: true, ...resDel, projects });
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/clear-cache") {
        if (!rootDir) {
          sendJson(res, 400, { error: "No active project" });
          return;
        }
        await clearProjectCache(rootDir);
        if (activeAiRun && activeAiRun.projectDir === rootDir && activeAiRun.state !== "running") {
          activeAiRun = null;
        }
        const status = await getProjectStatus(rootDir);
        sendJson(res, 200, { ok: true, status });
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/hub/open") {
        const body = await readJsonBody(req);
        const target = body.dir ? resolve(String(body.dir)) : null;
        if (!target || !existsSync(join(target, MANIFEST_FILENAME))) {
          sendJson(res, 404, {
            error: `Selected folder does not contain a ${MANIFEST_FILENAME} project`,
          });
          return;
        }
        rootDir = target;
        const status = await getProjectStatus(rootDir);
        sendJson(res, 200, { ok: true, activeDir: rootDir, status });
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/hub/upload") {
        const rawName = req.headers?.["x-filename"]
          ? decodeURIComponent(String(req.headers["x-filename"]))
          : "dissertation.pdf";
        const rawTitle = req.headers?.["x-title"]
          ? decodeURIComponent(String(req.headers["x-title"]))
          : "";
        const buffer = await readRawBody(req, 50 * 1024 * 1024);
        const created = await createProjectFromUpload({
          workspaceDir: hubDir,
          filename: rawName,
          buffer,
          ...(rawTitle ? { title: rawTitle } : {}),
          pubbugBin: pubbugBin || "auto",
          ...(adapter ? { adapter } : {}),
        });
        rootDir = created.projectDir;
        const status = await getProjectStatus(rootDir);
        sendJson(res, 200, { ok: true, activeDir: rootDir, status, report: created.report });
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/hub/import-url") {
        const body = await readJsonBody(req);
        try {
          const created = await createProjectFromUrl({
            workspaceDir: hubDir,
            inputUrl: String(body.url || ""),
            pubbugBin: pubbugBin || "auto",
            ...(adapter ? { adapter } : {}),
            ...(fetchImpl ? { fetchImpl } : {}),
            ...(typeof body.openAlexFallback === "boolean"
              ? { openAlexFallback: body.openAlexFallback }
              : {}),
            ...(typeof body.fetchpdfFallback === "boolean"
              ? { fetchpdfFallback: body.fetchpdfFallback }
              : {}),
          });
          rootDir = created.projectDir;
          const status = await getProjectStatus(rootDir);
          sendJson(res, 200, {
            ok: true,
            activeDir: rootDir,
            sourceUrl: created.sourceUrl,
            pdfUrl: created.pdfUrl,
            recoverySource: created.recoverySource || "direct",
            status,
            report: created.report,
          });
        } catch (err: unknown) {
          const rec = err as { needsBrowserDownload?: boolean; openUrl?: string; message?: string };
          if (rec && rec.needsBrowserDownload) {
            sendJson(res, 422, {
              error: rec.message || "Download requires a browser check.",
              needsBrowserDownload: true,
              openUrl: rec.openUrl || body.url,
            });
            return;
          }
          throw err;
        }
        return;
      }

      if (!rootDir) {
        sendJson(res, 200, { noProject: true, startOnHub: true });
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/asset") {
        const reqPath = url.searchParams.get("path") || "";
        const safe = resolveSafeProjectPath(rootDir, reqPath);
        if (!safe) {
          sendJson(res, 403, { error: "Path must stay inside the local dissertation folder" });
          return;
        }
        const mime = ASSET_MIME.get(extname(safe.full).toLowerCase());
        if (!mime) {
          sendJson(res, 400, { error: "Unsupported asset file type" });
          return;
        }
        try {
          const data = await readFile(safe.full);
          res.writeHead(200, { "Content-Type": mime, "Cache-Control": "no-store" });
          res.end(data);
        } catch {
          sendJson(res, 404, { error: `Asset not found: ${safe.rel}` });
        }
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/preview") {
        const reqPath = url.searchParams.get("path") || "";
        const safe = resolveSafeProjectPath(rootDir, reqPath);
        if (!safe) {
          sendJson(res, 403, { error: "Path must stay inside the local dissertation folder" });
          return;
        }
        const ext = extname(safe.full).toLowerCase();
        if (ext === ".pdf") {
          sendJson(res, 200, {
            kind: "pdf",
            path: safe.rel,
            assetUrl: `${cleanApiPrefix}/asset?path=${encodeURIComponent(safe.rel)}`,
          });
          return;
        }
        if (!TEXT_PREVIEW_EXTS.has(ext)) {
          sendJson(res, 400, { error: `Preview not supported for ${ext || "binary"} files` });
          return;
        }
        try {
          const raw = await readFile(safe.full, "utf8");
          if (ext === ".csv" || ext === ".tsv") {
            const parsed = parseDelimited(raw, ext === ".tsv" ? "\t" : ",");
            sendJson(res, 200, {
              kind: "table",
              path: safe.rel,
              headers: parsed[0] || [],
              rows: parsed.slice(1, 201),
              totalRows: Math.max(0, parsed.length - 1),
            });
          } else {
            sendJson(res, 200, {
              kind: "text",
              path: safe.rel,
              content: raw.slice(0, 64_000),
              truncated: raw.length > 64_000,
            });
          }
        } catch {
          sendJson(res, 404, { error: `File not found: ${safe.rel}` });
        }
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/page-preview") {
        const reqFile = url.searchParams.get("file") || "";
        if (!reqFile.trim()) {
          sendJson(res, 400, { error: "A PDF file path is required." });
          return;
        }
        const safe = resolveSafeProjectPath(rootDir, reqFile);
        if (!safe) {
          sendJson(res, 403, { error: "File path must stay inside the local dissertation folder." });
          return;
        }
        if (extname(safe.full).toLowerCase() !== ".pdf") {
          sendJson(res, 400, { error: "Page previews are only available for PDF files." });
          return;
        }
        const rawPage = String(url.searchParams.get("page") || "").trim();
        if (!/^[1-9]\d*$/.test(rawPage)) {
          sendJson(res, 400, { error: "Page number must be a whole number starting at 1." });
          return;
        }
        const pageNum = Number(rawPage);
        if (!Number.isSafeInteger(pageNum) || pageNum > 100_000) {
          sendJson(res, 400, { error: "Page number is out of range." });
          return;
        }
        if (!existsSync(safe.full)) {
          sendJson(res, 404, { error: `PDF file not found: ${safe.rel}` });
          return;
        }
        try {
          const [realRoot, realTarget] = await Promise.all([
            realpath(rootDir),
            realpath(safe.full),
          ]);
          const realRel = relative(realRoot, realTarget);
          if (!realRel || isAbsolute(realRel) || realRel.startsWith("..")) {
            sendJson(res, 403, {
              error: "File path must stay inside the local dissertation folder.",
            });
            return;
          }
        } catch {
          sendJson(res, 404, { error: `PDF file not found: ${safe.rel}` });
          return;
        }
        const headBuf = await readFile(safe.full);
        if (headBuf.length < 5 || !headBuf.subarray(0, 5).equals(PDF_MAGIC)) {
          sendJson(res, 400, { error: "This file does not appear to be a valid PDF." });
          return;
        }
        const fileHash = (await sha256File(safe.full)).slice(0, 16);
        const cacheDir = join(rootDir, STATE_DIRNAME, "cache", "page-previews");
        const cachedPng = join(cacheDir, `${fileHash}-p${pageNum}.png`);
        if (existsSync(cachedPng) && (await isValidPngFile(cachedPng))) {
          const data = await readFile(cachedPng);
          res.writeHead(200, {
            "Content-Type": "image/png",
            "Cache-Control": "no-store",
            "X-Page-Preview-Cache": "hit",
          });
          res.end(data);
          return;
        }
        try {
          await renderPdfPageToPng(safe.full, pageNum, cachedPng, pdfRendererOptions);
          const data = await readFile(cachedPng);
          res.writeHead(200, {
            "Content-Type": "image/png",
            "Cache-Control": "no-store",
            "X-Page-Preview-Cache": "miss",
          });
          res.end(data);
        } catch (err: unknown) {
          const rErr = err as RenderError;
          if (rErr?.code === "pdf_renderer_unavailable") {
            sendJson(res, 501, { error: rErr.message, code: rErr.code });
          } else if (rErr?.code === "page_out_of_range" || rErr?.code === "invalid_pdf") {
            sendJson(res, 400, {
              error: rErr.message,
              code: rErr.code,
              ...(rErr.totalPages ? { totalPages: rErr.totalPages } : {}),
            });
          } else {
            sendJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
          }
        }
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/state") {
        const status = await getProjectStatus(rootDir);
        sendJson(res, 200, status);
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/check") {
        const body = await readJsonBody(req);
        const chapterId = body.chapterId ? String(body.chapterId) : null;
        const useCache = body.useCache !== false;
        const report = await runChecks(rootDir, {
          chapterId,
          useCache,
          ...(pubbugBin ? { pubbugBin } : {}),
          ...(adapter ? { adapter } : {}),
        });
        sendJson(res, 200, report);
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/verify-chapter") {
        const body = await readJsonBody(req);
        if (!body.chapterId) {
          sendJson(res, 400, { error: "chapterId is required" });
          return;
        }
        const result = await verifyChapter(rootDir, String(body.chapterId), {
          force: Boolean(body.force),
        });
        sendJson(res, 200, result);
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/metadata") {
        const body = await readJsonBody(req);
        const { manifest } = await loadManifest(rootDir);
        if (body.doi !== undefined) {
          const rawDoi = String(body.doi || "").trim();
          if (!rawDoi) {
            delete manifest.doi;
          } else {
            const norm = normalizeDoi(rawDoi);
            if (!isValidPubBugDoi(norm)) {
              sendJson(res, 400, {
                error: "Enter a valid published DOI (e.g. 10.12794/metadc1833419) or UNT ARK URL.",
              });
              return;
            }
            manifest.doi = norm;
          }
        }
        if (body.mode !== undefined && VALID_MODES.has(String(body.mode))) {
          manifest.mode = String(body.mode) as WorkflowMode;
        }
        if (body.title !== undefined && String(body.title).trim()) {
          manifest.title = String(body.title).trim();
        }
        await saveManifest(rootDir, manifest);
        const status = await getProjectStatus(rootDir);
        sendJson(res, 200, { ok: true, doi: manifest.doi || "", mode: manifest.mode, status });
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/pubbug/handoff") {
        const body = await readJsonBody(req);
        const status = await getProjectStatus(rootDir);
        const manifest = status.manifest || {};
        const doi = body.doi !== undefined ? String(body.doi) : manifest.doi || "";
        const disagreement = body.disagreementId
          ? (manifest.disagreements || []).find((d) => d.id === String(body.disagreementId)) || null
          : (body.disagreement as DisagreementEntry | null) || null;
        const finding = (body.finding as CheckFinding | null) || null;
        const handoff = buildPubBugHandoff({
          doi,
          title: manifest.title || "",
          finding,
          disagreement,
          origin: body.origin ? String(body.origin) : "https://pubbug.org",
        });
        if (!handoff.eligible) {
          sendJson(res, 400, { error: handoff.reason, ...handoff });
          return;
        }
        sendJson(res, 200, handoff);
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/pubbug/screen-references") {
        const body = await readJsonBody(req);
        const { manifest } = await loadManifest(rootDir);
        const store = new NodeWorkspaceStore(rootDir);
        const extracted =
          Array.isArray(body.identifiers) || typeof body.text === "string"
            ? { identifiers: [] as string[], totalFound: 0, truncated: false, sources: [] }
            : await extractProjectReferenceIdentifiersFromStore(store, {
                excludeDoi: manifest.doi || "",
              });
        const handoff = buildPubBugScreenHandoff({
          identifiers: Array.isArray(body.identifiers)
            ? body.identifiers.map(String)
            : extracted.identifiers,
          text: typeof body.text === "string" ? body.text : "",
          origin: body.origin ? String(body.origin) : "https://pubbug.org",
        });
        if (!handoff.eligible) {
          sendJson(res, 400, { error: handoff.reason, ...handoff, sources: extracted.sources });
          return;
        }
        sendJson(res, 200, {
          ok: true,
          ...handoff,
          sources: extracted.sources,
          totalFound: extracted.totalFound || handoff.count,
          truncated: Boolean(extracted.truncated),
        });
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/disagreements") {
        const body = await readJsonBody(req);
        const { manifest } = await loadManifest(rootDir);
        const id = String(body.id || `dis-${manifest.disagreements.length + 1}`);
        const statusStr = String(body.status || "");
        const status: DisagreementStatus = VALID_DISAGREEMENT_STATUSES.has(statusStr)
          ? (statusStr as DisagreementStatus)
          : "open";
        const existing = manifest.disagreements.find((d) => d.id === id);
        if (existing) {
          existing.status = status;
          if (body.resolution !== undefined) existing.resolution = String(body.resolution);
          if (Array.isArray(body.hypotheses)) {
            existing.hypotheses = body.hypotheses as DisagreementEntry["hypotheses"];
          }
          if (body.evidence_image !== undefined) existing.evidence_image = String(body.evidence_image);
          if (body.evidence_caption !== undefined) {
            existing.evidence_caption = String(body.evidence_caption);
          }
          if (
            body.page !== undefined &&
            Number.isInteger(Number(body.page)) &&
            Number(body.page) >= 1
          ) {
            existing.page = Number(body.page);
          }
          if (body.source_file !== undefined) existing.source_file = String(body.source_file);
        } else {
          manifest.disagreements.push({
            id,
            chapter: String(body.chapter || ""),
            exhibit: String(body.exhibit || ""),
            reported: String(body.reported || ""),
            computed: String(body.computed || ""),
            source_detector: String(body.source_detector || "ui"),
            status,
            hypotheses: Array.isArray(body.hypotheses)
              ? (body.hypotheses as DisagreementEntry["hypotheses"])
              : [],
            resolution: String(body.resolution || ""),
            ...(body.evidence_image ? { evidence_image: String(body.evidence_image) } : {}),
            ...(body.evidence_caption ? { evidence_caption: String(body.evidence_caption) } : {}),
            ...(Number.isInteger(Number(body.page)) && Number(body.page) >= 1
              ? { page: Number(body.page) }
              : {}),
            ...(body.source_file ? { source_file: String(body.source_file) } : {}),
          });
        }
        await saveManifest(rootDir, manifest);
        sendJson(res, 200, { ok: true, id, disagreements: manifest.disagreements });
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/blockers") {
        const body = await readJsonBody(req);
        const { manifest } = await loadManifest(rootDir);
        const id = String(body.id || `blk-${manifest.blockers.length + 1}`);
        const entry: BlockerEntry = {
          id,
          chapter: String(body.chapter || ""),
          kind: String(body.kind || "engine_fallback"),
          source_path: String(body.source_path || ""),
          fallback: String(body.fallback || ""),
          sufficient_statistics: {
            found: Boolean(body.sufficient_found),
            what: String(body.sufficient_what || ""),
            sufficient: Boolean(body.sufficient_ok),
            why: String(body.sufficient_why || ""),
          },
          decision: {
            by: "person",
            summary: String(body.decision_summary || ""),
          },
        };
        const idx = manifest.blockers.findIndex((b) => b.id === id);
        if (idx >= 0) manifest.blockers[idx] = entry;
        else manifest.blockers.push(entry);
        await saveManifest(rootDir, manifest);
        sendJson(res, 200, { ok: true, id, blockers: manifest.blockers });
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/dossier") {
        const markdown = await generateDossierMarkdown(rootDir);
        sendJson(res, 200, { markdown });
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/export") {
        const format = url.searchParams.get("format") || "markdown";
        const status = await getProjectStatus(rootDir);
        let content = "";
        let filename = DEFAULT_DOSSIER_FILENAME;
        let contentType = "text/markdown; charset=utf-8";
        if (format === "codecheck-yml") {
          content = generateCodecheckYaml(status, { projectDir: rootDir });
          filename = "codecheck.yml";
          contentType = "text/yaml; charset=utf-8";
        } else if (format === "codecheck-html") {
          content = generateCodecheckCertificateHtml(status, {
            showBackLink: url.searchParams.get("raw") === "1",
          });
          filename = "VERIFICATION-CERTIFICATE.html";
          contentType = "text/html; charset=utf-8";
        } else if (format === "ssde-readme") {
          content = generateSsdeReadmeMarkdown(status);
          filename = "REPLICATION-README.md";
          contentType = "text/markdown; charset=utf-8";
        } else if (format === "markdown") {
          content = await generateDossierMarkdown(rootDir);
        } else {
          sendJson(res, 400, { error: `Unsupported export format: ${format}` });
          return;
        }
        if (url.searchParams.get("raw") === "1") {
          res.writeHead(200, { "Content-Type": contentType, "Cache-Control": "no-store" });
          res.end(content);
          return;
        }
        sendJson(res, 200, { format, filename, content });
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/preflight") {
        const preflight = await runProjectPreflight(rootDir);
        sendJson(res, 200, preflight);
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/ai/status") {
        const aiStatus = await detectAiBackends({
          ...(settingsPath ? { settingsPath } : {}),
          ...aiRunnerOptions,
        });
        sendJson(res, 200, aiStatus);
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/ai/settings") {
        const body = await readJsonBody(req);
        const patch: { geminiApiKey?: string; geminiModel?: string; preferredHarness?: string } =
          {};
        if (body.geminiApiKey) patch.geminiApiKey = String(body.geminiApiKey).trim();
        if (body.geminiModel) patch.geminiModel = String(body.geminiModel).trim();
        if (body.preferredHarness) patch.preferredHarness = String(body.preferredHarness).trim();
        await saveSettings(patch, settingsPath);
        const aiStatus = await detectAiBackends({
          ...(settingsPath ? { settingsPath } : {}),
          ...aiRunnerOptions,
        });
        sendJson(res, 200, { ok: true, ...aiStatus });
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/ai/run-status") {
        if (rootDir && (!activeAiRun || activeAiRun.state !== "running")) {
          await processInboxIfPresent(rootDir);
        }
        const inMemoryForProject =
          activeAiRun &&
          (activeAiRun.state === "running" || !rootDir || activeAiRun.projectDir === rootDir)
            ? activeAiRun
            : null;
        const runToShow = inMemoryForProject || (await loadPersistedAiRun(rootDir));
        const manifestStat = rootDir
          ? await stat(join(rootDir, MANIFEST_FILENAME)).catch(() => null)
          : null;
        sendJson(res, 200, {
          running: Boolean(activeAiRun && activeAiRun.state === "running"),
          run: runToShow,
          manifestMtimeMs: manifestStat ? manifestStat.mtimeMs : 0,
        });
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/ai/dismiss") {
        if (
          activeAiRun &&
          activeAiRun.state !== "running" &&
          (!rootDir || activeAiRun.projectDir === rootDir)
        ) {
          activeAiRun = null;
        }
        if (
          rootDir &&
          (!activeAiRun || activeAiRun.state !== "running" || activeAiRun.projectDir !== rootDir)
        ) {
          await clearPersistedAiRun(rootDir);
        }
        sendJson(res, 200, {
          ok: true,
          run: activeAiRun && activeAiRun.state === "running" ? activeAiRun : null,
        });
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/ai/last-output") {
        const outPath = join(rootDir, STATE_DIRNAME, "ai-last-output.md");
        if (existsSync(outPath)) {
          const content = await readFile(outPath, "utf8");
          sendJson(res, 200, { exists: true, content });
          return;
        }
        const { manifest } = await loadManifest(rootDir);
        const persistedRun = await loadPersistedAiRun(rootDir);
        const history = Array.isArray(manifest.ai_history) ? manifest.ai_history : [];
        const latest = history[history.length - 1] || null;
        if (!latest && !persistedRun) {
          sendJson(res, 200, {
            exists: false,
            content: "No AI analysis has been applied to this project yet.",
          });
          return;
        }
        const aiDis = (manifest.disagreements || []).filter(
          (d) => d.source_detector === "ai-helper",
        );
        const aiBlk = (manifest.blockers || []).filter((b) => b.decision?.by === "ai-harness");
        const lines = [
          "# Latest AI Analysis",
          "",
          ...(latest?.applied_at ? [`- **Applied at:** ${latest.applied_at}`] : []),
          ...(latest?.backend || persistedRun?.backendName
            ? [`- **Assistant:** ${latest?.backend || persistedRun?.backendName}`]
            : []),
          `- **Summary:** ${latest?.summary || persistedRun?.summary || persistedRun?.message || ""}`,
          "",
        ];
        if (aiDis.length > 0) {
          lines.push("## AI-Added Findings & Disagreements", "");
          for (const d of aiDis) {
            lines.push(`### ${d.exhibit || d.id} (\`${d.status}\`)`);
            lines.push(`- **Printed:** ${d.reported || ""}`);
            lines.push(`- **Computed:** ${d.computed || ""}`);
            if (d.resolution) lines.push(`- **Verdict:** ${d.resolution}`);
            lines.push("");
          }
        }
        if (aiBlk.length > 0) {
          lines.push("## Blocker Decisions", "");
          for (const b of aiBlk) {
            lines.push(`- **${b.id || ""}** (\`${b.kind || ""}\`): ${b.decision?.summary || b.source_path || ""}`);
          }
          lines.push("");
        }
        if (Array.isArray(persistedRun?.logs) && persistedRun.logs.length > 0) {
          lines.push("## Run Activity Log", "");
          for (const item of persistedRun.logs) {
            const m = Math.floor((item.t || 0) / 60);
            const s = String((item.t || 0) % 60).padStart(2, "0");
            lines.push(`- \`${m}:${s}\` ${item.text}`);
          }
          lines.push("");
        }
        sendJson(res, 200, { exists: true, content: lines.join("\n") });
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/ai/client-prompt") {
        const mode = url.searchParams.get("mode") === "extended" ? "extended" : "standard";
        const status = await getProjectStatus(rootDir);
        await mkdir(join(rootDir, STATE_DIRNAME, "inbox"), { recursive: true });
        sendJson(res, 200, {
          prompt: buildClientCopyPrompt(rootDir, status, { mode }),
          mode,
          inboxDir: join(rootDir, STATE_DIRNAME, "inbox"),
          projectDir: rootDir,
        });
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/ai/cancel") {
        if (activeAiChild) {
          try {
            activeAiChild.kill("SIGTERM");
          } catch {
            // ignore
          }
          activeAiChild = null;
        }
        if (activeAiRun && activeAiRun.state === "running") {
          activeAiRun.state = "cancelled";
          activeAiRun.message = "Cancelled by user.";
          activeAiRun.finishedAt = Date.now();
          await persistAiRun(activeAiRun.projectDir || rootDir, activeAiRun);
        }
        sendJson(res, 200, { ok: true, run: activeAiRun });
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/ai/run") {
        const body = await readJsonBody(req);
        if (activeAiRun && activeAiRun.state === "running") {
          sendJson(res, 200, { ok: true, alreadyRunning: true, run: activeAiRun });
          return;
        }
        if (body.geminiApiKey) {
          await saveSettings({ geminiApiKey: String(body.geminiApiKey).trim() }, settingsPath);
        }
        const backend = body.backend ? String(body.backend) : "";
        const analysisMode = body.mode === "extended" ? "extended" : "standard";
        const label = body.label ? String(body.label) : backend || "AI";
        const runId = `run-${Date.now()}`;
        const startedAt = Date.now();
        const runDir = rootDir;
        activeAiRun = {
          id: runId,
          projectDir: runDir,
          state: "running",
          backend,
          backendName: label,
          startedAt,
          finishedAt: null,
          message: `Launching ${label}...`,
          logs: [{ t: 0, text: `Launching ${label}...` }],
          error: "",
          summary: "",
        };
        await persistAiRun(runDir, activeAiRun);

        const appendLog = (text: string) => {
          if (!activeAiRun || activeAiRun.id !== runId) return;
          const clean = String(text || "").trim();
          if (!clean) return;
          const prev = activeAiRun.logs[activeAiRun.logs.length - 1];
          if (prev && prev.text === clean) return;
          const elapsedSec = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
          activeAiRun.logs.push({ t: elapsedSec, text: clean });
          if (activeAiRun.logs.length > 80) activeAiRun.logs.shift();
          activeAiRun.message = clean;
          void persistAiRun(runDir, activeAiRun);
        };

        void (async () => {
          try {
            const result = await runAutonomousAnalysis(runDir, {
              backend,
              mode: analysisMode,
              ...(pubbugBin ? { pubbugBin } : {}),
              ...(adapter ? { adapter } : {}),
              ...(settingsPath ? { settingsPath } : {}),
              ...(fetchImpl ? { fetchImpl } : {}),
              ...aiRunnerOptions,
              ...(body.geminiApiKey ? { apiKeyOverride: String(body.geminiApiKey).trim() } : {}),
              onProgress: (msg) => {
                if (activeAiRun && activeAiRun.id === runId && activeAiRun.state === "running") {
                  appendLog(msg);
                }
              },
              onChild: (child) => {
                activeAiChild = child;
              },
            });
            activeAiChild = null;
            if (activeAiRun && activeAiRun.id === runId && activeAiRun.state === "running") {
              activeAiRun.state = "done";
              activeAiRun.backendName = result.backendName || label;
              activeAiRun.summary = result.applied?.summary || "Updated report.";
              activeAiRun.applied = result.applied || null;
              appendLog(`Done: ${activeAiRun.summary}`);
              activeAiRun.finishedAt = Date.now();
              await persistAiRun(runDir, activeAiRun);
            }
          } catch (err: unknown) {
            activeAiChild = null;
            if (activeAiRun && activeAiRun.id === runId && activeAiRun.state === "running") {
              activeAiRun.state = "error";
              activeAiRun.error = err instanceof Error ? err.message : String(err);
              appendLog(`Error: ${activeAiRun.error}`);
              activeAiRun.finishedAt = Date.now();
              await persistAiRun(runDir, activeAiRun);
            }
          }
        })();

        sendJson(res, 200, { ok: true, run: activeAiRun });
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/ai/prompt") {
        const task = url.searchParams.get("task") || "triage-h1";
        const disagreementId = url.searchParams.get("disagreementId") || "";
        const agentMode = url.searchParams.get("agentMode") || "web_chat";
        const status = await getProjectStatus(rootDir);
        const promptObj = buildAiHelperPrompt({ task, status, disagreementId, agentMode });
        sendJson(res, 200, { ...promptObj, projectDir: rootDir });
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/ai/apply") {
        const body = await readJsonBody(req);
        const bundle =
          (body.bundle as IncomingBundle | undefined) ||
          extractBundleFromText(String(body.rawText || ""));
        const result = await applyBundle(rootDir, bundle, {
          ...(pubbugBin ? { pubbugBin } : {}),
          ...(adapter ? { adapter } : {}),
          rawResponseText: String(body.rawText || ""),
        });
        sendJson(res, 200, result);
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/run-job") {
        const body = await readJsonBody(req);
        if (!body.jobId || body.approve !== true) {
          sendJson(res, 400, {
            error: "Explicit approval (approve: true) and jobId are required.",
          });
          return;
        }
        const jobLog = await runDeclaredJob(rootDir, String(body.jobId), { approve: true });
        await runChecks(rootDir, {
          ...(pubbugBin ? { pubbugBin } : {}),
          ...(adapter ? { adapter } : {}),
          useCache: true,
        });
        const dossier = await exportDossier(rootDir, DEFAULT_DOSSIER_FILENAME);
        const status = await getProjectStatus(rootDir);
        sendJson(res, 200, {
          ok: jobLog.exitCode === 0,
          jobLog,
          status,
          dossierMarkdown: dossier.markdown,
        });
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/rehearse-job") {
        const body = await readJsonBody(req);
        if (!body.jobId || body.approve !== true) {
          sendJson(res, 400, {
            error: "Explicit approval (approve: true) and jobId are required.",
          });
          return;
        }
        const rehearsal = await rehearseDeclaredJob(rootDir, String(body.jobId), { approve: true });
        await runChecks(rootDir, {
          ...(pubbugBin ? { pubbugBin } : {}),
          ...(adapter ? { adapter } : {}),
          useCache: true,
        });
        const dossier = await exportDossier(rootDir, DEFAULT_DOSSIER_FILENAME);
        const status = await getProjectStatus(rootDir);
        sendJson(res, 200, {
          ok: rehearsal.deterministic,
          rehearsal,
          status,
          dossierMarkdown: dossier.markdown,
        });
        return;
      }

      sendJson(res, 404, { error: "Not found" });
    } catch (err: unknown) {
      sendJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
    }
  }) as WorkbenchRequestHandler;
  handler.csrfToken = csrfToken;
  return handler;
}

export async function startUiServer(
  projectDir: string | null | undefined,
  options: WorkbenchHandlerOptions & { port?: number } = {},
): Promise<{ server: Server; port: number; url: string }> {
  const port = options.port ?? 4321;
  const requestHandler = createWorkbenchHandler(projectDir, options);
  const server = createServer((req, res) => {
    void requestHandler(req, res);
  });
  await new Promise<void>((resolveListen, rejectListen) => {
    server.once("error", rejectListen);
    server.listen(port, "127.0.0.1", () => resolveListen());
  });
  const addr = server.address();
  const actualPort = typeof addr === "object" && addr ? addr.port : port;
  return {
    server,
    port: actualPort,
    url: `http://127.0.0.1:${actualPort}`,
  };
}
