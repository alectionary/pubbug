import { byDoi } from "../registry";
import { normalizeIdentifier, calculate, type Proof } from "../proof";
import { scanContextGuardrails, type ContextGuardrail } from "./advanced";
import { fetchPaperDossier } from "./paper-fetch";
import type { publicData } from "../community";

export interface PreflightInput {
  doi?: string;
  lens:
    | "Image / Blot"
    | "Spectra / Vector"
    | "Spreadsheet / Source Data"
    | "Math / Tables"
    | "ML Code";
  location: string;
  summary: string;
  excerpt?: string;
  paperText?: string;
  competingExplanationsTested?: string[];
  proof?: PreflightProof;
  secondDiffR?: number;
  controlSecondDiffR?: number;
  relResidual?: number;
  controlRelResidual?: number;
  sourceSha256?: string;
}

/**
 * `proof` replays arithmetic: a reported number that cannot follow from its
 * inputs. A replay that reproduces the reported value means the paper's math is
 * fine, so the gate treats it as a false positive. That is the wrong test for
 * duplication, cloned-data, image or code findings, whose evidence is not a
 * recomputed number. `claim` makes the caller state that the finding really is
 * an arithmetic mismatch, and the lens must be one where such findings live.
 */
export const PROOF_CLAIM = "arithmetic_mismatch" as const;
export const PROOF_LENSES: ReadonlyArray<PreflightInput["lens"]> = [
  "Math / Tables",
  "ML Code",
];
export type PreflightProof = Proof & { claim: typeof PROOF_CLAIM };

export class PreflightInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PreflightInputError";
  }
}

/**
 * Returns a message when `proof` is attached to a finding it cannot describe,
 * or null when the input is acceptable. Runs before any scoring or network I/O.
 */
export function validatePreflightProof(input: {
  lens?: string;
  proof?: unknown;
}): string | null {
  if (input.proof === undefined || input.proof === null) return null;
  const claim = (input.proof as { claim?: unknown }).claim;
  if (claim !== PROOF_CLAIM) {
    return (
      'proof is only for arithmetic-mismatch claims (a reported number that cannot follow from its inputs). Set proof.claim to "arithmetic_mismatch" if that is what you are reporting. ' +
      "For duplication, cloned-data or constant-offset evidence, omit proof and use the lens evidence instead (secondDiffR with the Spectra / Vector lens, or xray_spreadsheet / compare_spectra output)."
    );
  }
  if (!PROOF_LENSES.includes(input.lens as PreflightInput["lens"])) {
    return (
      `proof cannot be attached to a "${String(input.lens)}" finding; it accepts arithmetic-mismatch claims under the ${PROOF_LENSES.map((l) => '"' + l + '"').join(" or ")} lens. ` +
      "Duplication or cloned-data evidence belongs in that lens's own evidence (for Spectra / Vector, pass secondDiffR) rather than in proof."
    );
  }
  return null;
}

export interface PreflightCheck {
  id: string;
  label: string;
  outcome: "pass" | "warn" | "block";
  detail: string;
}

export interface PreflightResult {
  status: "PASS" | "WARN_CHECK_CONTEXT" | "BLOCK_LIKELY_FP";
  readinessScore: number;
  blockers: PreflightCheck[];
  warnings: PreflightCheck[];
  passed: PreflightCheck[];
  contextGuardrails: ContextGuardrail[];
  existingFindings: Array<{ id: string; title: string; challenged?: boolean }>;
  publisherUpdates: Array<{ label: string; doi: string; date?: string }>;
  isRetracted: boolean;
  pubpeerSearchUrl?: string;
  sanitizedSummary: string;
}

const ACCUSATORY_TERMS = [
  { re: /\bfraud(?:ulent|ulently)?\b/gi, safe: "unexplained discrepancy" },
  { re: /\bfabricat(?:ed|ion|ing)\b/gi, safe: "inconsistent with reported inputs" },
  { re: /\bfalsif(?:ied|ication|ying)\b/gi, safe: "discrepant" },
  { re: /\bmanipulat(?:ed|ion|ing)\b/gi, safe: "altered or duplicated" },
  { re: /\bmisconduct\b/gi, safe: "data-integrity concern" },
  { re: /\bcheat(?:ed|ing)\b/gi, safe: "irregularity" },
  { re: /\bfak(?:ed|ing|e)\b/gi, safe: "synthetic-appearing" },
  { re: /\bdeliberately\b/gi, safe: "apparently" },
  { re: /\bintentionally\b/gi, safe: "apparently" },
];

export function sanitizeNeutralTone(text: string): {
  cleaned: string;
  flaggedTerms: string[];
} {
  const flagged: string[] = [];
  let cleaned = text;
  for (const { re, safe } of ACCUSATORY_TERMS) {
    const matches = cleaned.match(re);
    if (matches) {
      for (const m of matches) {
        if (!flagged.includes(m.toLowerCase())) flagged.push(m.toLowerCase());
      }
      cleaned = cleaned.replace(re, safe);
    }
  }
  return { cleaned, flaggedTerms: flagged };
}

export async function runAntiFalsePositivePreflight(
  input: PreflightInput,
  communityData?: {
    queue: ReturnType<typeof publicData>["queue"];
    reviews: ReturnType<typeof publicData>["reviews"];
  } | null,
  options: { skipNetwork?: boolean } = {},
): Promise<PreflightResult> {
  const proofError = validatePreflightProof(input);
  if (proofError) throw new PreflightInputError(proofError);

  const checks: PreflightCheck[] = [];
  const normDoi = input.doi ? normalizeIdentifier(input.doi) : "";
  const pubpeerSearchUrl = normDoi
    ? `https://pubpeer.com/search?q=${encodeURIComponent(normDoi)}`
    : undefined;

  const existingFindings: Array<{
    id: string;
    title: string;
    challenged?: boolean;
  }> = [];

  if (normDoi) {
    const challengedSet = new Set(
      (communityData?.reviews || [])
        .filter((r) => r.action === "Challenge")
        .map((r) => r.finding),
    );
    for (const c of byDoi(normDoi)) {
      existingFindings.push({
        id: c.id,
        title: c.title,
        challenged: challengedSet.has(c.id),
      });
    }
    for (const q of communityData?.queue || []) {
      if (
        normalizeIdentifier(q.draft.doi).toLowerCase() === normDoi.toLowerCase()
      ) {
        const id = "C-" + q.number;
        existingFindings.push({
          id,
          title: q.draft.meta?.paperTitle || q.draft.location,
          challenged: challengedSet.has(id),
        });
      }
    }
  }

  if (existingFindings.some((f) => f.challenged)) {
    checks.push({
      id: "prior-challenged",
      label: "Prior challenged finding on this DOI",
      outcome: "warn",
      detail: `PubBug already has a challenged finding on ${normDoi} (${existingFindings.filter((f) => f.challenged).map((f) => f.id).join(", ")}). Read the existing challenge before reporting.`,
    });
  } else if (existingFindings.length > 0) {
    checks.push({
      id: "prior-finding",
      label: "Existing PubBug record",
      outcome: "warn",
      detail: `Found ${existingFindings.length} existing PubBug record(s) for ${normDoi} (${existingFindings.map((f) => f.id).join(", ")}). Verify this is a distinct issue.`,
    });
  } else {
    checks.push({
      id: "prior-finding",
      label: "No duplicate PubBug record",
      outcome: "pass",
      detail: "No existing PubBug finding matches this DOI.",
    });
  }

  let publisherUpdates: Array<{ label: string; doi: string; date?: string }> = [];
  let isRetracted = false;
  let fetchedAbstract = "";

  if (normDoi && !options.skipNetwork) {
    const dossier = await fetchPaperDossier(normDoi).catch(() => null);
    if (dossier) {
      publisherUpdates = dossier.updates.map((u) => ({
        label: u.label,
        doi: u.doi,
        date: u.date,
      }));
      isRetracted = dossier.isRetracted;
      fetchedAbstract = dossier.abstract || "";
    }
  }

  if (isRetracted) {
    checks.push({
      id: "retracted",
      label: "Paper already retracted",
      outcome: "block",
      detail:
        "OpenAlex/Crossref marks this paper as already retracted. Check the retraction notice before filing a new report.",
    });
  } else if (publisherUpdates.length > 0) {
    checks.push({
      id: "erratum",
      label: "Publisher correction / update exists",
      outcome: "warn",
      detail: `Crossref lists ${publisherUpdates.length} update(s): ${publisherUpdates.map((u) => `${u.label} (${u.doi})`).join(", ")}. Confirm whether this discrepancy was already corrected.`,
    });
  } else {
    checks.push({
      id: "erratum",
      label: "No recorded retraction or erratum",
      outcome: "pass",
      detail: "No retraction or Crossref update notice detected.",
    });
  }

  const combinedText = [
    input.paperText || "",
    input.excerpt || "",
    fetchedAbstract,
  ]
    .filter(Boolean)
    .join("\n\n");
  const contextGuardrails = scanContextGuardrails(combinedText);

  if (contextGuardrails.length > 0) {
    const severeKinds = new Set([
      "shared_control",
      "reproduced_figure",
      "erratum",
    ]);
    const hasSevere = contextGuardrails.some(
      (g) =>
        severeKinds.has(g.kind) &&
        (input.lens === "Image / Blot" || input.lens === "Spectra / Vector"),
    );
    checks.push({
      id: "context-guardrails",
      label: `${contextGuardrails.length} benign-explanation cue(s) in paper text`,
      outcome: hasSevere ? "block" : "warn",
      detail: contextGuardrails
        .map((g) => `${g.label} (${g.advice})`)
        .join(" | "),
    });
  } else {
    checks.push({
      id: "context-guardrails",
      label: "No benign-explanation cues triggered",
      outcome: "pass",
      detail:
        "Scanned text did not contain shared-control, erratum, survey-weight, or one-sided test disclaimers (still check full caption & Methods).",
    });
  }

  if (input.proof) {
    try {
      const run = calculate(input.proof);
      if (run.inconclusive) {
        checks.push({
          id: "math-replay",
          label: "Proof replay inconclusive",
          outcome: "block",
          detail: `Recomputed ${run.result}, which is inconclusive within printed rounding precision. Do not publish without tighter source digits.`,
        });
      } else if (!run.mismatch) {
        checks.push({
          id: "math-replay",
          label: "Proof replay is consistent (false positive)",
          outcome: "block",
          detail: `Independent calculation (${run.formula} -> ${run.result}) matches reported ${input.proof.operator} ${input.proof.reported}.`,
        });
      } else {
        checks.push({
          id: "math-replay",
          label: "Arithmetic discrepancy independently reproduced",
          outcome: "pass",
          detail: `${run.formula} yields ${run.result} vs reported ${input.proof.operator} ${input.proof.reported}.`,
        });
      }
    } catch (e) {
      checks.push({
        id: "math-replay",
        label: "Invalid proof specification",
        outcome: "block",
        detail: e instanceof Error ? e.message : "Could not replay proof inputs.",
      });
    }
  }

  if (input.lens === "Spectra / Vector" && typeof input.secondDiffR === "number") {
    const hasControlR2 =
      typeof input.controlSecondDiffR === "number" &&
      Number.isFinite(input.controlSecondDiffR);
    const hasResiduals =
      typeof input.relResidual === "number" &&
      Number.isFinite(input.relResidual) &&
      typeof input.controlRelResidual === "number" &&
      Number.isFinite(input.controlRelResidual) &&
      input.controlRelResidual > 0;
    const residualSeparated =
      hasResiduals && input.relResidual! <= input.controlRelResidual! * 0.01;
    const residualComparable =
      hasResiduals && input.relResidual! > input.controlRelResidual! * 0.1;

    if (input.secondDiffR < 0.75) {
      checks.push({
        id: "spectra-noise",
        label: "Low high-frequency noise correlation",
        outcome: "block",
        detail: `Second-difference noise correlation r₂ = ${input.secondDiffR.toFixed(3)} is below 0.75. High raw correlation alone is normal for similar physical spectra and is not evidence of duplication.`,
      });
    } else if (hasControlR2 && input.secondDiffR - input.controlSecondDiffR! < 0.03) {
      if (residualSeparated) {
        const factor =
          input.controlRelResidual! / Math.max(input.relResidual!, 1e-16);
        checks.push({
          id: "spectra-noise",
          label: "Residual-calibrated spectra match",
          outcome: "pass",
          detail: `Sibling control r₂ is also high (${input.controlSecondDiffR!.toFixed(4)} vs target ${input.secondDiffR.toFixed(4)}), but target relative residual (${input.relResidual!.toExponential(2)}) is ${factor >= 1e4 ? factor.toExponential(1) : Math.round(factor)}x smaller than sibling control (${input.controlRelResidual!.toExponential(2)}).`,
        });
      } else if (residualComparable) {
        checks.push({
          id: "spectra-noise",
          label: "Not separated from sibling controls (likely smooth-spectrum FP)",
          outcome: "block",
          detail: `Target r₂ = ${input.secondDiffR.toFixed(4)} is within 0.03 of sibling control r₂ = ${input.controlSecondDiffR!.toFixed(4)}, and target relative residual (${input.relResidual!.toExponential(2)}) is comparable to control (${input.controlRelResidual!.toExponential(2)}). High r₂ reflects smooth baseline/instrument behavior, not duplication.`,
        });
      } else {
        checks.push({
          id: "spectra-noise",
          label: "Sibling control also has high r₂ — verify relative residuals",
          outcome: "warn",
          detail: `Target r₂ = ${input.secondDiffR.toFixed(4)} is close to sibling control r₂ = ${input.controlSecondDiffR!.toFixed(4)}. Supply relResidual and controlRelResidual from compare_spectra to confirm the candidate pair separates from normal sibling pairs.`,
        });
      }
    } else if (input.secondDiffR < 0.9) {
      checks.push({
        id: "spectra-noise",
        label: "Moderate noise correlation — verify control trace",
        outcome: "warn",
        detail: `r₂ = ${input.secondDiffR.toFixed(3)}. Compare against a third neighboring curve from the same figure as an independent control.`,
      });
    } else {
      const ctrlNote = hasControlR2
        ? ` (sibling control r₂ = ${input.controlSecondDiffR!.toFixed(4)}${hasResiduals ? `; relResidual ${input.relResidual!.toExponential(2)} vs control ${input.controlRelResidual!.toExponential(2)}` : ""})`
        : "";
      checks.push({
        id: "spectra-noise",
        label: "Strong second-difference noise match",
        outcome: "pass",
        detail: `High-frequency noise correlation r₂ = ${input.secondDiffR.toFixed(4)}${ctrlNote} strongly exceeds independent detector noise expectations.`,
      });
    }
  }

  if (typeof input.sourceSha256 === "string" && input.sourceSha256.trim()) {
    const sha = input.sourceSha256.trim().toLowerCase();
    if (/^[a-f0-9]{64}$/.test(sha)) {
      checks.push({
        id: "source-hash",
        label: "Inspected source file SHA-256 recorded",
        outcome: "pass",
        detail: `Exact file digest pinned: ${sha.slice(0, 16)}….`,
      });
    } else {
      checks.push({
        id: "source-hash",
        label: "Malformed sourceSha256 digest",
        outcome: "warn",
        detail: "Expected a 64-character hex SHA-256 digest of the inspected source file.",
      });
    }
  }

  const tone = sanitizeNeutralTone(input.summary);
  if (tone.flaggedTerms.length > 0) {
    checks.push({
      id: "neutral-tone",
      label: "Accusatory wording detected",
      outcome: "warn",
      detail: `Replaced non-neutral term(s) [${tone.flaggedTerms.join(", ")}] in sanitizedSummary. Report verifiable observations only — never infer intent or misconduct.`,
    });
  } else {
    checks.push({
      id: "neutral-tone",
      label: "Factual, non-accusatory wording",
      outcome: "pass",
      detail: "Summary uses neutral observation language.",
    });
  }

  if (!input.location.trim() || input.location.trim().length < 3) {
    checks.push({
      id: "location",
      label: "Missing exact source location",
      outcome: "block",
      detail: "Cite the exact Figure, Table, Sheet, Row, or Page so another researcher can check it in seconds.",
    });
  } else {
    checks.push({
      id: "location",
      label: "Exact location cited",
      outcome: "pass",
      detail: `Location specified: ${input.location}.`,
    });
  }

  const testedCount = (input.competingExplanationsTested || []).filter(
    (s) => s.trim().length >= 5,
  ).length;
  if (testedCount === 0) {
    checks.push({
      id: "competing-explanations",
      label: "No competing benign explanations logged",
      outcome: "warn",
      detail:
        "Explicitly test and record at least one benign explanation (rounding, exclusions, weights, shared control, or unit conversion) before sharing.",
    });
  } else {
    checks.push({
      id: "competing-explanations",
      label: `${testedCount} competing explanation(s) documented`,
      outcome: "pass",
      detail: "Alternative explanations were explicitly checked.",
    });
  }

  const blockers = checks.filter((c) => c.outcome === "block");
  const warnings = checks.filter((c) => c.outcome === "warn");
  const passed = checks.filter((c) => c.outcome === "pass");

  const status: PreflightResult["status"] =
    blockers.length > 0
      ? "BLOCK_LIKELY_FP"
      : warnings.length > 0
        ? "WARN_CHECK_CONTEXT"
        : "PASS";

  const readinessScore = Math.max(
    0,
    Math.min(100, 100 - blockers.length * 40 - warnings.length * 12),
  );

  return {
    status,
    readinessScore,
    blockers,
    warnings,
    passed,
    contextGuardrails,
    existingFindings,
    publisherUpdates,
    isRetracted,
    pubpeerSearchUrl,
    sanitizedSummary: tone.cleaned,
  };
}
