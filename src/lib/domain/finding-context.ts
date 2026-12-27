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
  frequency: "Did some people skip the question or answer more than once?",
  percent: "Could missing responses have changed the denominator?",
  F: "Did the analysis use different degrees of freedom than printed?",
  sum: "Could the groups overlap or omit some participants?",
  sum4: "Did all four groups track the same outcome over the same period?",
  ratio: "Do the numerator and denominator refer to the same comparison?",
  f1Bound: "Did the authors average across classes or weight each score differently?",
  accuracyRange: "Did all three rates come from the same predictions at the same threshold?",
  ciBound: "Could the estimate and interval come from different rows or models?",
  oddsRatio2x2: "Did the model adjust for covariates or flip the reference group?",
  fisher2x2: "Did the analysis use another test or adjust for time to event?",
  ppv: "Did the calculation use a different prevalence than the sample?",
  npv: "Did the calculation use a different prevalence than the sample?",
  closureFeasibility:
    "Were these scores averaged across items, adjusted for covariates, or missing responses?",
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
      alternative: "The observation alone does not support the withdrawn conclusion.",
      stands: scope.caution,
      check: "Read the decision and its sources before citing the earlier interpretation.",
    };
  if (currentDurability(c))
    return {
      alternative: "Two runs could share a reference signal, or an export could repeat one recording for both lines.",
      stands: "Raw instrument logs would show whether each run had its own dips and rebounds.",
      check: "If the logs differ, tracing each recording to Figure 6e shows where the curves aligned.",
    };
  if (isXrayArchive(c))
    return {
      alternative: "Did the two archives store X-rays at different sizes?",
      stands: scope.limit,
      check: "Compare original image dimensions with training sizes. Testing both groups from the same hospitals separates source clues from disease clues.",
    };
  if (
    c.caseId === "BSN-P-D61AEB14" &&
    c.claimRevisionHash === "af4a8956577d5eb08e6a28eb98dbeea98bed5617553118cb4239f91950eb2aa5"
  )
    return {
      alternative:
        "The plots pool different estimates, so one accuracy bound cannot test them.",
      stands: "This gives no reason to reject the individual studies’ estimates.",
      check: "Check the weights given to estimates with narrow confidence intervals in Figure 15.",
    };
  if (
    c.caseId === "BSN-P-9360AE52" &&
    c.claimRevisionHash === "ac357ecbddff422598107925cb98b04677278942c56b53b010ad61e270ad38ce"
  )
    return {
      alternative:
        "A minus sign may have been dropped in print. The table alone cannot show whether the coefficients or test statistics have the wrong signs.",
      stands: scope.limit,
      check: "Compare the second survey’s regression output with Table 4 and Supplementary Table A.3.",
    };
  if (c.caseId === "PB-001" && !c.claimRevisionHash && c.corrected)
    return {
      alternative: "A dropped zero in the comparison explains the tenfold gap.",
      stands:
        "The correction updates the reference dose. The exposure estimate stays unchanged.",
      check: "Check whether you used 42,000 or the corrected 420,000 nanograms per day.",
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
        ? "Could a panel have been repeated or mislabelled during figure assembly?"
        : workbook
          ? "Could a shared reference or export step explain this workbook pattern?"
          : "Could a reporting error explain this gap even if the analysis was sound?");
  const check =
    specific && question !== alternative
      ? question
      : figure
        ? "Compare the original images and labels with the published panels."
        : workbook
          ? "Trace the cells through their formulas and check the original measurements."
          : "Compare the paper’s methods and raw output with the reported result.";
  const stands =
    c.investigationPacket.whatStillStands ||
    c.proofStandard?.impactTest.whatStillStands ||
    (c.origin !== "community" && c.assumption) ||
    "This check covers only the cited result. Other results need separate checks.";
  return { alternative, stands, check };
}
