/**
 * Pure-TypeScript replication-package, claim-traceability, and causal sensitivity engine.
 *
 * Ports deterministic verification logic from five verified MIT-licensed peer projects:
 * - reproai/reproai (commit ecc4867; MIT, "Copyright (c) 2026 Leo Yang Yang and Yiqing Xu"):
 *   Stata/R/Python replication-package static checks (hardcoded paths, parent escapes, console prompts,
 *   unpinned installs, non-reproducible parallel RNG, deprecated commands, LLM data provenance, exhibit exports).
 * - social-science-data-editors/readme-bot (commit 22fadf6; MIT, "Copyright (c) 2026 Social Science Data Editors"):
 *   Social Science Data Editors (SSDE) Template README structural & placeholder conformance auditing.
 * - ASSERT-KTH/osaudit (commit ac0540e; MIT, "Copyright (c) 2026 Martin Monperrus"):
 *   mechanical paper-number to computational-results traceability, derivation checking, and chance-match guard.
 * - asheshrambachan/HonestDiD (commit 6813f02; MIT + file LICENSE, "COPYRIGHT HOLDER: HonestDiD authors (YEAR: 2023)"):
 *   Rambachan & Roth (2023, REStud) Delta^RM(Mbar) relative-magnitude and Delta^SD(M) smoothness
 *   parallel-trends sensitivity bounds and breakdown values for Difference-in-Differences event studies.
 * - syrgkanislab/omvb (commit 6bd97d8; MIT, "Copyright (c) 2022 vsyrgkanis"):
 *   Chernozhukov, Cinelli, Newey, Sharma & Syrgkanis doubly-robust / LinearDML omitted-variable-bias
 *   sensitivity bounds, influence-function SEs, and exact robustness value (RV).
 */

export type ReplicationSeverity = "error" | "warning" | "info";
export type ReplicationPeerSource =
  | "reproai"
  | "readme-bot"
  | "osaudit"
  | "HonestDiD"
  | "omvb";

export interface ReplicationDiagnostic {
  source: ReplicationPeerSource;
  severity: ReplicationSeverity;
  checkType: string;
  target: string;
  message: string;
  line?: number;
  details?: Record<string, string | number | boolean>;
}

// ============================================================================
// 1. reproai: Stata / R / Python Replication-Package Static Auditor
//    Credit: reproai/reproai@ecc4867 (MIT, Leo Yang Yang & Yiqing Xu)
// ============================================================================

export type ScriptLanguage = "stata" | "r" | "python" | "unknown";

export interface ReplicationScriptInput {
  path: string;
  content: string;
  language?: ScriptLanguage;
}

export interface ReplicationPackageReport {
  fileCount: number;
  languages: Record<ScriptLanguage, number>;
  errorCount: number;
  warningCount: number;
  diagnostics: ReplicationDiagnostic[];
}

const ABS_PATH_STATA_RE =
  /["']?((?:(?<![A-Za-z])[A-Za-z]:[\\/](?=[\w.])|(?<=["'])\\\\[\w][\w.-]*\\[\w.-]+|\/Users\/|\/home\/|~\/)[^"'\r\n]+)["']?/;
const ABS_PATH_ESCAPED_RE =
  /["']?((?:(?<![A-Za-z])[A-Za-z]:(?:\\{1,2}|\/)(?=[\w.])|(?<=["'])\\{4}[\w][\w.-]*(?:\\{2}|\/)|\/Users\/|\/home\/|~\/)[^"'\r\n]+)["']?/;
const PORTABLE_TILDE_CACHE_RE =
  /^~\/(?:\.cache|\.config|\.local|\.torch|\.huggingface|\.keras|\.nltk_data)(?:\/|$)/i;
const EXPANDUSER_TILDE_RE = /expanduser\s*\(\s*["']~\//i;
const WINDOWS_ESCAPE_FP_RE = /^[A-Za-z]:\\+[nrtbfv0](?:[\s"'.,;:)}\]]|$)/;
const PARENT_ESCAPE_RE = /["']((?:\.\.\/){2,}[^"'\r\n]*)["']/;
const STATA_PROMPT_RE = /^\s*\.\s+\S/;
const STATA_HASH_STMT_RE = /^\s*#(?!d(?:e(?:l(?:i(?:m(?:i(?:t)?)?)?)?)?)?\b)/i;
const STATA_VERSION_RE = /^\s*version\s+\d/im;
const STATA_VERSION_SENSITIVE_RE =
  /\b(reghdfe|rdrobust|ivreghdfe|did2s|csdid|ivregress|ivreg2?|xtivreg\w*)\b/i;
const STATA_LEGACY_MIXED_RE =
  /^\s*(?:xi:\s*)?(xtmelogit|xtmepoisson|meqrlogit|meqrpoisson|xtmixed)\b/i;
const STATA_RDROBUST_DEPR_RE = /\brdrobust\b[^\r\n]*bwselect\((?:CCT|IK)\)/i;
const STATA_REGHDFE_IV_RE = /\breghdfe\b[^\r\n]*\([^)=\r\n]+=[^)\r\n]+\)/i;
const STATA_CD_EMPTY_RE = /^\s*cd\s+""\s*$/i;
const STATA_OLD_MERGE_RE =
  /^\s*merge\s+(?![0-9m]+\s*:\s*[0-9m]+)([A-Za-z_]\w*)\b[^\r\n]*\busing\b/i;
const STATA_INSTALL_ADO_RE = /\b(?:ssc\s+install|net\s+install|findit)\s+(\w+)/i;

const R_DEPRECATED_PKG_RE =
  /\blibrary\s*\(\s*["']?(rgdal|rgeos|maptools|ZeligMultilevel|Zelig|checkpoint|hrbrthemes|arm)\b/i;
const R_PAR_DOPAR_RE = /%dopar%/;
const R_PAR_REPRO_RE = /%dorng%|registerDoRNG/i;
const UNPINNED_GIT_INSTALL_RE =
  /(install_github|pip\s+install\s+git\+|remotes::install_github|devtools::install_github)/i;

const LLM_API_INVOCATION_RE =
  /\b(?:from\s+(?:openai|anthropic|litellm|vllm|google\.generativeai|google\.genai)\b|import\s+(?:openai|anthropic|litellm|vllm)\b|(?:OpenAI|AsyncOpenAI|Anthropic|AsyncAnthropic|ChatOpenAI|AzureOpenAI)\s*\(|chat\.completions\.create|completions\.create|messages\.create|responses\.create|generate_content\s*\(|vllm\.LLM\s*\(|ellmer::chat_|api\.openai\.com|api\.anthropic\.com)/i;
const LLM_DATA_FILE_RE =
  /["'][^"'\r\n]*(?<![a-z])(?:gpt|chatgpt|claude|gemini|llm|openai|anthropic|llama|mixtral)[\w.-]*\.(?:csv|tsv|dta|rds|parquet|jsonl?)["']/i;
const HF_MODEL_DEF_PATH_RE =
  /(?:^|\/)(?:modeling|tokenization|configuration|image_processing|feature_extraction)_[^/]+\.py$/i;
const LLM_MODEL_ID_RE =
  /\b(gpt[-\s]?\d[\w.]*|gpt-4o|o[134][-\s]?(?:mini|preview)|claude[-\s]?\d[\w.]*|gemini[-\s]?\d[\w.]*|llama[-\s]?\d[\w.]*|mistral[-\s]?\w+|text-davinci-\d|deepseek[-\s]?\w+)\b/i;
const LLM_GEN_PARAM_RE =
  /\b(temperature|top[_\-\s]?p|top[_\-\s]?k|seed|random[_\-\s]?state)\b|\braw\s+(?:api\s+)?response|\bapi\s+response|\bresponse[_\-\s]?id/i;

const TABLE_HEADER_RE =
  /^\s*(?:\*+|\/\/+|#+)\s*\**\s*(?:[-=]{1,2}>\s*)?\**\s*(?:[—–~]+\s*)?(Table|Tabla)\s+([A-Za-z]{0,3}[-.]?\d+(?:[.-]\d+)*[a-z]?)\b/i;
const FIGURE_HEADER_RE =
  /^\s*(?:\*+|\/\/+|#+)\s*\**\s*(?:[-=]{1,2}>\s*)?\**\s*(?:[—–~]+\s*)?(Figure|Fig\.?|Figura)\s+([A-Za-z]{0,3}[-.]?\d+(?:[.-]\d+)*[a-z]?)\b/i;
const TABLE_EXPORT_RE =
  /\b(esttab|estout|outreg2?|putexcel|putdocx|tabout|stargazer|texreg|htmlreg|screenreg|matrixreg|wordreg|etable|modelsummary|xtable|kable|kableExtra|gtsave|write[._]csv|write[._]dta|saveRDS|export\s+delimited)\b|\.to_(?:csv|latex|excel|html|markdown|string|stata|json)\s*\(|\bsavetxt\s*\(/i;
const GRAPH_EXPORT_RE =
  /\b(graph\s+export|graph\s+save|ggsave|gr\s+export|dev\.copy|pdf\(|png\(|jpe?g\(|tiff\(|bmp\(|svg\(|svglite\(|cairo_pdf\(|cairo_ps\(|savefig\()/i;

export function detectScriptLanguage(path: string): ScriptLanguage {
  const lower = path.toLowerCase();
  if (lower.endsWith(".do") || lower.endsWith(".ado")) return "stata";
  if (lower.endsWith(".r") || lower.endsWith(".rmd") || lower.endsWith(".qmd")) return "r";
  if (lower.endsWith(".py") || lower.endsWith(".ipynb")) return "python";
  return "unknown";
}

function isCommentLine(line: string, lang: ScriptLanguage): boolean {
  const trimmed = line.trim();
  if (!trimmed) return true;
  if (lang === "stata") {
    return trimmed.startsWith("*") || trimmed.startsWith("//") || trimmed.startsWith("/*");
  }
  return trimmed.startsWith("#");
}

function extractNotebookCodeCells(raw: string): string {
  try {
    const nb = JSON.parse(raw) as {
      cells?: Array<{ cell_type?: string; source?: string[] | string }>;
    };
    if (!Array.isArray(nb.cells)) return raw;
    return nb.cells
      .filter((c) => c.cell_type === "code")
      .map((c) => (Array.isArray(c.source) ? c.source.join("") : c.source || ""))
      .join("\n\n");
  } catch {
    return raw;
  }
}

function isBenignAbsolutePathMatch(line: string, matchedPath: string): boolean {
  if (WINDOWS_ESCAPE_FP_RE.test(matchedPath)) return true;
  if (PORTABLE_TILDE_CACHE_RE.test(matchedPath)) return true;
  if (matchedPath.startsWith("~/") && EXPANDUSER_TILDE_RE.test(line)) return true;
  return false;
}

export function auditReplicationScript(input: ReplicationScriptInput): ReplicationDiagnostic[] {
  const lang = input.language ?? detectScriptLanguage(input.path);
  const effectiveContent = input.path.toLowerCase().endsWith(".ipynb")
    ? extractNotebookCodeCells(input.content)
    : input.content;
  const lines = effectiveContent.split(/\r?\n/);
  const diagnostics: ReplicationDiagnostic[] = [];
  const absRegex = lang === "stata" ? ABS_PATH_STATA_RE : ABS_PATH_ESCAPED_RE;

  let hasDopar = false;
  let hasDorng = false;
  let hasStataVersionSensitive = false;
  let firstVersionSensitiveLine = 0;
  let versionSensitiveCmd = "";
  const isModelDefFile = HF_MODEL_DEF_PATH_RE.test(input.path);
  const fileDepth = Math.max(
    0,
    input.path.replace(/^\/+|\/+$/g, "").split("/").filter(Boolean).length - 1,
  );
  let hasLlmInvocation = false;
  let firstLlmLine: number | undefined;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    const lineNo = i + 1;

    if (lang === "stata") {
      if (STATA_PROMPT_RE.test(line)) {
        diagnostics.push({
          source: "reproai",
          severity: "error",
          checkType: "reproai_stata_console_prompt",
          target: input.path,
          line: lineNo,
          message: `Stata console prompt '. ' artifact on line ${lineNo} halts batch execution with r(199)`,
        });
      }
      if (STATA_HASH_STMT_RE.test(line)) {
        diagnostics.push({
          source: "reproai",
          severity: "error",
          checkType: "reproai_stata_hash_comment",
          target: input.path,
          line: lineNo,
          message: `Leading '#' on line ${lineNo} is not a valid Stata comment outside #delimit`,
        });
      }
    }

    if (isCommentLine(line, lang)) continue;

    if (!isModelDefFile && (LLM_API_INVOCATION_RE.test(line) || LLM_DATA_FILE_RE.test(line))) {
      hasLlmInvocation = true;
      if (firstLlmLine === undefined) firstLlmLine = lineNo;
    }

    const absMatch = absRegex.exec(line);
    const matchedAbs = absMatch?.[1] ?? absMatch?.[0];
    if (absMatch && matchedAbs && !isBenignAbsolutePathMatch(line, matchedAbs)) {
      diagnostics.push({
        source: "reproai",
        severity: "error",
        checkType: "reproai_absolute_path",
        target: input.path,
        line: lineNo,
        message: `Hardcoded machine-specific path '${matchedAbs}' breaks portability`,
      });
    }

    const escMatch = PARENT_ESCAPE_RE.exec(line);
    const matchedEsc = escMatch?.[1] ?? escMatch?.[0];
    if (escMatch && matchedEsc) {
      const upSteps = (matchedEsc.match(/\.\.\//g) ?? []).length;
      if (upSteps > fileDepth) {
        diagnostics.push({
          source: "reproai",
          severity: "warning",
          checkType: "reproai_parent_dir_escape",
          target: input.path,
          line: lineNo,
          message: `Multi-level parent escape '${matchedEsc}' reaches outside replication root`,
        });
      }
    }

    if (UNPINNED_GIT_INSTALL_RE.test(line)) {
      diagnostics.push({
        source: "reproai",
        severity: "warning",
        checkType: "reproai_unpinned_git_install",
        target: input.path,
        line: lineNo,
        message: `Unpinned Git package install on line ${lineNo} is non-reproducible across future commits`,
      });
    }

    if (lang === "stata") {
      const vsMatch = STATA_VERSION_SENSITIVE_RE.exec(line);
      if (vsMatch && !hasStataVersionSensitive) {
        hasStataVersionSensitive = true;
        firstVersionSensitiveLine = lineNo;
        versionSensitiveCmd = vsMatch[1] ?? "estimator";
      }
      if (STATA_LEGACY_MIXED_RE.test(line)) {
        diagnostics.push({
          source: "reproai",
          severity: "warning",
          checkType: "reproai_stata_legacy_command",
          target: input.path,
          line: lineNo,
          message: `Deprecated Stata mixed-effects command on line ${lineNo} may fail or diverge in modern Stata`,
        });
      }
      if (STATA_RDROBUST_DEPR_RE.test(line)) {
        diagnostics.push({
          source: "reproai",
          severity: "error",
          checkType: "reproai_stata_rdrobust_deprecated_bw",
          target: input.path,
          line: lineNo,
          message: `Deprecated rdrobust bwselect(CCT|IK) option on line ${lineNo} fails in modern rdrobust`,
        });
      }
      if (STATA_REGHDFE_IV_RE.test(line)) {
        diagnostics.push({
          source: "reproai",
          severity: "error",
          checkType: "reproai_stata_reghdfe_iv_syntax",
          target: input.path,
          line: lineNo,
          message: `reghdfe with parenthesized IV syntax on line ${lineNo} requires ivreghdfe`,
        });
      }
      if (STATA_CD_EMPTY_RE.test(line)) {
        diagnostics.push({
          source: "reproai",
          severity: "error",
          checkType: "reproai_stata_empty_cd",
          target: input.path,
          line: lineNo,
          message: `Empty placeholder cd "" on line ${lineNo} requires author/replicator manual edit`,
        });
      }
      if (STATA_OLD_MERGE_RE.test(line)) {
        diagnostics.push({
          source: "reproai",
          severity: "warning",
          checkType: "reproai_stata_old_merge_syntax",
          target: input.path,
          line: lineNo,
          message: `Legacy Stata pre-11 merge syntax without 1:1/m:1/1:m key on line ${lineNo}`,
        });
      }
      const adoMatch = STATA_INSTALL_ADO_RE.exec(line);
      if (adoMatch) {
        diagnostics.push({
          source: "reproai",
          severity: "warning",
          checkType: "reproai_stata_unpinned_ado_install",
          target: input.path,
          line: lineNo,
          message: `Unpinned live Stata package install '${adoMatch[1] ?? ""}' on line ${lineNo} (vendor or pin version)`,
        });
      }
    } else if (lang === "r") {
      const depMatch = R_DEPRECATED_PKG_RE.exec(line);
      if (depMatch) {
        diagnostics.push({
          source: "reproai",
          severity: "error",
          checkType: "reproai_r_deprecated_package",
          target: input.path,
          line: lineNo,
          message: `Archived/retired R package '${depMatch[1] ?? ""}' on line ${lineNo} cannot install from CRAN`,
        });
      }
      if (R_PAR_DOPAR_RE.test(line)) hasDopar = true;
      if (R_PAR_REPRO_RE.test(line)) hasDorng = true;
    }
  }

  if (lang === "stata" && hasStataVersionSensitive && !STATA_VERSION_RE.test(effectiveContent)) {
    diagnostics.push({
      source: "reproai",
      severity: "warning",
      checkType: "reproai_stata_missing_version",
      target: input.path,
      line: firstVersionSensitiveLine,
      message: `Version-sensitive Stata estimator '${versionSensitiveCmd}' used without a 'version N' statement`,
    });
  }

  if (lang === "r" && hasDopar && !hasDorng) {
    diagnostics.push({
      source: "reproai",
      severity: "warning",
      checkType: "reproai_r_nonreproducible_dopar",
      target: input.path,
      message: "Parallel %dopar% loop used without %dorng% or registerDoRNG() (worker RNG streams non-reproducible)",
    });
  }

  if (hasLlmInvocation) {
    const hasModelId = LLM_MODEL_ID_RE.test(effectiveContent);
    const hasGenParam = LLM_GEN_PARAM_RE.test(effectiveContent);
    if (!hasModelId || !hasGenParam) {
      diagnostics.push({
        source: "reproai",
        severity: "warning",
        checkType: "reproai_llm_provenance_incomplete",
        target: input.path,
        ...(firstLlmLine !== undefined ? { line: firstLlmLine } : {}),
        message:
          "LLM-generated data/calls detected without both a versioned model snapshot ID and recorded generation parameters (temperature/top_p/seed/raw responses)",
        details: { hasModelId, hasGenParam },
      });
    }
  }

  // Exhibit-section export check (D1): labeled Table/Figure section should emit an export call.
  const sections: Array<{ kind: "table" | "figure"; label: string; start: number; end: number }> = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    const tm = TABLE_HEADER_RE.exec(line);
    if (tm) {
      sections.push({ kind: "table", label: `Table ${tm[2] ?? ""}`, start: i, end: lines.length });
      continue;
    }
    const fm = FIGURE_HEADER_RE.exec(line);
    if (fm) {
      sections.push({ kind: "figure", label: `Figure ${fm[2] ?? ""}`, start: i, end: lines.length });
    }
  }
  for (let s = 0; s < sections.length; s += 1) {
    const cur = sections[s];
    const nxt = sections[s + 1];
    if (!cur) continue;
    if (nxt) cur.end = nxt.start;
    const body = lines.slice(cur.start + 1, cur.end).join("\n");
    if (cur.kind === "table" && !TABLE_EXPORT_RE.test(body)) {
      diagnostics.push({
        source: "reproai",
        severity: "warning",
        checkType: "reproai_exhibit_no_export",
        target: input.path,
        line: cur.start + 1,
        message: `Labeled section '${cur.label}' has no detected table export command`,
      });
    } else if (cur.kind === "figure" && !GRAPH_EXPORT_RE.test(body)) {
      diagnostics.push({
        source: "reproai",
        severity: "warning",
        checkType: "reproai_exhibit_no_export",
        target: input.path,
        line: cur.start + 1,
        message: `Labeled section '${cur.label}' has no detected figure export/graphics-device call`,
      });
    }
  }

  return diagnostics;
}

export function auditReplicationPackage(
  scripts: ReplicationScriptInput[],
): ReplicationPackageReport {
  const languages: Record<ScriptLanguage, number> = {
    stata: 0,
    r: 0,
    python: 0,
    unknown: 0,
  };
  const diagnostics: ReplicationDiagnostic[] = [];
  for (const script of scripts) {
    const lang = script.language ?? detectScriptLanguage(script.path);
    languages[lang] += 1;
    for (const d of auditReplicationScript({ ...script, language: lang })) {
      diagnostics.push(d);
    }
  }
  let errorCount = 0;
  let warningCount = 0;
  for (const d of diagnostics) {
    if (d.severity === "error") errorCount += 1;
    else if (d.severity === "warning") warningCount += 1;
  }
  return {
    fileCount: scripts.length,
    languages,
    errorCount,
    warningCount,
    diagnostics,
  };
}

// ============================================================================
// 2. readme-bot: Social Science Data Editors (SSDE) Template README Auditor
//    Credit: social-science-data-editors/readme-bot@22fadf6 (MIT, SSDE)
// ============================================================================

export interface ReadmeAuditReport {
  applicable: boolean;
  detectedDomain: "social-science" | "non-ssde";
  presentSections: string[];
  missingSections: string[];
  placeholderHits: string[];
  hasSoftwareVersion: boolean;
  hasRuntimeEstimate: boolean;
  hasRandomSeedNote: boolean;
  scoreFraction: number;
  diagnostics: ReplicationDiagnostic[];
}

const SSDE_SECTION_SPECS: Array<{ id: string; label: string; pattern: RegExp }> = [
  { id: "overview", label: "Overview", pattern: /^#{1,3}\s+.*(overview|summary|introduction)/im },
  {
    id: "data_availability",
    label: "Data Availability and Provenance Statements",
    pattern: /^#{1,3}\s+.*(data\s+availability|provenance|statement\s+about\s+rights)/im,
  },
  {
    id: "dataset_list",
    label: "Dataset List",
    pattern: /^#{1,3}\s+.*(dataset\s+list|data\s+files|data\s+description)/im,
  },
  {
    id: "computational_requirements",
    label: "Computational Requirements",
    pattern: /^#{1,3}\s+.*(computational\s+requirements|software\s+requirements|hardware|environment)/im,
  },
  {
    id: "program_description",
    label: "Description of Programs/Code",
    pattern: /^#{1,3}\s+.*(description\s+of\s+programs|programs\/code|code\s+description|scripts)/im,
  },
  {
    id: "instructions",
    label: "Instructions to Replicators",
    pattern: /^#{1,3}\s+.*(instructions\s+to\s+replicators|how\s+to\s+run|replication\s+instructions)/im,
  },
  {
    id: "tables_figures",
    label: "List of Tables and Programs",
    pattern: /^#{1,3}\s+.*(list\s+of\s+tables|tables\s+and\s+figures|exhibits|mapping\s+of\s+tables)/im,
  },
  {
    id: "references",
    label: "References",
    pattern: /^#{1,3}\s+.*(references|citations|bibliography)/im,
  },
];

const README_PLACEHOLDER_PATTERNS: RegExp[] = [
  /\[AUTHOR TO (?:PROVIDE|VERIFY)[^\]]*\]/gi,
  /\[INSERT [^\]]+\]/gi,
  /\bGuidance:\s/g,
  /Delete this (?:text|section|instruction)/gi,
  /\bTBD\b|\bTODO\b/g,
];

const SOFTWARE_VERSION_RE =
  /\b(?:Stata(?:\s*(?:MP|SE|IC))?\s*\d{1,2}(?:\.\d+)?|R\s*(?:version\s*)?\d\.\d+(?:\.\d+)?|Python\s*\d\.\d+(?:\.\d+)?|MATLAB\s*R20\d\d[ab]|Julia\s*\d\.\d+)\b/i;
const RUNTIME_RE =
  /\b(?:\d+(?:\.\d+)?\s*(?:seconds?|secs?|minutes?|mins?|hours?|hrs?|days?)|approx(?:imately)?\s+\d+\s*(?:min|hr|hour|sec)|runtime|wall[- ]?clock|memory\s+and\s+runtime)\b/i;
const SEED_NOTE_RE = /\b(?:seed|rng|random\s+number|pseudorandom|set\.seed|set\s+seed)\b/i;
const SSDE_DOMAIN_CUE_RE =
  /\b(?:stata|\w+\.do\b|aea\s+data|icpsr|dataverse|instructions\s+to\s+replicators|statement\s+about\s+rights|data\s+availability\s+and\s+provenance|list\s+of\s+tables\s+and\s+programs|social\s+science\s+data\s+editors|openicpsr)\b|\[AUTHOR TO (?:PROVIDE|VERIFY)/i;

export function auditReplicationReadme(
  readmeText: string,
  options?: { requiresRandomSeed?: boolean; domain?: "social-science" | "auto" },
): ReadmeAuditReport {
  const presentSections: string[] = [];
  const missingSections: string[] = [];
  const diagnostics: ReplicationDiagnostic[] = [];

  for (const spec of SSDE_SECTION_SPECS) {
    if (spec.pattern.test(readmeText)) presentSections.push(spec.label);
    else missingSections.push(spec.label);
  }

  const placeholderHits: string[] = [];
  for (const pat of README_PLACEHOLDER_PATTERNS) {
    for (const m of readmeText.matchAll(pat)) {
      if (m[0]) placeholderHits.push(m[0]);
    }
  }

  const hasSoftwareVersion = SOFTWARE_VERSION_RE.test(readmeText);
  const hasRuntimeEstimate = RUNTIME_RE.test(readmeText);
  const hasRandomSeedNote = SEED_NOTE_RE.test(readmeText);
  const isSocialScience =
    SSDE_DOMAIN_CUE_RE.test(readmeText) || presentSections.length >= 4;
  const detectedDomain: "social-science" | "non-ssde" = isSocialScience
    ? "social-science"
    : "non-ssde";
  const applicable = options?.domain === "auto" ? isSocialScience : true;

  if (!applicable) {
    return {
      applicable: false,
      detectedDomain,
      presentSections,
      missingSections,
      placeholderHits,
      hasSoftwareVersion,
      hasRuntimeEstimate,
      hasRandomSeedNote,
      scoreFraction: presentSections.length / SSDE_SECTION_SPECS.length,
      diagnostics: [],
    };
  }

  if (placeholderHits.length > 0) {
    diagnostics.push({
      source: "readme-bot",
      severity: "error",
      checkType: "ssde_readme_unremoved_placeholders",
      target: "README",
      message: `${placeholderHits.length} unremoved template placeholder(s) found: ${placeholderHits.slice(0, 4).join(", ")}`,
      details: { count: placeholderHits.length },
    });
  }

  if (missingSections.length > 0) {
    diagnostics.push({
      source: "readme-bot",
      severity: missingSections.length >= 4 ? "error" : "warning",
      checkType: "ssde_readme_missing_sections",
      target: "README",
      message: `Missing ${missingSections.length}/${SSDE_SECTION_SPECS.length} SSDE Template README section(s): ${missingSections.join("; ")}`,
      details: { missingCount: missingSections.length },
    });
  }

  if (!hasSoftwareVersion) {
    diagnostics.push({
      source: "readme-bot",
      severity: "warning",
      checkType: "ssde_readme_missing_software_version",
      target: "README",
      message: "No specific software version (e.g., Stata 18, R 4.4.1, Python 3.12) documented in README",
    });
  }

  if (!hasRuntimeEstimate) {
    diagnostics.push({
      source: "readme-bot",
      severity: "warning",
      checkType: "ssde_readme_missing_runtime",
      target: "README",
      message: "No approximate runtime or hardware requirement documented in README",
    });
  }

  if (options?.requiresRandomSeed && !hasRandomSeedNote) {
    diagnostics.push({
      source: "readme-bot",
      severity: "warning",
      checkType: "ssde_readme_missing_seed_note",
      target: "README",
      message: "Package uses randomness but README does not document where random seeds are set",
    });
  }

  return {
    applicable: true,
    detectedDomain,
    presentSections,
    missingSections,
    placeholderHits,
    hasSoftwareVersion,
    hasRuntimeEstimate,
    hasRandomSeedNote,
    scoreFraction: presentSections.length / SSDE_SECTION_SPECS.length,
    diagnostics,
  };
}

// ============================================================================
// 3. osaudit: Mechanical Number-to-Results Traceability & Chance-Match Guard
//    Credit: ASSERT-KTH/osaudit@ac0540e (MIT, Martin Monperrus)
// ============================================================================

export interface PrintedNumberClaim {
  raw: string;
  value: number;
  decimals: number;
  percent: boolean;
  location?: string;
}

export interface DeclaredDerivation {
  printedRaw: string;
  expression: string;
  computedValue: number;
}

export interface NumberTraceAuditReport {
  checkedCount: number;
  tracedCount: number;
  untracedCount: number;
  chanceMatchCount: number;
  deriveMismatchCount: number;
  diagnostics: ReplicationDiagnostic[];
}

const OSAUDIT_NEIGHBOURS = 10;
const OSAUDIT_CHANCE_THRESHOLD = 5;

function numberMatchesPrinted(claim: PrintedNumberClaim, candidateValue: number): boolean {
  if (!Number.isFinite(candidateValue)) return false;
  const halfUlp = 0.5 * 10 ** -claim.decimals + 1e-12;
  if (Math.abs(candidateValue - claim.value) <= halfUlp) return true;
  if (claim.percent) {
    const asRatio = claim.value / 100;
    const halfRatio = 0.5 * 10 ** -(claim.decimals + 2) + 1e-12;
    if (Math.abs(candidateValue - asRatio) <= halfRatio) return true;
  }
  return false;
}

function suggestSimpleDerivations(
  claim: PrintedNumberClaim,
  namedValues: Array<[string, number]>,
  maxSuggestions = 3,
): string[] {
  const suggestions: string[] = [];
  const ints = namedValues.filter(([, v]) => Number.isInteger(v));

  if (!claim.percent && claim.decimals === 0) {
    for (let i = 0; i < ints.length && suggestions.length < maxSuggestions; i += 1) {
      const a = ints[i];
      if (!a) continue;
      for (let j = 0; j < ints.length && suggestions.length < maxSuggestions; j += 1) {
        if (i === j) continue;
        const b = ints[j];
        if (!b) continue;
        if (i < j && a[1] + b[1] === claim.value) {
          suggestions.push(`${a[0]} + ${b[0]}`);
        } else if (a[1] - b[1] === claim.value) {
          suggestions.push(`${a[0]} - ${b[0]}`);
        }
      }
    }
    return suggestions;
  }

  for (let i = 0; i < ints.length && suggestions.length < maxSuggestions; i += 1) {
    const a = ints[i];
    if (!a) continue;
    for (let j = 0; j < ints.length && suggestions.length < maxSuggestions; j += 1) {
      if (i === j) continue;
      const b = ints[j];
      if (!b || b[1] === 0) continue;
      if (numberMatchesPrinted(claim, a[1] / b[1])) {
        suggestions.push(`${a[0]} / ${b[0]}`);
      }
    }
  }
  return suggestions;
}

export function auditPaperNumbersAgainstResults(
  claims: PrintedNumberClaim[],
  resultsMap: Record<string, number>,
  derivations: DeclaredDerivation[] = [],
  allowedRaws: string[] = [],
): NumberTraceAuditReport {
  const namedValues = Object.entries(resultsMap).filter(([, v]) => Number.isFinite(v));
  const rawValues = namedValues.map(([, v]) => v);
  const deriveByRaw = new Map<string, DeclaredDerivation>();
  for (const d of derivations) deriveByRaw.set(d.printedRaw, d);
  const allowedSet = new Set(allowedRaws);

  const diagnostics: ReplicationDiagnostic[] = [];
  let tracedCount = 0;
  let untracedCount = 0;
  let chanceMatchCount = 0;
  let deriveMismatchCount = 0;

  for (const claim of claims) {
    const target = claim.location ? `${claim.location}:${claim.raw}` : claim.raw;
    if (allowedSet.has(claim.raw)) {
      tracedCount += 1;
      continue;
    }

    const declared = deriveByRaw.get(claim.raw);
    if (declared) {
      if (numberMatchesPrinted(claim, declared.computedValue)) {
        tracedCount += 1;
      } else {
        deriveMismatchCount += 1;
        diagnostics.push({
          source: "osaudit",
          severity: "error",
          checkType: "osaudit_derive_mismatch",
          target,
          message: `Declared derivation '${declared.expression}' evaluates to ${declared.computedValue}, which does not round to printed '${claim.raw}'`,
          details: { computedValue: declared.computedValue, printedValue: claim.value },
        });
      }
      continue;
    }

    const directMatch = rawValues.some((v) => numberMatchesPrinted(claim, v));
    if (!directMatch) {
      untracedCount += 1;
      const hints = suggestSimpleDerivations(claim, namedValues);
      diagnostics.push({
        source: "osaudit",
        severity: "error",
        checkType: "osaudit_untraced_number",
        target,
        message:
          hints.length > 0
            ? `Printed number '${claim.raw}' matches no results value directly (possible derivation: ${hints.join(", ")})`
            : `Printed number '${claim.raw}' matches no computational results value or declared derivation`,
      });
      continue;
    }

    // osaudit chance-match check: if > 5 of the 10 nearest rounding-grid neighbors also match directly,
    // the results table is too dense for a direct match to prove provenance without an explicit derivation.
    const step = 10 ** -claim.decimals;
    let neighbourHits = 0;
    const halfSpan = OSAUDIT_NEIGHBOURS / 2;
    for (let k = -halfSpan; k <= halfSpan; k += 1) {
      if (k === 0) continue;
      const neighbour: PrintedNumberClaim = {
        ...claim,
        value: Number((claim.value + k * step).toFixed(Math.max(0, claim.decimals))),
      };
      if (rawValues.some((v) => numberMatchesPrinted(neighbour, v))) {
        neighbourHits += 1;
      }
    }
    if (neighbourHits > OSAUDIT_CHANCE_THRESHOLD) {
      chanceMatchCount += 1;
      diagnostics.push({
        source: "osaudit",
        severity: "warning",
        checkType: "osaudit_chance_match",
        target,
        message: `Direct match for '${claim.raw}' is a chance match (${neighbourHits}/${OSAUDIT_NEIGHBOURS} adjacent grid values also match results); require an explicit named derivation`,
        details: { neighbourHits, neighbourTotal: OSAUDIT_NEIGHBOURS },
      });
    } else {
      tracedCount += 1;
    }
  }

  return {
    checkedCount: claims.length,
    tracedCount,
    untracedCount,
    chanceMatchCount,
    deriveMismatchCount,
    diagnostics,
  };
}

// ============================================================================
// 4. HonestDiD: Rambachan & Roth (2023) Parallel-Trends Sensitivity Bounds
//    Credit: asheshrambachan/HonestDiD@6813f02 (MIT, HonestDiD authors)
// ============================================================================

export interface HonestDiDInput {
  /** Pre-treatment event-study coefficients ordered chronologically [beta_{-K}, ..., beta_{-1}] (beta_0 = 0 omitted). */
  preBetas: number[];
  /** Post-treatment event-study coefficients ordered chronologically [beta_1, ..., beta_T]. */
  postBetas: number[];
  /** Non-negative target weights l over post periods (defaults to [1, 0, ..., 0] for first post period). */
  lVec?: number[];
  /** Optional standard error of l' * beta_post for confidence-set breakdown (normal approximation). */
  postSe?: number;
  /** Significance level alpha for CI breakdown (default 0.05). */
  alpha?: number;
  /** Mbar grid for Delta^RM(Mbar) relative magnitudes (default [0, 0.5, 1, 1.5, 2]). */
  mbarGrid?: number[];
  /** M grid for Delta^SD(M) smoothness (default [0, 0.01, 0.02, 0.05]). */
  mSmoothGrid?: number[];
}

export interface SensitivityInterval {
  parameter: number;
  lb: number;
  ub: number;
  includesZero: boolean;
  ciLb?: number;
  ciUb?: number;
  ciIncludesZero?: boolean;
}

export interface HonestDiDReport {
  pointEstimate: number;
  maxPreFirstDiff: number;
  lastPreSlope: number;
  rmWeightSum: number;
  sdQuadraticWeightSum: number;
  rmBreakdownPoint: number | null;
  rmBreakdownCi: number | null;
  sdBreakdownPoint: number | null;
  sdBreakdownCi: number | null;
  rmGrid: SensitivityInterval[];
  sdGrid: SensitivityInterval[];
  diagnostics: ReplicationDiagnostic[];
}

function invNormCdfApprox(p: number): number {
  // Peter John Acklam rational approximation (max abs error < 1.15e-9).
  if (p <= 0 || p >= 1) return Number.NaN;
  const a1 = -3.969683028665376e1;
  const a2 = 2.209460984245205e2;
  const a3 = -2.759285104469687e2;
  const a4 = 1.38357751867269e2;
  const a5 = -3.066479806614716e1;
  const a6 = 2.506628277459239;
  const b1 = -5.447609879822406e1;
  const b2 = 1.615858368580409e2;
  const b3 = -1.556989798598866e2;
  const b4 = 6.680131188771972e1;
  const b5 = -1.328068155288572e1;
  const c1 = -7.784894002430293e-3;
  const c2 = -3.223964580411365e-1;
  const c3 = -2.400758277161838;
  const c4 = -2.549732539343734;
  const c5 = 4.374664141464968;
  const c6 = 2.938163982698783;
  const d1 = 7.784695709041462e-3;
  const d2 = 3.224671290700398e-1;
  const d3 = 2.445134137142996;
  const d4 = 3.754408661907416;
  const pLow = 0.02425;
  const pHigh = 1 - pLow;
  if (p < pLow) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (((((c1 * q + c2) * q + c3) * q + c4) * q + c5) * q + c6) / ((((d1 * q + d2) * q + d3) * q + d4) * q + 1);
  }
  if (p <= pHigh) {
    const q = p - 0.5;
    const r = q * q;
    return ((((((a1 * r + a2) * r + a3) * r + a4) * r + a5) * r + a6) * q) / (((((b1 * r + b2) * r + b3) * r + b4) * r + b5) * r + 1);
  }
  const q = Math.sqrt(-2 * Math.log(1 - p));
  return -(((((c1 * q + c2) * q + c3) * q + c4) * q + c5) * q + c6) / ((((d1 * q + d2) * q + d3) * q + d4) * q + 1);
}

export function computeHonestDiDBounds(input: HonestDiDInput): HonestDiDReport {
  const { preBetas, postBetas } = input;
  const numPost = postBetas.length;
  const lVec =
    input.lVec && input.lVec.length === numPost
      ? input.lVec
      : postBetas.map((_, idx) => (idx === 0 ? 1 : 0));

  let pointEstimate = 0;
  let rmWeightSum = 0;
  let sdQuadraticWeightSum = 0;
  for (let i = 0; i < numPost; i += 1) {
    const t = i + 1;
    const l = lVec[i] ?? 0;
    const b = postBetas[i] ?? 0;
    pointEstimate += l * b;
    rmWeightSum += Math.abs(l) * t;
    sdQuadraticWeightSum += Math.abs(l) * ((t * (t + 1)) / 2);
  }

  // Pre-period first differences with delta_0 = 0: [beta_{-K}, ..., beta_{-1}, 0].
  const preWithZero = [...preBetas, 0];
  let maxPreFirstDiff = 0;
  for (let i = 1; i < preWithZero.length; i += 1) {
    const diff = Math.abs((preWithZero[i] ?? 0) - (preWithZero[i - 1] ?? 0));
    if (diff > maxPreFirstDiff) maxPreFirstDiff = diff;
  }
  const lastPreBeta = preBetas.length > 0 ? (preBetas[preBetas.length - 1] ?? 0) : 0;
  const lastPreSlope = 0 - lastPreBeta; // delta_0 - delta_{-1}

  const alpha = input.alpha ?? 0.05;
  const zCrit = invNormCdfApprox(1 - alpha / 2);
  const seMargin = input.postSe !== undefined && input.postSe >= 0 ? zCrit * input.postSe : null;

  const mbarGrid = input.mbarGrid ?? [0, 0.5, 1, 1.5, 2];
  const rmGrid: SensitivityInterval[] = [];
  for (const mbar of mbarGrid) {
    const halfBias = mbar * maxPreFirstDiff * rmWeightSum;
    const lb = pointEstimate - halfBias;
    const ub = pointEstimate + halfBias;
    const row: SensitivityInterval = {
      parameter: mbar,
      lb,
      ub,
      includesZero: lb <= 0 && ub >= 0,
    };
    if (seMargin !== null) {
      row.ciLb = lb - seMargin;
      row.ciUb = ub + seMargin;
      row.ciIncludesZero = row.ciLb <= 0 && row.ciUb >= 0;
    }
    rmGrid.push(row);
  }

  // Linear extrapolation of last pre-trend slope for Delta^SD(M):
  // delta_t in [t * lastPreSlope - M * t*(t+1)/2, t * lastPreSlope + M * t*(t+1)/2]
  let linearTrendShift = 0;
  for (let i = 0; i < numPost; i += 1) {
    linearTrendShift += (lVec[i] ?? 0) * (i + 1) * lastPreSlope;
  }
  const sdCenter = pointEstimate - linearTrendShift;

  const mSmoothGrid = input.mSmoothGrid ?? [0, 0.01, 0.02, 0.05];
  const sdGrid: SensitivityInterval[] = [];
  for (const m of mSmoothGrid) {
    const halfBias = m * sdQuadraticWeightSum;
    const lb = sdCenter - halfBias;
    const ub = sdCenter + halfBias;
    const row: SensitivityInterval = {
      parameter: m,
      lb,
      ub,
      includesZero: lb <= 0 && ub >= 0,
    };
    if (seMargin !== null) {
      row.ciLb = lb - seMargin;
      row.ciUb = ub + seMargin;
      row.ciIncludesZero = row.ciLb <= 0 && row.ciUb >= 0;
    }
    sdGrid.push(row);
  }

  const rmDenom = maxPreFirstDiff * rmWeightSum;
  const rmBreakdownPoint = rmDenom > 0 ? Math.abs(pointEstimate) / rmDenom : null;
  const rmBreakdownCi =
    rmDenom > 0 && seMargin !== null
      ? Math.max(0, (Math.abs(pointEstimate) - seMargin) / rmDenom)
      : null;

  const sdBreakdownPoint =
    sdQuadraticWeightSum > 0 ? Math.abs(sdCenter) / sdQuadraticWeightSum : null;
  const sdBreakdownCi =
    sdQuadraticWeightSum > 0 && seMargin !== null
      ? Math.max(0, (Math.abs(sdCenter) - seMargin) / sdQuadraticWeightSum)
      : null;

  const diagnostics: ReplicationDiagnostic[] = [];
  if (rmBreakdownCi !== null && seMargin !== null && Math.abs(pointEstimate) > seMargin && rmBreakdownCi < 0.5) {
    diagnostics.push({
      source: "HonestDiD",
      severity: "warning",
      checkType: "honestdid_fragile_parallel_trends",
      target: "Delta^RM(Mbar)",
      message: `Event-study CI breaks down at Mbar* = ${rmBreakdownCi.toFixed(3)} (< 0.5): post-treatment significance disappears under less than half the observed max pre-trend jump (${maxPreFirstDiff.toFixed(4)})`,
      details: {
        rmBreakdownCi: Number(rmBreakdownCi.toFixed(4)),
        rmBreakdownPoint: rmBreakdownPoint !== null ? Number(rmBreakdownPoint.toFixed(4)) : 0,
        maxPreFirstDiff: Number(maxPreFirstDiff.toFixed(4)),
      },
    });
  } else if (rmBreakdownPoint !== null && rmBreakdownPoint < 0.5 && Math.abs(pointEstimate) > 0) {
    diagnostics.push({
      source: "HonestDiD",
      severity: "warning",
      checkType: "honestdid_fragile_point_estimate",
      target: "Delta^RM(Mbar)",
      message: `Identified set includes zero at Mbar* = ${rmBreakdownPoint.toFixed(3)} (< 0.5) relative to max observed pre-trend jump (${maxPreFirstDiff.toFixed(4)})`,
      details: {
        rmBreakdownPoint: Number(rmBreakdownPoint.toFixed(4)),
        maxPreFirstDiff: Number(maxPreFirstDiff.toFixed(4)),
      },
    });
  }

  return {
    pointEstimate,
    maxPreFirstDiff,
    lastPreSlope,
    rmWeightSum,
    sdQuadraticWeightSum,
    rmBreakdownPoint,
    rmBreakdownCi,
    sdBreakdownPoint,
    sdBreakdownCi,
    rmGrid,
    sdGrid,
    diagnostics,
  };
}

// ============================================================================
// 5. omvb: Debiased / LinearDML Omitted-Variable-Bias Sensitivity Bounds
//    Credit: syrgkanislab/omvb@6bd97d8 (MIT, Victor Syrgkanis et al.)
// ============================================================================

export interface OmvbSummaryInput {
  theta: number;
  sigmaSq: number;
  nuSq: number;
  /** "dr" uses S = sqrt(sigmaSq * nuSq); "dml" uses S = sqrt(sigmaSq / nuSq) (matches omvb/sensitivity.py). */
  mode?: "dr" | "dml";
  etaYSq: number;
  etaASq: number;
  nullValue?: number;
}

export interface OmvbSensitivityResult {
  theta: number;
  scaleS: number;
  biasBound: number;
  lower: number;
  upper: number;
  includesNull: boolean;
  robustnessValue: number;
  diagnostics: ReplicationDiagnostic[];
}

export interface DmlResidualsSensitivityResult extends OmvbSensitivityResult {
  seTheta: number;
  seLower: number;
  seUpper: number;
  ciLower: number;
  ciUpper: number;
  ciIncludesNull: boolean;
}

/** Exact analytical solution to S * sqrt(t^2 / (1 - t)) = |theta - nullValue| for t in [0, 1). */
export function computeOmvbRobustnessValue(
  theta: number,
  scaleS: number,
  nullValue = 0,
): number {
  const gap = Math.abs(theta - nullValue);
  if (gap <= 0) return 0;
  if (scaleS <= 0) return 1;
  const rSq = (gap / scaleS) ** 2;
  return (-rSq + Math.sqrt(rSq * rSq + 4 * rSq)) / 2;
}

export function computeOmvbSensitivityBounds(input: OmvbSummaryInput): OmvbSensitivityResult {
  const mode = input.mode ?? "dr";
  const nullValue = input.nullValue ?? 0;
  const scaleS =
    mode === "dml"
      ? Math.sqrt(Math.max(0, input.sigmaSq) / Math.max(1e-18, input.nuSq))
      : Math.sqrt(Math.max(0, input.sigmaSq * input.nuSq));
  const clampedEtaA = Math.min(0.999999, Math.max(0, input.etaASq));
  const clampedEtaY = Math.min(1, Math.max(0, input.etaYSq));
  const caSq = clampedEtaA / (1 - clampedEtaA);
  const biasBound = scaleS * Math.sqrt(caSq * clampedEtaY);
  const lower = input.theta - biasBound;
  const upper = input.theta + biasBound;
  const includesNull = lower <= nullValue && upper >= nullValue;
  const robustnessValue = computeOmvbRobustnessValue(input.theta, scaleS, nullValue);

  const diagnostics: ReplicationDiagnostic[] = [];
  if (robustnessValue > 0 && robustnessValue < 0.02) {
    diagnostics.push({
      source: "omvb",
      severity: "warning",
      checkType: "omvb_low_robustness_value",
      target: "RV",
      message: `Causal-ML estimate is highly sensitive to omitted confounding (RV = ${(robustnessValue * 100).toFixed(2)}% < 2% residual variance explained in both outcome and treatment)`,
      details: { robustnessValue: Number(robustnessValue.toFixed(5)), scaleS: Number(scaleS.toFixed(5)) },
    });
  }

  return {
    theta: input.theta,
    scaleS,
    biasBound,
    lower,
    upper,
    includesNull,
    robustnessValue,
    diagnostics,
  };
}

/** Sample-level LinearDML sensitivity bounds mirroring syrgkanislab/omvb/sensitivity.py::dml_sensitivity_bounds_single. */
export function computeDmlResidualsSensitivity(
  yRes: number[],
  tRes: number[],
  etaYSq: number,
  etaASq: number,
  alpha = 0.05,
  nullValue = 0,
): DmlResidualsSensitivityResult {
  const n = Math.min(yRes.length, tRes.length);
  if (n === 0) {
    return {
      theta: 0,
      scaleS: 0,
      biasBound: 0,
      lower: 0,
      upper: 0,
      includesNull: true,
      robustnessValue: 0,
      seTheta: 0,
      seLower: 0,
      seUpper: 0,
      ciLower: 0,
      ciUpper: 0,
      ciIncludesNull: true,
      diagnostics: [],
    };
  }

  let sumT2 = 0;
  let sumYT = 0;
  for (let i = 0; i < n; i += 1) {
    const y = yRes[i] ?? 0;
    const t = tRes[i] ?? 0;
    sumT2 += t * t;
    sumYT += y * t;
  }
  const nuSq = sumT2 / n;
  const theta = nuSq > 0 ? sumYT / sumT2 : 0;

  let sumEps2 = 0;
  for (let i = 0; i < n; i += 1) {
    const eps = (yRes[i] ?? 0) - (tRes[i] ?? 0) * theta;
    sumEps2 += eps * eps;
  }
  const sigmaSq = sumEps2 / n;

  const base = computeOmvbSensitivityBounds({
    theta,
    sigmaSq,
    nuSq,
    mode: "dml",
    etaYSq,
    etaASq,
    nullValue,
  });

  const clampedEtaA = Math.min(0.999999, Math.max(0, etaASq));
  const clampedEtaY = Math.min(1, Math.max(0, etaYSq));
  const coeff =
    base.scaleS > 0 ? Math.sqrt((clampedEtaA / (1 - clampedEtaA)) * clampedEtaY) / (2 * base.scaleS) : 0;

  let sumPsiTheta2 = 0;
  let sumPhiPlus2 = 0;
  let sumPhiMinus2 = 0;
  for (let i = 0; i < n; i += 1) {
    const y = yRes[i] ?? 0;
    const t = tRes[i] ?? 0;
    const eps = y - t * theta;
    const psiTheta = nuSq > 0 ? (eps * t) / nuSq : 0;
    const psiSigmaSq = eps * eps - sigmaSq;
    const psiNuSq = t * t - nuSq;
    const shift =
      nuSq > 0 ? coeff * (-(sigmaSq / (nuSq * nuSq)) * psiNuSq + (1 / nuSq) * psiSigmaSq) : 0;
    const phiPlus = psiTheta + shift;
    const phiMinus = psiTheta - shift;
    sumPsiTheta2 += psiTheta * psiTheta;
    sumPhiPlus2 += phiPlus * phiPlus;
    sumPhiMinus2 += phiMinus * phiMinus;
  }

  const seTheta = Math.sqrt(sumPsiTheta2 / (n * n));
  const seUpper = Math.sqrt(sumPhiPlus2 / (n * n));
  const seLower = Math.sqrt(sumPhiMinus2 / (n * n));
  const zCrit = invNormCdfApprox(1 - alpha); // one-sided for lower & upper bounds, matching omvb/sensitivity.py line 172
  const ciLower = base.lower - zCrit * seLower;
  const ciUpper = base.upper + zCrit * seUpper;

  return {
    ...base,
    seTheta,
    seLower,
    seUpper,
    ciLower,
    ciUpper,
    ciIncludesNull: ciLower <= nullValue && ciUpper >= nullValue,
  };
}
