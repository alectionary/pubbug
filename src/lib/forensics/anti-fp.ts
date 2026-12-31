import { byDoi } from "../registry";
import { externalReports } from "../external-reports";
import { findWouldFollowWith } from "../domain/recompute";
import { normalizeIdentifier, calculate, type Proof } from "../proof";
import { isRecord } from "../guards";
import { scanContextGuardrails, type ContextGuardrail } from "./advanced";
import { fetchPaperDossier } from "./paper-fetch";
import type { publicData } from "../community";

export type PreflightLens =
  | "Image / Blot"
  | "Spectra / Vector"
  | "Spreadsheet / Source Data"
  | "Math / Tables"
  | "ML Code";

export interface PreflightInput {
  doi?: string | undefined;
  lens: PreflightLens;
  location: string;
  summary: string;
  excerpt?: string | undefined;
  paperText?: string | undefined;
  competingExplanationsTested?: string[] | undefined;
  proof?: PreflightProof | undefined;
  secondDiffR?: number | undefined;
  controlSecondDiffR?: number | undefined;
  relResidual?: number | undefined;
  controlRelResidual?: number | undefined;
  pixelChallenge?:
    | {
        centerR: number;
        maxControlR: number;
        quadrantMinR?: number | undefined;
        overlapping?: boolean | undefined;
      }
    | undefined;
  spreadsheetEvidence?:
    | {
        hasFormulaCells?: boolean | undefined;
        possibleAxis?: boolean | undefined;
        beforeDisagrees?: boolean | undefined;
        afterDisagrees?: boolean | undefined;
        literalCellCount?: number | undefined;
        matchesPublishedPlot?: boolean | undefined;
        rebuiltFromSiblingSheet?: boolean | undefined;
        siblingSheetName?: string | undefined;
        captionUnitVerified?: boolean | undefined;
        rowUnit?: string | undefined;
      }
    | undefined;
  sourceSha256?: string | undefined;
  sourceFormat?:
    | "pdf"
    | "xml_html_only"
    | "xlsx_csv"
    | "image"
    | "code"
    | undefined;
  uninspectedSupplements?: string[] | undefined;
  refereeRubric?: RefereeRubric | undefined;
  severity?: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW" | undefined;
  scope?: "central" | "secondary" | "peripheral" | "minor_reporting_error" | undefined;
}

export interface RefereeRubric {
  controls?: string | undefined;
  contradicting?: string | undefined;
  labels?: string | undefined;
  cleanRoom?: string | undefined;
}

export interface RefereeRubricResult {
  passed: boolean;
  missing: Array<keyof RefereeRubric>;
  unsupported: Array<keyof RefereeRubric>;
}

const RUBRIC_EVIDENCE_RE =
  /(?:[\w./~-]+\/[\w./~-]+)|(?:[\w-]+\.[A-Za-z]{2,6}\b)|(?:https?:\/\/|doi:|10\.\d{4,9}\/)|\d|`[^`]+`|"[^"]+"/;
const RUBRIC_PLACEHOLDER_RE = /<[A-Za-z][^<>=]*>/;
const RUBRIC_BARE_RE =
  /^\s*(?:no|yes|none|n\/?a|ok|fine|checked|nothing|pass|verified)\s*[.!]?\s*$/i;

export function validateRefereeRubric(rubric: RefereeRubric): RefereeRubricResult {
  const keys: Array<keyof RefereeRubric> = [
    "controls",
    "contradicting",
    "labels",
    "cleanRoom",
  ];
  const missing: Array<keyof RefereeRubric> = [];
  const unsupported: Array<keyof RefereeRubric> = [];
  for (const key of keys) {
    const raw = rubric[key];
    if (typeof raw !== "string" || !raw.trim()) {
      missing.push(key);
      continue;
    }
    const answer = raw.trim();
    if (
      RUBRIC_BARE_RE.test(answer) ||
      RUBRIC_PLACEHOLDER_RE.test(answer) ||
      !RUBRIC_EVIDENCE_RE.test(answer)
    ) {
      unsupported.push(key);
    }
  }
  return {
    passed: missing.length === 0 && unsupported.length === 0,
    missing,
    unsupported,
  };
}
export const PROOF_CLAIM = "arithmetic_mismatch" as const;
export const PROOF_LENSES: ReadonlyArray<PreflightLens> = [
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
export function validatePreflightProof(input: {
  lens?: string | undefined;
  proof?: unknown;
}): string | null {
  if (input.proof === undefined || input.proof === null) return null;
  const claim = isRecord(input.proof) ? input.proof.claim : undefined;
  if (claim !== PROOF_CLAIM) {
    return (
      'proof is only for arithmetic-mismatch claims (a reported number that cannot follow from its inputs). Set proof.claim to "arithmetic_mismatch" if that is what you are reporting. ' +
      "For duplication, cloned-data or constant-offset evidence, omit proof and use the lens evidence instead (secondDiffR with the Spectra / Vector lens, or xray_spreadsheet / compare_spectra output)."
    );
  }
  const isProofLens =
    typeof input.lens === "string" &&
    (PROOF_LENSES as readonly string[]).includes(input.lens);
  if (!isProofLens) {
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
  existingFindings: Array<{ id: string; title: string; challenged?: boolean | undefined }>;
  publisherUpdates: Array<{ label: string; doi: string; date?: string | undefined }>;
  isRetracted: boolean;
  pubpeerSearchUrl?: string | undefined;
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

const PLACEHOLDER_EXPLANATION_RE =
  /^(?:none(?:\s+(?:found|tested|applicable|identified|known|noted|checked))?|n\/a|na|nil|null|todo|tbd|unknown|not\s+(?:applicable|tested|checked)|no\s+benign\s+(?:explanations?|causes?)(?:\s+(?:found|identified))?|nothing(?:\s+found)?|checked|tested|verified|ok|pass|true|false|yes|no|same|ditto|see\s+above)\W*$/i;

const PRE_TRANSFORMED_IMAGE_RE =
  /(?:flipped|rotated|mirrored|inverted|transposed|turned|reflected)\s+(?:[^.]{0,40}\s+)?for\s+(?:comparison|alignment|display|overlay)|\b(?:pre-flipped|pre-rotated|pre-mirrored|already\s+(?:flipped|rotated|mirrored))\b/i;

export function isSubstantiveCompetingExplanation(raw: string): boolean {
  const cleaned = raw.trim().replace(/\s+/g, " ");
  if (cleaned.length < 10) return false;
  if (PLACEHOLDER_EXPLANATION_RE.test(cleaned)) return false;
  const words = cleaned.match(/[A-Za-z0-9]{2,}/g) ?? [];
  return words.length >= 2;
}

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

  if (normDoi) {
    let ext: ReturnType<typeof externalReports> = null;
    try {
      ext = externalReports(normDoi);
    } catch {
      ext = null;
    }
    if (ext) {
      const distinctSources = [...new Set(ext.links.map((l) => l.source))].toSorted();
      const recheckNote = ext.recheck
        ? ` Independent PubBug recheck already exists (${ext.recheck.title}: ${ext.recheck.url}); confirm you are not duplicating already-rechecked work.`
        : "";
      checks.push({
        id: "external_audit_leads",
        label: "Central audit index prior leads",
        outcome: "pass",
        detail: `Central index lists ${ext.links.length} external audit lead(s) across ${distinctSources.length} source(s) (${distinctSources.join(", ")}) for ${normDoi}. External links are attributed leads, not verdicts; credit prior discovery and verify independently from primary sources.${recheckNote}`,
      });
    } else {
      checks.push({
        id: "external_audit_leads",
        label: "Central audit index prior leads",
        outcome: "pass",
        detail:
          "No external audit leads indexed for this DOI in PubBug's central index (not a clean bill of health).",
      });
    }
  }

  let publisherUpdates: Array<{ label: string; doi: string; date?: string | undefined }> = [];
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
        if (combinedText) {
          const alternatives = findWouldFollowWith(input.proof, combinedText);
          if (alternatives.length > 0) {
            const summary = alternatives
              .map(
                (a) =>
                  `${a.slot_label}=${a.candidate_value} (recomputed ${a.recomputed_result})`,
              )
              .join("; ");
            checks.push({
              id: "would-follow-with",
              label: "Nearby printed number would make calculation follow",
              outcome: "warn",
              detail: `Another number printed in the supplied text makes ${input.proof.operator} ${input.proof.reported} follow: ${summary}. Verify which denominator or input applies in the paper before publishing.`,
            });
          }
        }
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
    const controlR2 =
      typeof input.controlSecondDiffR === "number" &&
      Number.isFinite(input.controlSecondDiffR)
        ? input.controlSecondDiffR
        : null;
    const relRes =
      typeof input.relResidual === "number" &&
      Number.isFinite(input.relResidual)
        ? input.relResidual
        : null;
    const ctrlRelRes =
      typeof input.controlRelResidual === "number" &&
      Number.isFinite(input.controlRelResidual) &&
      input.controlRelResidual > 0
        ? input.controlRelResidual
        : null;
    const hasResiduals = relRes !== null && ctrlRelRes !== null;
    const residualSeparated =
      hasResiduals && relRes <= ctrlRelRes * 0.01;
    const residualComparable =
      hasResiduals && relRes > ctrlRelRes * 0.1;

    if (input.secondDiffR < 0.75) {
      checks.push({
        id: "spectra-noise",
        label: "Low high-frequency noise correlation",
        outcome: "block",
        detail: `Second-difference noise correlation r₂ = ${input.secondDiffR.toFixed(3)} is below 0.75. High raw correlation alone is normal for similar physical spectra and is not evidence of duplication.`,
      });
    } else if (controlR2 !== null && input.secondDiffR - controlR2 < 0.03) {
      if (residualSeparated) {
        const factor = ctrlRelRes / Math.max(relRes, 1e-16);
        checks.push({
          id: "spectra-noise",
          label: "Residual-calibrated spectra match",
          outcome: "pass",
          detail: `Sibling control r₂ is also high (${controlR2.toFixed(4)} vs target ${input.secondDiffR.toFixed(4)}), but target relative residual (${relRes.toExponential(2)}) is ${factor >= 1e4 ? factor.toExponential(1) : Math.round(factor)}x smaller than sibling control (${ctrlRelRes.toExponential(2)}).`,
        });
      } else if (residualComparable) {
        checks.push({
          id: "spectra-noise",
          label: "Not separated from sibling controls (likely smooth-spectrum FP)",
          outcome: "block",
          detail: `Target r₂ = ${input.secondDiffR.toFixed(4)} is within 0.03 of sibling control r₂ = ${controlR2.toFixed(4)}, and target relative residual (${relRes.toExponential(2)}) is comparable to control (${ctrlRelRes.toExponential(2)}). High r₂ reflects smooth baseline/instrument behavior, not duplication.`,
        });
      } else {
        checks.push({
          id: "spectra-noise",
          label: "Sibling control also has high r₂. Verify relative residuals.",
          outcome: "warn",
          detail: `Target r₂ = ${input.secondDiffR.toFixed(4)} is close to sibling control r₂ = ${controlR2.toFixed(4)}. Supply relResidual and controlRelResidual from compare_spectra to confirm the candidate pair separates from normal sibling pairs.`,
        });
      }
    } else if (input.secondDiffR < 0.9) {
      checks.push({
        id: "spectra-noise",
        label: "Moderate noise correlation. Verify control trace.",
        outcome: "warn",
        detail: `r₂ = ${input.secondDiffR.toFixed(3)}. Compare against a third neighboring curve from the same figure as an independent control.`,
      });
    } else {
      const ctrlNote =
        controlR2 !== null
          ? ` (sibling control r₂ = ${controlR2.toFixed(4)}${hasResiduals ? `; relResidual ${relRes.toExponential(2)} vs control ${ctrlRelRes.toExponential(2)}` : ""})`
          : "";
      checks.push({
        id: "spectra-noise",
        label: "Strong second-difference noise match",
        outcome: "pass",
        detail: `High-frequency noise correlation r₂ = ${input.secondDiffR.toFixed(4)}${ctrlNote} strongly exceeds independent detector noise expectations.`,
      });
    }
  }

  if (input.lens === "Image / Blot") {
    const imageDesc = [input.summary, input.excerpt || ""].filter(Boolean).join("\n");
    if (PRE_TRANSFORMED_IMAGE_RE.test(imageDesc)) {
      checks.push({
        id: "pre-transformed-image-crop",
        label: "Pre-transformed image crop described",
        outcome: "warn",
        detail:
          "Summary/excerpt describes a crop as pre-flipped, pre-rotated, or mirrored for comparison or display. Preserve verbatim published originals without pre-applying geometric transforms so reviewers can verify orientation directly.",
      });
    }
  }

  if (input.severity && input.scope) {
    if (
      input.severity === "CRITICAL" &&
      (input.scope === "peripheral" || input.scope === "minor_reporting_error")
    ) {
      checks.push({
        id: "severity-scope-invariant",
        label: "CRITICAL severity incompatible with peripheral or minor scope",
        outcome: "block",
        detail: `Severity CRITICAL cannot be paired with scope "${input.scope}". Lower severity to HIGH/MEDIUM/LOW or verify that the issue affects a central conclusion.`,
      });
    } else if (
      input.severity === "HIGH" &&
      input.scope === "minor_reporting_error"
    ) {
      checks.push({
        id: "severity-scope-invariant",
        label: "HIGH severity paired with minor_reporting_error scope",
        outcome: "warn",
        detail:
          'Severity HIGH paired with scope "minor_reporting_error" may overstate impact. Consider lowering severity to MEDIUM/LOW or re-evaluating conclusion scope.',
      });
    } else {
      checks.push({
        id: "severity-scope-invariant",
        label: "Severity matches finding scope",
        outcome: "pass",
        detail: `Severity ${input.severity} is consistent with scope "${input.scope}".`,
      });
    }
  }

  if (input.lens === "Image / Blot" && input.pixelChallenge) {
    const pc = input.pixelChallenge;
    const margin = pc.centerR - pc.maxControlR;
    if (pc.overlapping) {
      checks.push({
        id: "pixel-challenge",
        label: "Overlapping self-crop rejected",
        outcome: "block",
        detail:
          "Candidate boxes intersect on the same image. Reject overlapping self-crops before reporting.",
      });
    } else if (pc.centerR < 0.8 || margin <= 0.04) {
      checks.push({
        id: "pixel-challenge",
        label: "Image match failed displaced-control pixel challenge",
        outcome: "block",
        detail: `Center correlation r = ${pc.centerR.toFixed(4)} does not cleanly separate from displaced shift controls (max control r = ${pc.maxControlR.toFixed(4)}, margin ${margin >= 0 ? "+" : ""}${margin.toFixed(4)}). High raw correlation on smooth backgrounds, text, or chart layouts is not evidence of duplication.`,
      });
    } else if (
      typeof pc.quadrantMinR === "number" &&
      Number.isFinite(pc.quadrantMinR) &&
      pc.quadrantMinR < 0.55
    ) {
      checks.push({
        id: "pixel-challenge",
        label: "Image match beats controls but varies across quadrants",
        outcome: "warn",
        detail: `Center r = ${pc.centerR.toFixed(4)} beats displaced controls (margin +${margin.toFixed(4)}), but the weakest quadrant is r = ${pc.quadrantMinR.toFixed(3)}. Inspect original pixels to confirm the match is not driven by a single corner or axis label.`,
      });
    } else {
      checks.push({
        id: "pixel-challenge",
        label: "Source pixels beat displaced shift controls",
        outcome: "pass",
        detail: `Center r = ${pc.centerR.toFixed(4)} beats all displaced shift controls (max control ${pc.maxControlR.toFixed(4)}, margin +${margin.toFixed(4)})${typeof pc.quadrantMinR === "number" ? ` with min quadrant r = ${pc.quadrantMinR.toFixed(3)}` : ""}.`,
      });
    }
  }

  if (input.lens === "Spreadsheet / Source Data" && input.spreadsheetEvidence) {
    const se = input.spreadsheetEvidence;
    if (se.hasFormulaCells) {
      checks.push({
        id: "spreadsheet-provenance",
        label: "Matched range contains formula cells",
        outcome: "block",
        detail:
          "Spreadsheet range includes live formula cells rather than literal values. Derived or linked formulas are not independent numeric clones.",
      });
    } else if (se.possibleAxis) {
      checks.push({
        id: "spreadsheet-provenance",
        label: "Monotonic axis-like series detected",
        outcome: "warn",
        detail:
          "Matched range is monotonic with an axis-like header. Verify it is not a shared coordinate grid or standard reference curve (e.g., ASTM G173 irradiance).",
      });
    } else {
      const boundary = [
        se.beforeDisagrees ? "preceding cell disagrees" : "",
        se.afterDisagrees ? "following cell disagrees" : "",
      ]
        .filter(Boolean)
        .join(" and ");
      checks.push({
        id: "spreadsheet-provenance",
        label: "Literal numeric cells verified (no formulas)",
        outcome: "pass",
        detail: `Matched ${se.literalCellCount ? se.literalCellCount + " " : ""}literal cells without formula links${boundary ? `; boundary check: ${boundary}` : ""}.`,
      });
    }

    if (se.matchesPublishedPlot === false) {
      checks.push({
        id: "spreadsheet-plot-match",
        label: "Duplicated spreadsheet tab does not match published plot",
        outcome: "warn",
        detail:
          "The published figure plot disagrees with the duplicated Source Data columns, pointing to a Source Data export/assembly copy-paste error rather than a flaw in the published figure or paper conclusion. Scope strictly as a Source Data erratum.",
      });
    } else if (se.matchesPublishedPlot === true) {
      checks.push({
        id: "spreadsheet-plot-match",
        label: "Flagged spreadsheet values verified against published plot",
        outcome: "pass",
        detail:
          "Inspected spreadsheet values match the plotted data in the published figure.",
      });
    }

    if (se.rebuiltFromSiblingSheet === true) {
      const siblingLabel = se.siblingSheetName?.trim()
        ? `sibling sheet "${se.siblingSheetName.trim()}"`
        : "a sibling sheet in the workbook";
      checks.push({
        id: "spreadsheet-sibling-rebuild",
        label: "Correct derived values recoverable from sibling sheet",
        outcome: "warn",
        detail: `Distinct raw measurements on ${siblingLabel} rebuild the expected derived values and published statistic. Frame strictly as a Source Data tab copy-paste erratum — do not claim the paper's underlying result is invalidated.`,
      });
    } else if (se.rebuiltFromSiblingSheet === false) {
      checks.push({
        id: "spreadsheet-sibling-rebuild",
        label: "Sibling sheets checked; values not recoverable elsewhere",
        outcome: "pass",
        detail:
          "Sibling tabs in the workbook do not supply distinct raw values that reconstruct a non-duplicated version of the flagged columns.",
      });
    }

    if (se.captionUnitVerified === false) {
      checks.push({
        id: "spreadsheet-caption-unit",
        label: "Row unit of observation not verified against caption",
        outcome: "warn",
        detail:
          "Confirm what each spreadsheet row represents in the figure caption and Methods (e.g., individual tumours vs. patients, replicate wells vs. animals) before stating sample size n.",
      });
    } else if (se.captionUnitVerified === true) {
      const unitNote = se.rowUnit?.trim() ? `: ${se.rowUnit.trim()}` : "";
      checks.push({
        id: "spreadsheet-caption-unit",
        label: "Row unit of observation verified against caption",
        outcome: "pass",
        detail: `Confirmed spreadsheet row unit against caption/Methods${unitNote}.`,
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

  if (input.lens === "Math / Tables" && input.sourceFormat === "xml_html_only") {
    checks.push({
      id: "pdf-verification",
      label: "Typeset PDF not yet verified (XML/HTML only)",
      outcome: "warn",
      detail:
        "Check OpenAlex (locations[].pdf_url), Unpaywall, or institutional Gold VoR mirrors to verify the table directly on the official typeset PDF before concluding this is not an XML/HTML conversion artefact.",
    });
  } else if (input.lens === "Math / Tables" && input.sourceFormat === "pdf") {
    checks.push({
      id: "pdf-verification",
      label: "Verified directly on typeset PDF",
      outcome: "pass",
      detail: "Numbers were checked against the official published PDF.",
    });
  }

  const uninspected = (input.uninspectedSupplements || [])
    .map((s) => s.trim())
    .filter(Boolean);
  if (uninspected.length > 0) {
    checks.push({
      id: "coverage-gaps",
      label: `${uninspected.length} supplement(s) marked unverified-here`,
      outcome: "warn",
      detail: `Uninspected supplement/workbook scope explicitly recorded (${uninspected.slice(0, 6).join(", ")}). Fetch and scan all Source Data MOESM files up front or keep these marked unverified-here rather than clean.`,
    });
  }

  const SMALL_N_RE = /\bn\s*(?:=|->|→|to)\s*[12]\b/i;
  const OVERCLAIM_REFUTE_RE =
    /\b(?:overturns?|refutes?|disproves?|invalidates?|collapses?)\b/i;
  if (SMALL_N_RE.test(input.summary) && OVERCLAIM_REFUTE_RE.test(input.summary)) {
    checks.push({
      id: "sample-loss-overclaim",
      label: "Sample-loss / SE-inflation wording check",
      outcome: "warn",
      detail:
        "Summary reduces a group to n ≤ 2 while using strong refutation wording. Removing duplicates with n ≤ 2 inflates standard error; prefer 'undetermined' or 'not established' pending raw data rather than 'refuted' or 'overturned'.",
    });
  }

  const tone = sanitizeNeutralTone(input.summary);
  if (tone.flaggedTerms.length > 0) {
    checks.push({
      id: "neutral-tone",
      label: "Accusatory wording detected",
      outcome: "warn",
      detail: `Replaced non-neutral term(s) [${tone.flaggedTerms.join(", ")}] in sanitizedSummary. Report verifiable observations only, and never infer intent or misconduct.`,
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

  const rawExplanations = (input.competingExplanationsTested || [])
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  const testedCount = rawExplanations.filter(isSubstantiveCompetingExplanation).length;
  if (testedCount === 0) {
    checks.push({
      id: "competing-explanations",
      label:
        rawExplanations.length > 0
          ? "Logged competing explanation(s) lack a concrete check"
          : "No competing benign explanations logged",
      outcome: "warn",
      detail:
        rawExplanations.length > 0
          ? "Record what benign explanation was actually tested and what the check found (avoid placeholders like 'none', 'n/a', or 'checked')."
          : "Explicitly test and record at least one benign explanation (rounding, exclusions, weights, shared control, Source Data assembly, or unit conversion) before sharing.",
    });
  } else {
    checks.push({
      id: "competing-explanations",
      label: `${testedCount} competing explanation(s) documented`,
      outcome: "pass",
      detail: "Alternative explanations were explicitly checked.",
    });
  }

  if (input.refereeRubric) {
    const rubricRes = validateRefereeRubric(input.refereeRubric);
    if (!rubricRes.passed) {
      const parts: string[] = [];
      if (rubricRes.missing.length > 0) {
        parts.push(`missing [${rubricRes.missing.join(", ")}]`);
      }
      if (rubricRes.unsupported.length > 0) {
        parts.push(
          `unsupported bare/placeholder answer(s) [${rubricRes.unsupported.join(", ")}]`,
        );
      }
      checks.push({
        id: "referee-rubric",
        label: "Clean-room referee rubric incomplete or lacks verifiable evidence",
        outcome: "warn",
        detail: `Referee rubric failed (${parts.join("; ")}). Answer CONTROLS, CONTRADICTING, LABELS, and CLEAN_ROOM with concrete verifiable evidence (file path, number, DOI/URL, quoted line, or command) rather than a bare yes/no.`,
      });
    } else {
      checks.push({
        id: "referee-rubric",
        label: "Four-question clean-room referee rubric backed by evidence",
        outcome: "pass",
        detail:
          "CONTROLS, CONTRADICTING, LABELS, and CLEAN_ROOM each cite concrete verifiable evidence.",
      });
    }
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
