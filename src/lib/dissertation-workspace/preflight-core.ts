/**
 * Browser-pure static, zero-execution script portability preflight scanner
 * (7 rules across .r, .py, .do, .jl, .mjs, .js, .inp; ZERO `node:*` imports).
 */
import type {
  PreflightFinding,
  ProjectPreflightReport,
  WorkspaceStore,
} from "./types";
import { extnameRel, normalizeRelPath } from "./workspace-store";

export const SUPPORTED_SCRIPT_EXTENSIONS: ReadonlySet<string> = new Set([
  ".r",
  ".py",
  ".do",
  ".jl",
  ".mjs",
  ".js",
  ".inp",
]);

const STRIPPED_REHEARSAL_ENV_KEYS = [
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "ALL_PROXY",
  "http_proxy",
  "https_proxy",
  "all_proxy",
  "PUBBUG_API_URL",
  "PAPERCVE_API_URL",
];

const UNIX_HOME_PATH_RE = /(?:^|[\s"'`(=,:])\/(?:Users|home)\/[^\s"'`),;]+/;
const WINDOWS_DRIVE_PATH_RE = /(?:^|[\s"'`(=,:])[A-Za-z]:(?:\\|\/)[^\s"'`),;]+/;
const SETWD_ABS_RE = /\bsetwd\s*\(\s*["']\/[^"']*["']/;
const CD_ABS_RE = /(?:^|[;\s])cd\s+["']?\/[^\s"']+/i;

const STOCHASTIC_PATTERNS = [
  /\brnorm\s*\(/,
  /\brunif\s*\(/,
  /\bsample\s*\(/,
  /\brbinom\s*\(/,
  /\bboot\s*\(/,
  /\bnp\.random\./,
  /\brandom\.random\b/,
  /\brandom\.choice\b/,
  /\brandom\.shuffle\b/,
  /\bruniform\s*\(/,
  /\brnormal\s*\(/,
  /\bMath\.random\s*\(/,
];

const SEED_PATTERNS = [
  /\bset\.seed\s*\(/,
  /\bnp\.random\.seed\s*\(/,
  /\bdefault_rng\s*\(/,
  /\brandom\.seed\s*\(/,
  /\bset\s+seed\b/i,
  /\bRandom\.seed!/,
  /\bseed\s*=\s*(?!None\b|NULL\b)/i,
];

const STATA_SORT_RE = /^(?:(?:quietly|qui|capture|cap|noisily|noi)\s+)*sort\s+([^=\s].*)$/i;
const STATA_STABLE_OPT_RE = /,\s*.*\bstable\b/i;
const STATA_VERSION_RE = /^version\s+\d+(?:\.\d+)?\b/i;

const LOCAL_FUNC_REF_RE =
  /\b(?:read\.csv|read_csv|readRDS|source)\s*\(\s*(?:(?:file|filepath_or_buffer)\s*=\s*)?["']([^"']+)["']/g;
const STATA_LOCAL_REF_RE = /(?:^|[;\s])(use|do)\s+["']([^"']+)["']/gi;

const URL_SCHEME_RE = /^(?:https?|ftp):\/\//i;
const INTERPOLATED_PATH_RE = /[${%]/;
const ABSOLUTE_PATH_PREFIX_RE = /^(?:\/|\\|~|[A-Za-z]:[\\/])/;

const NETWORK_FETCH_PATTERNS = [
  /\bdownload\.file\s*\(/,
  /\burllib\.request\b/,
  /\brequests\.get\s*\(/,
  /\bcurl\s+/,
  /\bwget\s+/,
];

const INLINE_INSTALL_PATTERNS = [
  /\binstall\.packages\s*\(/,
  /\bssc\s+install\b/i,
  /\bpip3?\s+install\b/,
  /\bPkg\.add\s*\(/,
];

interface CodeLine {
  line: number;
  code: string;
  trimmed: string;
  stataContinuation: boolean;
}

export function isSupportedScript(relPath: unknown): boolean {
  if (!relPath || typeof relPath !== "string") return false;
  return SUPPORTED_SCRIPT_EXTENSIONS.has(extnameRel(relPath).toLowerCase());
}

function stripCommentsForLine(
  line: string,
  ext: string,
  state: { inBlockComment: boolean },
): { code: string; stataContinuation: boolean } {
  if (ext === ".do" && !state.inBlockComment && line.trimStart().startsWith("*")) {
    return { code: "", stataContinuation: false };
  }

  let out = "";
  let inSingle = false;
  let inDouble = false;
  let inBacktick = false;
  let escape = false;
  let stataContinuation = false;

  const supportsSingleQuote = ext !== ".do";
  const supportsBacktick = ext === ".js" || ext === ".mjs";
  const supportsCBlock = ext === ".js" || ext === ".mjs" || ext === ".do";
  const supportsSlashSlash = ext === ".js" || ext === ".mjs" || ext === ".do";
  const supportsHash = ext === ".r" || ext === ".py" || ext === ".jl";
  const supportsJuliaBlock = ext === ".jl";
  const supportsBang = ext === ".inp";

  for (let i = 0; i < line.length; i++) {
    const ch = line[i] ?? "";
    const next = line[i + 1];

    if (state.inBlockComment) {
      if (supportsCBlock && ch === "*" && next === "/") {
        state.inBlockComment = false;
        i++;
      } else if (supportsJuliaBlock && ch === "=" && next === "#") {
        state.inBlockComment = false;
        i++;
      }
      continue;
    }

    if (escape) {
      out += ch;
      escape = false;
      continue;
    }

    if (inSingle || inDouble || inBacktick) {
      out += ch;
      if (ch === "\\" && ext !== ".do") {
        escape = true;
      } else if (inSingle && ch === "'") {
        inSingle = false;
      } else if (inDouble && ch === '"') {
        inDouble = false;
      } else if (inBacktick && ch === "`") {
        inBacktick = false;
      }
      continue;
    }

    if (supportsJuliaBlock && ch === "#" && next === "=") {
      state.inBlockComment = true;
      i++;
      continue;
    }
    if (supportsHash && ch === "#") {
      break;
    }
    if (supportsBang && ch === "!") {
      break;
    }
    if (supportsCBlock && ch === "/" && next === "*") {
      state.inBlockComment = true;
      i++;
      continue;
    }
    if (supportsSlashSlash && ch === "/" && next === "/") {
      if (ext === ".do" && line[i + 2] === "/") {
        stataContinuation = true;
      }
      break;
    }

    if (ch === '"') {
      inDouble = true;
    } else if (supportsSingleQuote && ch === "'") {
      inSingle = true;
    } else if (supportsBacktick && ch === "`") {
      inBacktick = true;
    }
    out += ch;
  }

  return { code: out, stataContinuation };
}

function extractCodeLines(content: unknown, ext: string): CodeLine[] {
  const rawLines = String(content ?? "").split(/\r?\n/);
  const state = { inBlockComment: false };
  const codeLines: CodeLine[] = [];

  for (let i = 0; i < rawLines.length; i++) {
    const { code, stataContinuation } = stripCommentsForLine(rawLines[i] ?? "", ext, state);
    const trimmed = code.trim();
    if (trimmed.length > 0) {
      codeLines.push({ line: i + 1, code, trimmed, stataContinuation });
    }
  }

  return codeLines;
}

function makeFinding(
  file: string,
  line: number,
  rule: string,
  category: "defect" | "normalization",
  severity: "P0" | "P1" | "P2" | "P3",
  message: string,
  losslessFixHint: string,
): PreflightFinding {
  return {
    file,
    line,
    rule,
    category,
    severity,
    message,
    losslessFixHint,
  };
}

function hasLocalReferenceViaChecker(
  fileExists: (relPath: string) => boolean,
  refPath: string,
  ext: string,
  stataCommand: string | null = null,
): boolean {
  if (fileExists(refPath)) return true;
  if (ext === ".do" && stataCommand === "use" && !refPath.toLowerCase().endsWith(".dta")) {
    if (fileExists(`${refPath}.dta`)) return true;
  }
  if (ext === ".do" && stataCommand === "do" && !refPath.toLowerCase().endsWith(".do")) {
    if (fileExists(`${refPath}.do`)) return true;
  }
  return false;
}

function isPureHelperModule(codeLines: CodeLine[], ext: string): boolean {
  if (ext === ".r") {
    let braceDepth = 0;
    let sawFunction = false;
    let hasTopLevelStochastic = false;
    for (const { trimmed } of codeLines) {
      if (braceDepth === 0) {
        if (/(?:<-|=)\s*function\s*\(/.test(trimmed)) {
          sawFunction = true;
        } else if (STOCHASTIC_PATTERNS.some((re) => re.test(trimmed))) {
          hasTopLevelStochastic = true;
        }
      }
      for (const ch of trimmed) {
        if (ch === "{") braceDepth++;
        else if (ch === "}") braceDepth = Math.max(0, braceDepth - 1);
      }
    }
    return sawFunction && !hasTopLevelStochastic;
  }
  if (ext === ".py") {
    let sawDef = false;
    let hasTopLevelStochastic = false;
    for (const { code, trimmed } of codeLines) {
      const indent = code.length - code.trimStart().length;
      if (indent === 0) {
        if (/^(?:def|class)\s+/.test(trimmed)) sawDef = true;
        else if (STOCHASTIC_PATTERNS.some((re) => re.test(trimmed))) hasTopLevelStochastic = true;
      }
    }
    return sawDef && !hasTopLevelStochastic;
  }
  return false;
}

/**
 * Browser-pure static, zero-execution script preflight scanner adapted from reproai & repkit repscan.
 */
export function scanScriptPreflightPure(
  relPath: string,
  content: unknown,
  { fileExists = null }: { fileExists?: ((relPath: string) => boolean) | null | undefined } = {},
): PreflightFinding[] {
  if (!isSupportedScript(relPath)) return [];

  const ext = extnameRel(relPath).toLowerCase();
  const codeLines = extractCodeLines(content, ext);
  if (codeLines.length === 0) return [];

  const findings: PreflightFinding[] = [];
  let firstStochasticLine: number | null = null;
  let firstStochasticMatch = "";
  let hasSeed = false;
  let hasStataVersion = false;

  const stataLogicalStatements: Array<{ line: number; text: string }> = [];
  if (ext === ".do") {
    let pending: { line: number; text: string } | null = null;
    for (const entry of codeLines) {
      if (pending) {
        pending.text = `${pending.text} ${entry.trimmed}`;
        if (!entry.stataContinuation) {
          stataLogicalStatements.push(pending);
          pending = null;
        }
      } else if (entry.stataContinuation) {
        pending = { line: entry.line, text: entry.trimmed };
      } else {
        stataLogicalStatements.push({ line: entry.line, text: entry.trimmed });
      }
    }
    if (pending) stataLogicalStatements.push(pending);
  }

  for (const { line, code, trimmed } of codeLines) {
    if (
      UNIX_HOME_PATH_RE.test(code) ||
      WINDOWS_DRIVE_PATH_RE.test(code) ||
      SETWD_ABS_RE.test(code) ||
      CD_ABS_RE.test(code)
    ) {
      findings.push(
        makeFinding(
          relPath,
          line,
          "hardcoded_absolute_path",
          "defect",
          "P0",
          `Hardcoded machine-specific or absolute path detected on line ${line}.`,
          "Replace hardcoded absolute paths with project-relative paths (e.g., here::here() in R, pathlib.Path in Python, or relative paths from the project root).",
        ),
      );
    }

    if (firstStochasticLine === null) {
      for (const re of STOCHASTIC_PATTERNS) {
        const m = code.match(re);
        if (m) {
          firstStochasticLine = line;
          firstStochasticMatch = m[0].trim();
          break;
        }
      }
    }
    if (!hasSeed) {
      for (const re of SEED_PATTERNS) {
        if (re.test(code)) {
          hasSeed = true;
          break;
        }
      }
    }

    if (ext === ".do" && !hasStataVersion && STATA_VERSION_RE.test(trimmed)) {
      hasStataVersion = true;
    }

    if (typeof fileExists === "function") {
      const checkedOnLine = new Set<string>();
      const refs: Array<{ refPath: string; stataCommand: string | null }> = [];

      for (const m of code.matchAll(LOCAL_FUNC_REF_RE)) {
        if (m[1]) refs.push({ refPath: m[1].trim(), stataCommand: null });
      }
      if (ext === ".do") {
        for (const m of code.matchAll(STATA_LOCAL_REF_RE)) {
          if (m[1] && m[2]) refs.push({ refPath: m[2].trim(), stataCommand: m[1].toLowerCase() });
        }
      }

      for (const { refPath, stataCommand } of refs) {
        if (!refPath || checkedOnLine.has(refPath)) continue;
        checkedOnLine.add(refPath);
        if (
          URL_SCHEME_RE.test(refPath) ||
          INTERPOLATED_PATH_RE.test(refPath) ||
          ABSOLUTE_PATH_PREFIX_RE.test(refPath)
        ) {
          continue;
        }
        if (!hasLocalReferenceViaChecker(fileExists, refPath, ext, stataCommand)) {
          findings.push(
            makeFinding(
              relPath,
              line,
              "missing_local_reference",
              "defect",
              "P1",
              `Referenced local path "${refPath}" does not exist under the project root.`,
              "Ensure the referenced file exists relative to the project root, commit/archive the input, or record an unavailable-input blocker.",
            ),
          );
        }
      }
    }

    if (NETWORK_FETCH_PATTERNS.some((re) => re.test(code))) {
      findings.push(
        makeFinding(
          relPath,
          line,
          "network_fetch_in_script",
          "normalization",
          "P2",
          `Network fetch call detected on line ${line}; analysis scripts should run offline.`,
          "Pre-download external files into a versioned local data directory and read them locally so reproduction works offline.",
        ),
      );
    }

    if (INLINE_INSTALL_PATTERNS.some((re) => re.test(code))) {
      findings.push(
        makeFinding(
          relPath,
          line,
          "inline_package_install",
          "normalization",
          "P2",
          `Inline package installation detected on line ${line}.`,
          "Move package installation out of analysis scripts into an environment lockfile or setup manifest (e.g., renv.lock, requirements.txt, Project.toml).",
        ),
      );
    }
  }

  if (firstStochasticLine !== null && !hasSeed && !isPureHelperModule(codeLines, ext)) {
    const cleanMatch = firstStochasticMatch.endsWith("(")
      ? `${firstStochasticMatch})`
      : firstStochasticMatch;
    findings.push(
      makeFinding(
        relPath,
        firstStochasticLine,
        "unseeded_rng",
        "defect",
        "P1",
        `Stochastic call (${cleanMatch}) found without an explicit RNG seed in ${relPath}.`,
        "Set an explicit fixed seed before stochastic calls (e.g., set.seed(), np.random.default_rng(), random.seed(), set seed, or Random.seed!).",
      ),
    );
  }

  if (ext === ".do") {
    for (const stmt of stataLogicalStatements) {
      if (STATA_SORT_RE.test(stmt.text) && !STATA_STABLE_OPT_RE.test(stmt.text)) {
        findings.push(
          makeFinding(
            relPath,
            stmt.line,
            "stata_unstable_sort",
            "defect",
            "P1",
            `Stata 'sort' without ', stable' option on line ${stmt.line} can break ties non-deterministically.`,
            "Add ', stable' to the Stata sort command (e.g., 'sort id year, stable').",
          ),
        );
      }
    }

    if (!hasStataVersion) {
      findings.push(
        makeFinding(
          relPath,
          1,
          "stata_missing_version",
          "normalization",
          "P2",
          `Stata script ${relPath} is missing a 'version <num>' declaration.`,
          "Add an explicit Stata version header (e.g., 'version 18.0') at the top of the .do file.",
        ),
      );
    }
  }

  findings.sort((a, b) => a.line - b.line || a.rule.localeCompare(b.rule));
  return findings;
}

/**
 * Browser-pure project script preflight scanner backed by any WorkspaceStore.
 */
export async function scanProjectPreflightFromStore(
  store: WorkspaceStore,
  relPaths: readonly string[] | undefined,
  { fileExists: explicitChecker }: { fileExists?: ((relPath: string) => boolean) | null | undefined } = {},
): Promise<ProjectPreflightReport> {
  const scannedFiles: string[] = [];
  const findings: PreflightFinding[] = [];
  const seen = new Set<string>();

  let fileExists: ((relPath: string) => boolean) | null = explicitChecker || null;
  if (!fileExists) {
    if (typeof store.hasSync === "function") {
      const hasSync = store.hasSync.bind(store);
      fileExists = (p) => hasSync(p);
    } else if (typeof store.listFiles === "function") {
      const listed = new Set((await store.listFiles()).map((f) => normalizeRelPath(f)));
      fileExists = (p) => listed.has(normalizeRelPath(p));
    }
  }

  for (const rel of relPaths || []) {
    if (!rel || seen.has(rel)) continue;
    seen.add(rel);
    if (!isSupportedScript(rel)) continue;

    const content = await store.readText(rel);
    if (content === null || content === undefined) continue;

    scannedFiles.push(rel);
    findings.push(...scanScriptPreflightPure(rel, content, { fileExists }));
  }

  const summary = {
    total: findings.length,
    defects: 0,
    normalizations: 0,
    p0: 0,
    p1: 0,
    p2: 0,
    p3: 0,
  };

  for (const f of findings) {
    if (f.category === "defect") summary.defects++;
    else if (f.category === "normalization") summary.normalizations++;

    if (f.severity === "P0") summary.p0++;
    else if (f.severity === "P1") summary.p1++;
    else if (f.severity === "P2") summary.p2++;
    else if (f.severity === "P3") summary.p3++;
  }

  return { scannedFiles, findings, summary };
}

/**
 * Construct a clean, deterministic environment object for rehearsal runs.
 */
export function buildCleanRehearsalEnv(
  baseEnv: Record<string, string | undefined> = {},
): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = { ...baseEnv };
  for (const key of STRIPPED_REHEARSAL_ENV_KEYS) {
    delete env[key];
  }
  env.TZ = "UTC";
  env.LC_ALL = "C";
  env.LANG = "C";
  env.PYTHONHASHSEED = "0";
  return env;
}
