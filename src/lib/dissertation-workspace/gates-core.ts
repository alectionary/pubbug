import type {
  DisagreementEntry,
  ThesisManifest,
  WorkspaceStore,
} from "./types";
import { basenameRel } from "./workspace-store";

export const BUNDLE_SCHEMA = "THESIS_WORKBENCH_BUNDLE_V1";

const DEFAULT_ALLOWED_DOMAINS = [
  "users.noreply.github.com",
  "example.com",
  "example.org",
];

const SENSITIVE_PARTICIPANT_COLUMNS = new Set([
  "participant_id",
  "subject_id",
  "student_id",
  "patient_id",
  "mrn",
  "dob",
  "birth_date",
  "ssn",
  "first_name",
  "last_name",
]);

const TRIVIAL_OUTCOMES = new Set([
  "no",
  "yes",
  "checked",
  "ok",
  "n/a",
  "none",
  "pass",
  "fail",
]);

const ALLOWED_BUNDLE_DISAGREEMENT_STATUSES = new Set([
  "open",
  "fixed_in_prose",
  "fixed_in_code",
  "explained",
  "deferred",
]);

const WINDOWS_HOME_PATH_RE = /[A-Za-z]:[/\\][Uu]sers[/\\][^/\\\s"'`<>|;,)(\]]+[/\\]/g;
const UNIX_HOME_PATH_RE = /\/(?:Users|home)\/[^/\s"'`<>|;,)(\]]+\//g;
const API_SECRET_TOKEN_RE =
  /(?<![A-Za-z0-9_-])(?:AIza[A-Za-z0-9_-]{20,}|sk-[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|Bearer[ \t]+[A-Za-z0-9._-]{20,})/g;
const SSN_PATTERN_RE = /(?<![\d-])\b\d{3}-\d{2}-\d{4}\b(?![\d-])/g;
const EMAIL_ADDRESS_RE = /\b[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)\b/g;

export interface EgressFinding {
  kind:
    | "raw_participant_table"
    | "personal_home_path"
    | "api_secret_token"
    | "ssn_pattern"
    | "email_address";
  severity: "HIGH" | "MEDIUM";
  count: number;
  sample: string;
}

export interface EgressScanResult {
  clean: boolean;
  highSeverityCount: number;
  findings: EgressFinding[];
  redactedText: string;
}

export interface RubricEvaluation {
  passed: boolean;
  reasons: string[];
}

export interface DowngradedDisagreement {
  id: string;
  chapter: string;
  previousStatus: string;
  gate: "invalid_status" | "two_hypothesis_rubric" | "unexecuted_job_output";
  reason: string;
  reasons: string[];
  missingOutputs?: string[] | undefined;
}

export interface BundleAuditResult {
  bundle: Record<string, unknown>;
  downgradedDisagreements: DowngradedDisagreement[];
  warnings: string[];
  aiDisclosure: {
    touchedByAi: boolean;
    appliedAt: string;
    summary: string;
    filesWrittenCount: number;
    downgradedCount: number;
  };
}

function normalizeHeaderCell(cell: string): string {
  return String(cell || "")
    .trim()
    .replace(/^["']|["']$/g, "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
}

function detectRawParticipantTables(
  rawText: string,
): Array<{ format: "TSV" | "CSV"; matchedCols: string[]; dataRows: number }> {
  const lines = rawText.split(/\r?\n/);
  const matches: Array<{ format: "TSV" | "CSV"; matchedCols: string[]; dataRows: number }> = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line || !line.trim()) continue;

    for (const delim of ["\t", ","] as const) {
      if (!line.includes(delim)) continue;
      const cells = line.split(delim);
      if (cells.length < 2) continue;

      const normalized = cells.map(normalizeHeaderCell);
      const matchedCols: string[] = [];
      for (let c = 0; c < normalized.length; c++) {
        const cellText = cells[c] ?? "";
        const normCol = normalized[c] ?? "";
        if (cellText.trim().length <= 64 && SENSITIVE_PARTICIPANT_COLUMNS.has(normCol)) {
          matchedCols.push(normCol);
        }
      }
      if (matchedCols.length === 0) continue;

      let dataRows = 0;
      let j = i + 1;
      while (j < lines.length) {
        const nextLine = lines[j];
        if (!nextLine || !nextLine.trim()) break;
        if (!nextLine.includes(delim)) break;
        if (nextLine.split(delim).length < 2) break;
        dataRows += 1;
        j += 1;
      }

      if (dataRows >= 8) {
        matches.push({
          format: delim === "\t" ? "TSV" : "CSV",
          matchedCols: [...new Set(matchedCols)],
          dataRows,
        });
        i = j - 1;
        break;
      }
    }
  }

  return matches;
}

function maskSecretSample(token: string): string {
  if (/^Bearer[ \t]+/.test(token)) {
    const rest = token.replace(/^Bearer[ \t]+/, "");
    return `Bearer ${rest.slice(0, 4)}…`;
  }
  return `${token.slice(0, 6)}…`;
}

/**
 * Deterministic outbound privacy and secret scanner for prompts and exports.
 */
export function scanOutboundEgress(
  text: unknown,
  { allowedDomains = DEFAULT_ALLOWED_DOMAINS }: { allowedDomains?: string[] | undefined } = {},
): EgressScanResult {
  const raw = String(text ?? "");
  const findings: EgressFinding[] = [];

  const participantTables = detectRawParticipantTables(raw);
  const firstTable = participantTables[0];
  if (firstTable) {
    findings.push({
      kind: "raw_participant_table",
      severity: "HIGH",
      count: participantTables.length,
      sample: `${firstTable.format} columns [${firstTable.matchedCols.join(", ")}] (${firstTable.dataRows} rows)`,
    });
  }

  let redactedText = raw;

  let homePathCount = 0;
  let homePathSample = "";
  redactedText = redactedText.replace(WINDOWS_HOME_PATH_RE, (match) => {
    homePathCount += 1;
    if (!homePathSample) homePathSample = match.slice(0, 48);
    return "[REDACTED_HOME_PATH]/";
  });
  redactedText = redactedText.replace(UNIX_HOME_PATH_RE, (match) => {
    homePathCount += 1;
    if (!homePathSample) homePathSample = match.slice(0, 48);
    return "[REDACTED_HOME_PATH]/";
  });
  if (homePathCount > 0) {
    findings.push({
      kind: "personal_home_path",
      severity: "MEDIUM",
      count: homePathCount,
      sample: homePathSample,
    });
  }

  let secretCount = 0;
  let secretSample = "";
  redactedText = redactedText.replace(API_SECRET_TOKEN_RE, (match) => {
    secretCount += 1;
    if (!secretSample) secretSample = maskSecretSample(match);
    return "[REDACTED_SECRET]";
  });
  if (secretCount > 0) {
    findings.push({
      kind: "api_secret_token",
      severity: "HIGH",
      count: secretCount,
      sample: secretSample,
    });
  }

  let ssnCount = 0;
  let ssnSample = "";
  redactedText = redactedText.replace(SSN_PATTERN_RE, (match) => {
    ssnCount += 1;
    if (!ssnSample) ssnSample = `***-**-${match.slice(-4)}`;
    return "[REDACTED_SSN]";
  });
  if (ssnCount > 0) {
    findings.push({
      kind: "ssn_pattern",
      severity: "HIGH",
      count: ssnCount,
      sample: ssnSample,
    });
  }

  const allowedList = Array.isArray(allowedDomains)
    ? allowedDomains.map((d) => String(d || "").trim().toLowerCase()).filter(Boolean)
    : [];
  const isAllowedDomain = (domain: string): boolean => {
    const lower = String(domain || "").toLowerCase();
    return allowedList.some((allowed) => lower === allowed || lower.endsWith(`.${allowed}`));
  };

  let emailCount = 0;
  let emailSample = "";
  redactedText = redactedText.replace(EMAIL_ADDRESS_RE, (match, domain: string) => {
    if (isAllowedDomain(domain)) return match;
    emailCount += 1;
    if (!emailSample) emailSample = match.slice(0, 48);
    return "[REDACTED_EMAIL]";
  });
  if (emailCount > 0) {
    findings.push({
      kind: "email_address",
      severity: "MEDIUM",
      count: emailCount,
      sample: emailSample,
    });
  }

  const highSeverityCount = findings.filter((f) => f.severity === "HIGH").length;

  return {
    clean: findings.length === 0,
    highSeverityCount,
    findings,
    redactedText,
  };
}

function normalizeSide(side: unknown): string {
  return String(side || "").trim().toLowerCase();
}

function isSubstantiveOutcome(outcome: unknown): boolean {
  if (typeof outcome !== "string") return false;
  const trimmed = outcome.trim();
  if (trimmed.length < 6) return false;
  const normalized = trimmed
    .toLowerCase()
    .replace(/[.!?,;:]+$/g, "")
    .trim();
  if (!normalized || TRIVIAL_OUTCOMES.has(normalized)) return false;
  return true;
}

/**
 * Evaluates a disagreement entry against the Two-Hypothesis Rule rubric.
 */
export function evaluateTwoHypothesisRubric(
  disagreement: unknown,
  { strict = true }: { strict?: boolean | undefined } = {},
): RubricEvaluation {
  const reasons: string[] = [];
  if (!disagreement || typeof disagreement !== "object") {
    return { passed: false, reasons: ["Disagreement entry is missing or invalid"] };
  }
  const d = disagreement as Partial<DisagreementEntry>;

  const hypotheses = Array.isArray(d.hypotheses) ? d.hypotheses : null;
  if (!hypotheses || hypotheses.length < 2) {
    reasons.push("Disagreement must include at least two competing hypotheses");
  }

  const list = hypotheses || [];
  const oursHypothesis = list.find((h) => {
    if (!h || typeof h !== "object") return false;
    const side = normalizeSide(h.side);
    return side === "ours" || side === "check";
  });

  if (!oursHypothesis) {
    reasons.push('Missing Hypothesis 1 entry with side "ours" (or "check")');
  }

  const status = String(d.status || "open").trim().toLowerCase();
  if (strict && status !== "open") {
    if (oursHypothesis) {
      if (oursHypothesis.tested !== true) {
        reasons.push('Hypothesis 1 ("ours") must be tested (tested: true) before closing');
      }
      if (!isSubstantiveOutcome(oursHypothesis.outcome)) {
        reasons.push(
          'Hypothesis 1 ("ours") outcome must be substantive (>= 6 chars, not bare yes/no/checked/ok/n/a/none/pass/fail)',
        );
      }
    }

    const hasOtherStatement = list.some((h) => {
      if (!h || typeof h !== "object" || h === oursHypothesis) return false;
      const side = normalizeSide(h.side);
      if (side === "ours" || side === "check") return false;
      return typeof h.statement === "string" && h.statement.trim().length > 0;
    });

    if (!hasOtherStatement) {
      reasons.push('At least one competing hypothesis (side !== "ours") must have a non-empty statement');
    }
  }

  return {
    passed: reasons.length === 0,
    reasons,
  };
}

function normalizeGateRelPath(relPath: unknown): string {
  return String(relPath || "")
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\.\/+/, "")
    .replace(/^\/+/, "");
}

function appendGateNote(existingResolution: unknown, note: string): string {
  const prev = String(existingResolution || "").trim();
  const tag = `[Gate: ${note}]`;
  if (!prev) return tag;
  if (prev.includes(tag)) return prev;
  return `${prev} ${tag}`;
}

function findReferencedOutputs(
  disagreement: Record<string, unknown>,
  outputSet: Set<string>,
): string[] {
  if (outputSet.size === 0) return [];
  const haystack = [
    String(disagreement.exhibit || ""),
    String(disagreement.resolution || ""),
    String(disagreement.computed || ""),
  ]
    .join("\n")
    .replace(/\\/g, "/")
    .toLowerCase();

  const matched: string[] = [];
  for (const outRel of outputSet) {
    const lowerRel = outRel.toLowerCase();
    const base = basenameRel(lowerRel);
    if (haystack.includes(lowerRel) || (base.includes(".") && haystack.includes(base))) {
      matched.push(outRel);
    }
  }
  return matched;
}

/**
 * Browser-pure audit of an incoming THESIS_WORKBENCH_BUNDLE_V1 payload.
 */
export function auditIncomingBundlePure(
  bundle: unknown,
  manifest: Partial<ThesisManifest> = {},
  { fileExists }: { fileExists?: ((relPath: string) => boolean) | undefined } = {},
): BundleAuditResult {
  const sanitizedBundle: Record<string, unknown> =
    bundle && typeof bundle === "object"
      ? (structuredClone(bundle) as Record<string, unknown>)
      : {};
  const checkExists = typeof fileExists === "function" ? fileExists : () => false;

  const chapters = Array.isArray(manifest.chapters) ? manifest.chapters : [];
  const defaultChapter = chapters[0]?.id ? String(chapters[0].id) : "";
  const validChapterIds = new Set(chapters.map((c) => String(c.id || "")).filter(Boolean));
  const resolveChapter = (id: unknown): string => {
    const cleaned = String(id || "").trim();
    if (validChapterIds.size > 0) {
      return cleaned && validChapterIds.has(cleaned) ? cleaned : defaultChapter;
    }
    return cleaned;
  };

  const existingById = new Map<string, DisagreementEntry>(
    (Array.isArray(manifest.disagreements) ? manifest.disagreements : [])
      .filter((d) => Boolean(d && d.id))
      .map((d) => [String(d.id), d]),
  );

  const unexecutedOutputs = new Set<string>();
  const unexecutedJobIds = new Set<string>();
  const unexecutedJobChapters = new Set<string>();
  const jobs = Array.isArray(sanitizedBundle.jobs) ? sanitizedBundle.jobs : [];

  for (const rawJob of jobs) {
    if (!rawJob || typeof rawJob !== "object") continue;
    const job = rawJob as Record<string, unknown>;
    const outputs = Array.isArray(job.outputs)
      ? job.outputs.map(normalizeGateRelPath).filter(Boolean)
      : [];
    if (outputs.length === 0) continue;

    let hasMissing = false;
    for (const outRel of outputs) {
      if (!checkExists(outRel)) {
        unexecutedOutputs.add(outRel);
        hasMissing = true;
      }
    }

    if (hasMissing) {
      if (job.id) unexecutedJobIds.add(String(job.id));
      const chId = resolveChapter(job.chapter || job.chapter_id);
      unexecutedJobChapters.add(chId || "__default__");
    }
  }

  const incomingBindings = Array.isArray(sanitizedBundle.bindings) ? sanitizedBundle.bindings : [];
  for (const rawB of incomingBindings) {
    if (!rawB || typeof rawB !== "object") continue;
    const b = rawB as Record<string, unknown>;
    const producedBy = b.produced_by_job || b.job_id;
    const rawOutputs = b.output_files ?? b.outputs ?? b.output;
    const bindingOutputs: unknown[] = Array.isArray(rawOutputs)
      ? rawOutputs
      : typeof rawOutputs === "string" && rawOutputs.trim()
        ? [rawOutputs]
        : [];
    const jobMatch = Boolean(producedBy && unexecutedJobIds.has(String(producedBy)));
    const outMatch = bindingOutputs.some((f) => unexecutedOutputs.has(normalizeGateRelPath(f)));
    if (jobMatch || outMatch) {
      unexecutedJobChapters.add(resolveChapter(b.chapter || b.chapter_id) || "__default__");
    }
  }
  for (const ch of chapters) {
    for (const b of Array.isArray(ch.bindings) ? ch.bindings : []) {
      const jobMatch = Boolean(b.produced_by_job && unexecutedJobIds.has(String(b.produced_by_job)));
      const outMatch =
        Array.isArray(b.output_files) &&
        b.output_files.some((f) => unexecutedOutputs.has(normalizeGateRelPath(f)));
      if (jobMatch || outMatch) {
        unexecutedJobChapters.add(resolveChapter(ch.id) || "__default__");
      }
    }
  }

  const downgradedDisagreements: DowngradedDisagreement[] = [];
  const warnings: string[] = [];
  const disagreements = Array.isArray(sanitizedBundle.disagreements)
    ? sanitizedBundle.disagreements
    : [];

  for (let i = 0; i < disagreements.length; i++) {
    const rawD = disagreements[i];
    if (!rawD || typeof rawD !== "object") continue;
    const d = rawD as Record<string, unknown>;

    const status = String(d.status || "open").trim().toLowerCase();
    if (status === "open") continue;

    const id = String(d.id || `dis-${i + 1}`);
    const existing = existingById.get(id);
    const disChapter = resolveChapter(d.chapter || existing?.chapter);
    const disChapterKey = disChapter || "__default__";

    if (!ALLOWED_BUNDLE_DISAGREEMENT_STATUSES.has(status)) {
      const reasonText = `Unrecognized disagreement status "${String(d.status)}" (valid: open, explained, fixed_in_prose, fixed_in_code, deferred)`;
      d.status = "open";
      d.resolution = appendGateNote(d.resolution, reasonText);
      downgradedDisagreements.push({
        id,
        chapter: disChapter,
        previousStatus: status,
        gate: "invalid_status",
        reason: reasonText,
        reasons: [reasonText],
      });
      warnings.push(
        `Disagreement ${id} downgraded from "${status}" to "open": ${reasonText}`,
      );
      continue;
    }

    const rubric = evaluateTwoHypothesisRubric(d, { strict: true });
    if (!rubric.passed) {
      const reasonText = rubric.reasons.join("; ");
      d.status = "open";
      d.resolution = appendGateNote(d.resolution, reasonText);
      downgradedDisagreements.push({
        id,
        chapter: disChapter,
        previousStatus: status,
        gate: "two_hypothesis_rubric",
        reason: reasonText,
        reasons: rubric.reasons,
      });
      warnings.push(
        `Disagreement ${id} downgraded from "${status}" to "open": ${reasonText}`,
      );
      continue;
    }

    const referencedMissing = findReferencedOutputs(d, unexecutedOutputs);
    const sameChapterUnexecuted = unexecutedJobChapters.has(disChapterKey);
    if (sameChapterUnexecuted || referencedMissing.length > 0) {
      const reasonText = "Declared compute job output has not been executed locally yet";
      d.status = "open";
      d.resolution = appendGateNote(d.resolution, reasonText);
      downgradedDisagreements.push({
        id,
        chapter: disChapter,
        previousStatus: status,
        gate: "unexecuted_job_output",
        reason: reasonText,
        reasons: [reasonText],
        ...(referencedMissing.length > 0 ? { missingOutputs: referencedMissing } : {}),
      });
      warnings.push(
        `Disagreement ${id} downgraded from "${status}" to "open": ${reasonText}`,
      );
    }
  }

  const filesWrittenCount = (
    Array.isArray(sanitizedBundle.files) ? sanitizedBundle.files : []
  ).filter((rawF) => {
    if (!rawF || typeof rawF !== "object") return false;
    const f = rawF as Record<string, unknown>;
    return Boolean(f.path && typeof f.content === "string");
  }).length;

  const aiDisclosure = {
    touchedByAi: true,
    appliedAt: new Date().toISOString(),
    summary: String(sanitizedBundle.summary || "Applied AI helper bundle"),
    filesWrittenCount,
    downgradedCount: downgradedDisagreements.length,
  };

  return {
    bundle: sanitizedBundle,
    downgradedDisagreements,
    warnings,
    aiDisclosure,
  };
}

/**
 * Browser-pure async bundle audit for any WorkspaceStore (including async-only
 * IndexedDB / FileSystemDirectoryHandle adapters without hasSync()).
 */
export async function auditIncomingBundleFromStore(
  store: WorkspaceStore | null | undefined,
  bundle: unknown,
  manifest: Partial<ThesisManifest> = {},
): Promise<BundleAuditResult> {
  const existingOutputs = new Set<string>();
  const bundleObj = bundle && typeof bundle === "object" ? (bundle as Record<string, unknown>) : {};
  const jobs = Array.isArray(bundleObj.jobs) ? bundleObj.jobs : [];
  for (const rawJob of jobs) {
    if (!rawJob || typeof rawJob !== "object") continue;
    const job = rawJob as Record<string, unknown>;
    if (!Array.isArray(job.outputs)) continue;
    for (const rawOut of job.outputs) {
      const norm = normalizeGateRelPath(rawOut);
      if (!norm || existingOutputs.has(norm)) continue;
      if (store && typeof store.exists === "function" && (await store.exists(norm))) {
        existingOutputs.add(norm);
      }
    }
  }
  return auditIncomingBundlePure(bundle, manifest, {
    fileExists: (outRel) => existingOutputs.has(normalizeGateRelPath(outRel)),
  });
}
