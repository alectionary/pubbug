import { currentDurability } from "./durability";
import { paperLink, source } from "../community";
import type { UnifiedCase } from "../ledger";
import type { Proof } from "../proof";
import { scopeOfFinding } from "./scope";

export function revisionLabel(c: UnifiedCase) {
  if (c.baseStatus === "overturned") return "Finding overturned";
  if (c.baseStatus === "withdrawn") return "Finding withdrawn";
  if (c.impactWithdrawn) return "Interpretation withdrawn";
  if (/\bwe (?:also )?withdraw\b/i.test(c.revisionNote || "")) return "Part of our claim withdrawn";
  if (c.revisionNote || c.revised) return "We revised this finding";
  return "";
}

export function journalLabel(c: UnifiedCase) {
  const status = c.sourceStatus || c.baseStatus;
  if (status === "retracted") return "Paper retracted";
  if (status === "corrected" || c.corrected) return "Journal correction";
  return "";
}

export function sourceLinks(c: UnifiedCase) {
  const direct =
    c.caseId === "PB-001" &&
    c.doi === "10.1016/j.chemosphere.2024.143319" &&
    c.source === "https://doi.org/10.1016/j.chemosphere.2024.143903" &&
    journalLabel(c) === "Journal correction";
  return {
    paper: direct ? source(c.doi) : c.source,
    update: !journalLabel(c)
      ? null
      : direct
        ? { label: "Read correction", href: c.source }
        : { label: "Check journal updates", href: paperLink(c.doi) + "#updates" },
  };
}

const questions: Partial<Record<Proof["method"], string>> = {
  frequency: "Did some people skip the question or contribute more than one response?",
  percent: "Could missing responses have changed the denominator?",
  F: "Did the analysis use different degrees of freedom from the ones printed?",
  sum: "Could the groups overlap or omit some participants?",
  sum4: "Did all four groups count the same outcome over the same period?",
  ratio: "Do the numerator and denominator refer to the same comparison?",
  f1Bound: "Did the authors average across different classes or use different weights for each score?",
  accuracyRange: "Did all three rates come from the same predictions at the same threshold?",
  ciBound: "Could the estimate and interval have come from different rows or models?",
  oddsRatio2x2: "Did the model adjust for other variables or use the opposite reference group?",
  fisher2x2: "Did the analysis use a different test or account for time to the event?",
  ppv: "Did the calculation use a different prevalence from the one in the sample?",
  npv: "Did the calculation use a different prevalence from the one in the sample?",
  closureFeasibility:
    "Were these scores averaged across multiple items, adjusted for covariates, or missing responses from some participants?",
};

export function isXrayArchive(c: UnifiedCase) {
  return c.caseId === "BSN-P-18D730A1" &&
    c.claimRevisionHash === "e8fc764ebc5d64df8eede019c6c129ced80639f3272f29d1a615550f4cf71476";
}

export function interpretation(c: UnifiedCase) {
  const scope = scopeOfFinding(c);
  if (scope.inactive || scope.sourceStatus === "retracted") return null;
  if (scope.impactWithdrawn)
    return {
      alternative: "The observation alone cannot support the conclusion we withdrew.",
      stands: scope.caution,
      check: "Check the decision and its sources before citing the earlier interpretation.",
    };
  if (currentDurability(c))
    return {
      alternative: "Two separate runs could share a reference signal, or a spreadsheet export could have used the same recording for both lines.",
      stands: "The original instrument logs would show whether each run had its own dips and rebounds.",
      check: "If the logs differ, following each recording through to Figure 6e could show where the two patterns began to match.",
    };
  if (isXrayArchive(c))
    return {
      alternative: "Could the two archives have saved their X-rays at different sizes?",
      stands: scope.limit,
      check: "Compare the original image dimensions with the sizes used for training. A test with both groups from the same hospitals could help separate clues about the source from clues about disease.",
    };
  if (
    c.caseId === "BSN-P-D61AEB14" &&
    c.claimRevisionHash === "af4a8956577d5eb08e6a28eb98dbeea98bed5617553118cb4239f91950eb2aa5"
  )
    return {
      alternative:
        "The plots use different sets of estimates, so a single accuracy range cannot test these pooled rates.",
      stands: "This comparison gives no reason to reject the individual studies’ estimates.",
      check: "Check the weights assigned to estimates with very narrow confidence intervals in figure 15.",
    };
  if (
    c.caseId === "BSN-P-9360AE52" &&
    c.claimRevisionHash === "ac357ecbddff422598107925cb98b04677278942c56b53b010ad61e270ad38ce"
  )
    return {
      alternative:
        "A minus sign could have gone missing in print. The table alone cannot tell us whether the coefficients or the test statistics have the wrong signs.",
      stands: scope.limit,
      check: "Compare the second survey’s regression output with Table 4 and Supplementary Table A.3.",
    };
  if (c.caseId === "PB-001" && !c.claimRevisionHash && c.corrected)
    return {
      alternative: "A dropped zero in the comparison would explain the tenfold difference.",
      stands:
        "The correction changes the reference dose used for comparison. It leaves the exposure estimate unchanged.",
      check: "Check whether your work used the original 42,000 or the corrected 420,000 nanograms per day.",
    };
  const question = c.investigationPacket.question || c.question;
  const specific =
    /^(could|might|did|were|does|can|are|is|which|how|was|do|what)\b.*\?$/i.test(question) &&
    !/^can you verify whether/i.test(question) &&
    question.length <= 240;
  const figure = c.evidenceBlocks.some((b) => b.kind === "figure_image");
  const workbook = c.evidenceBlocks.some((b) => b.kind === "data_workbook" && (
    b.sheet?.trim() || [b.url, ...b.locations ?? [], ...c.investigationPacket.sourceArtifacts.map(a => a.name)]
      .some(value => value && /\b(?:workbook|spreadsheet|xlsx?|xlsm|ods)\b/i.test(value))
  ));
  const possibleCause =
    specific &&
    /^(?:could|might|can)\b|different|shared|reference|underlying|processed|transcri|labelled|export|adjusted|rounding|scal(?:e|ing)|definitions?|denominator/i.test(
      question,
    );
  const alternative =
    (c.proof && questions[c.proof.method]) ||
    (possibleCause
      ? question
      : figure
        ? "Could a panel have been copied or labelled incorrectly during figure assembly?"
        : workbook
          ? "Could a shared reference or an export step account for the pattern in the workbook?"
          : "Could a reporting error explain the discrepancy even if the underlying analysis was correct?");
  const check =
    specific && question !== alternative
      ? question
      : figure
        ? "Compare the original images and sample labels with the published panels."
        : workbook
          ? "Trace the cells back through the formulas and compare them with the original measurements."
          : "Compare the paper’s methods and original output with the reported result.";
  const stands =
    c.investigationPacket.whatStillStands ||
    c.proofStandard?.impactTest.whatStillStands ||
    (c.origin !== "community" && c.assumption) ||
    "This check covers only the cited result. Other results need separate checks.";
  return { alternative, stands, check };
}
