import { calculate, type Proof } from "../proof";
import { pFromZ } from "./statcheck";

export interface AdvancedFinding {
  id: string;
  detector:
    | "ml_metrics"
    | "anova_eta"
    | "regression_ci"
    | "carlisle_rct"
    | "clinical_bayes"
    | "clinical_ci_p"
    | "clinical_rct_2x2"
    | "clinical_beta_ratio"
    | "meta_extreme_smd"
    | "corr_matrix"
    | "regression_table"
    | "cross_table_dup"
    | "estimate_se_z"
    | "grantham_score"
    | "sem_fit_algebra"
    | "sem_ic_comparability"
    | "sem_path_coherence"
    | "sem_indirect_algebra"
    | "sem_reliability_bounds"
    | "sem_pls_identities"
    | "sem_efa_algebra"
    | "sem_normality_bounds"
    | "sem_matrix_path_replay"
    | "sem_partition_moments"
    | "sem_contingency_replay"
    | "sem_mixture_enumeration"
    | "sem_harman_bound"
    | "sem_small_identities"
    | "sem_pls_q2"
    | "sem_nested_ladder"
    | "logistic_table"
    | "one_sample_t_table"
    | "nested_ll_monotonicity";
  label: string;
  severity: "CRITICAL" | "HIGH" | "MEDIUM";
  excerpt: string;
  reported: string;
  computed: string;
  explanation: string;
  assumption: string;
  proof?: Proof | undefined;
}

export interface ContextGuardrail {
  id: string;
  kind:
    | "shared_control"
    | "erratum"
    | "weighted_adjusted"
    | "reproduced_figure"
    | "one_sided"
    | "multiple_comparison"
    | "reference_standard"
    | "pooled_subgroup";
  label: string;
  snippet: string;
  advice: string;
}

function decimalsOf(raw: string): number {
  const dot = raw.indexOf(".");
  return dot === -1 ? 0 : raw.length - dot - 1;
}

function normalizeUnit(val: number, other: number): number {
  if (val > 1 && other <= 1) return val / 100;
  return val;
}

export function scanMlMetrics(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const sentences = text.split(/(?<=[.;\n])\s+|\n{2,}/);

  for (const rawBlock of sentences) {
    const block = rawBlock.trim();
    if (block.length < 12 || block.length > 900) continue;

    const sensM = block.match(
      /\b(?:sensitivity|recall|TPR)\s*(?:=|of|:|was|were)?\s*(\d{1,3}(?:\.\d+)?)\s*(%?)/i,
    );
    const specM = block.match(
      /\b(?:specificity|TNR)\s*(?:=|of|:|was|were)?\s*(\d{1,3}(?:\.\d+)?)\s*(%?)/i,
    );
    const accM = block.match(
      /\b(?:accuracy|ACC)\s*(?:=|of|:|was|were)?\s*(\d{1,3}(?:\.\d+)?)\s*(%?)/i,
    );

    const sRaw = sensM?.[1];
    const spRaw = specM?.[1];
    const aRaw = accM?.[1];
    if (
      sensM &&
      specM &&
      accM &&
      sRaw !== undefined &&
      spRaw !== undefined &&
      aRaw !== undefined
    ) {
      const isPct =
        Boolean(sensM[2] || specM[2] || accM[2]) ||
        Number(sRaw) > 1 ||
        Number(spRaw) > 1 ||
        Number(aRaw) > 1;
      const sens = isPct
        ? Number(sRaw) <= 1
          ? Number(sRaw) * 100
          : Number(sRaw)
        : Number(sRaw);
      const spec = isPct
        ? Number(spRaw) <= 1
          ? Number(spRaw) * 100
          : Number(spRaw)
        : Number(spRaw);
      const acc = isPct
        ? Number(aRaw) <= 1
          ? Number(aRaw) * 100
          : Number(aRaw)
        : Number(aRaw);
      const maxVal = isPct ? 100 : 1;
      if (
        sens >= 0 &&
        sens <= maxVal &&
        spec >= 0 &&
        spec <= maxVal &&
        acc >= 0 &&
        acc <= maxVal
      ) {
        const dp = Math.max(decimalsOf(sRaw), decimalsOf(spRaw), 1);
        const proof: Proof = {
          method: "accuracyRange",
          inputs: [sens, spec, dp],
          reported: String(acc),
          operator: "=",
        };
        try {
          const run = calculate(proof);
          const lo = Math.min(sens, spec);
          const hi = Math.max(sens, spec);
          const margin = isPct ? 0.15 : 0.0015;
          if (run.mismatch && (acc < lo - margin || acc > hi + margin)) {
            const key = `acc:${sens}:${spec}:${acc}`;
            if (!seen.has(key)) {
              seen.add(key);
              const unit = isPct ? "%" : "";
              findings.push({
                id: `ml-acc-${findings.length + 1}`,
                detector: "ml_metrics",
                label: "ML accuracy outside [Sens, Spec]",
                severity: "CRITICAL",
                excerpt: block.slice(0, 260),
                reported: `${acc}${unit}`,
                computed: `[${lo}${unit}, ${hi}${unit}]`,
                explanation: `Reported accuracy (${acc}${unit}) falls strictly outside the mathematically possible range bounded by sensitivity (${sens}${unit}) and specificity (${spec}${unit}) on a single confusion matrix.`,
                assumption:
                  "Applies when accuracy, sensitivity, and specificity are computed on the same binary dataset and threshold.",
                proof,
              });
            }
          }
        } catch {}
      }
    }

    const precM = block.match(
      /\b(?:precision|PPV)\s*(?:=|of|:|was|were)?\s*(\d{1,3}(?:\.\d+)?)\s*(%?)/i,
    );
    const recM = block.match(
      /\b(?:recall|sensitivity)\s*(?:=|of|:|was|were)?\s*(\d{1,3}(?:\.\d+)?)\s*(%?)/i,
    );
    const f1M = block.match(
      /\b(?:F1(?:-score|\s*score)?|F-measure)\s*(?:=|of|:|was|were)?\s*(\d{1,3}(?:\.\d+)?)\s*(%?)/i,
    );

    const pRaw = precM?.[1];
    const rRaw = recM?.[1];
    const fRaw = f1M?.[1];
    if (
      precM &&
      recM &&
      f1M &&
      pRaw !== undefined &&
      rRaw !== undefined &&
      fRaw !== undefined
    ) {
      const pNum = Number(pRaw);
      const rNum = Number(rRaw);
      const fNum = Number(fRaw);
      const isPct =
        Boolean(precM[2] || recM[2] || f1M[2]) ||
        pNum > 1 ||
        rNum > 1 ||
        fNum > 1;
      const p = isPct ? (pNum > 1 ? pNum / 100 : pNum) : pNum;
      const r = isPct ? (rNum > 1 ? rNum / 100 : rNum) : rNum;
      const f1 = isPct ? (fNum > 1 ? fNum / 100 : fNum) : fNum;
      if (p > 0 && p <= 1 && r > 0 && r <= 1 && f1 > 0 && f1 <= 1) {
        const rawDp = Math.max(decimalsOf(pRaw), decimalsOf(rRaw));
        const dp = Math.min(4, Math.max(isPct ? rawDp + 2 : rawDp, 2));
        const harmonic = (2 * p * r) / (p + r);
        if (f1 > harmonic + 0.008) {
          const proof: Proof = {
            method: "f1Bound",
            inputs: [Number(p.toFixed(4)), Number(r.toFixed(4)), dp],
            reported: f1.toFixed(Math.max(dp, 2)),
            operator: "=",
          };
          const key = `f1:${p.toFixed(3)}:${r.toFixed(3)}:${f1.toFixed(3)}`;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              id: `ml-f1-${findings.length + 1}`,
              detector: "ml_metrics",
              label: "F1 exceeds harmonic upper bound",
              severity: "CRITICAL",
              excerpt: block.slice(0, 260),
              reported: isPct ? `${(f1 * 100).toFixed(2)}%` : f1.toFixed(4),
              computed: isPct
                ? `≤ ${(harmonic * 100).toFixed(2)}%`
                : `≤ ${harmonic.toFixed(4)}`,
              explanation: `By Jensen's inequality, mean F1 cannot exceed the harmonic mean of mean precision (${p.toFixed(4)}) and mean recall (${r.toFixed(4)}), which is ${harmonic.toFixed(4)}.`,
              assumption:
                "Holds for matched classes, folds, and weights. Check whether macro vs weighted averaging was mixed.",
              proof,
            });
          }
        }
      }
    }
  }

  return findings;
}

export function scanAnovaEta(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const pattern =
    /F\s*\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*\)\s*=\s*(\d+(?:\.\d+)?)\s*[,;](?:\.\d|[^.;\n]){0,90}?(?:partial\s*(?:η²|η2|eta-?squared|eta\s*2)|ηp²|η_p\^2|η²p)\s*=\s*(\.?\d+(?:\.\d+)?)/gi;

  for (const m of text.matchAll(pattern)) {
    const etaRaw = m[4];
    if (etaRaw === undefined) continue;
    const df1 = Number(m[1]);
    const df2 = Number(m[2]);
    const fVal = Number(m[3]);
    const etaRep = Number(etaRaw);
    if (
      !Number.isFinite(df1) ||
      !Number.isFinite(df2) ||
      !Number.isFinite(fVal) ||
      !Number.isFinite(etaRep) ||
      df1 <= 0 ||
      df2 <= 0 ||
      fVal < 0 ||
      etaRep < 0 ||
      etaRep > 1
    ) {
      continue;
    }
    const computed = (df1 * fVal) / (df1 * fVal + df2);
    if (Math.abs(computed - etaRep) > 0.025) {
      const key = `eta:${df1}:${df2}:${fVal}:${etaRep}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const proof: Proof = {
        method: "eta",
        inputs: [fVal, df1, df2],
        reported: etaRaw,
        operator: "=",
      };
      findings.push({
        id: `anova-eta-${findings.length + 1}`,
        detector: "anova_eta",
        label: "Partial η² inconsistent with F and df",
        severity: Math.abs(computed - etaRep) > 0.08 ? "CRITICAL" : "HIGH",
        excerpt: m[0],
        reported: etaRaw,
        computed: computed.toFixed(3),
        explanation: `From F(${df1}, ${df2}) = ${fVal}, exact partial η² = (df1·F)/(df1·F + df2) = ${computed.toFixed(3)}, compared with printed ${etaRaw}.`,
        assumption:
          "Assumes standard univariate ANOVA partial eta-squared (check generalized η² or Greenhouse-Geisser adjusted df).",
        proof,
      });
    }
  }
  return findings;
}

export function scanRegressionCi(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const pattern =
    /\b(relative\s+risk|odds\s+ratio|hazard\s+ratio|risk\s+ratio|rate\s+ratio|OR|aOR|HR|aHR|RR|aRR|IRR)\s*(?:=|:)?\s*(\d+(?:\.\d+)?)\s*(?:\(\s*(?:95%\s*(?:CI|confidence\s+interval(?:\s*\[CI\])?)\s*[:=]?\s*)?(\d+(?:\.\d+)?)\s*(?:to|–|—|-|,)\s*(\d+(?:\.\d+)?)\s*\)|,\s*95%\s*(?:CI|confidence\s+interval(?:\s*\[CI\])?)\s*[:=]?\s*[[(]?\s*(\d+(?:\.\d+)?)\s*(?:to|–|—|-|,)\s*(\d+(?:\.\d+)?)\s*[\])]?)(?:\s*[,;]\s*[pP]\s*=\s*(\d+(?:\.\d+)?))?/gi;

  for (const m of text.matchAll(pattern)) {
    const label = m[1];
    if (!label) continue;
    const est = Number(m[2]);
    const lo = Number(m[3] ?? m[5]);
    const hi = Number(m[4] ?? m[6]);
    const repP = m[7] !== undefined ? Number(m[7]) : null;
    if (est <= 0 || lo <= 0 || hi <= 0 || lo >= hi) continue;
    if (est < lo || est > hi) continue;

    const dLo = Math.log(est) - Math.log(lo);
    const dHi = Math.log(hi) - Math.log(est);
    const maxSide = Math.max(dLo, dHi);
    const minSide = Math.min(dLo, dHi);
    const relAsym = maxSide > 0 ? (maxSide - minSide) / maxSide : 0;
    const roundingSlack =
      0.01 / Math.min(lo, est) + 0.01 / Math.min(est, hi);

    if (relAsym > 0.28 && Math.abs(dHi - dLo) > Math.max(0.08, roundingSlack * 3)) {
      const key = `logci:${label.toLowerCase()}:${est}:${lo}:${hi}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const geoMid = Math.sqrt(lo * hi);
      const seCi = (Math.log(hi) - Math.log(lo)) / (2 * 1.959964);
      const pFromCi = seCi > 0 ? pFromZ(Math.abs(Math.log(est)) / seCi) : null;
      const pNote =
        repP !== null && pFromCi !== null
          ? ` Altman-Bland CI width implies p ≈ ${pFromCi.toFixed(4)} vs printed P = ${repP}.`
          : "";
      findings.push({
        id: `reg-ci-${findings.length + 1}`,
        detector: "regression_ci",
        label: `${label} asymmetric on log scale`,
        severity: relAsym > 0.5 ? "HIGH" : "MEDIUM",
        excerpt: m[0],
        reported: `${est} (${lo}–${hi})`,
        computed: `Log-midpoint ≈ ${geoMid.toFixed(3)} (${(maxSide / Math.max(minSide, 1e-9)).toFixed(2)}× ratio)`,
        explanation: `Standard Wald 95% CIs for ${label} are symmetric on the log scale (ln(U/${label}) = ${dHi.toFixed(3)} vs ln(${label}/L) = ${dLo.toFixed(3)}, ${(relAsym * 100).toFixed(0)}% asymmetry).${pNote}`,
        assumption:
          "Applies to Wald log-scale intervals. Profile-likelihood, bootstrap, or exact intervals can be asymmetric.",
      });
    }
  }
  return findings;
}

export function scanCarlisleBaseline(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const hasBaselineCue =
    /\b(?:baseline|table\s*1\b|demographic|participant\s+characteristics|patient\s+characteristics|randomiz(?:ed|ation)|randomis(?:ed|ation)|\bRCT\b)/i.test(
      text,
    );
  const rawArmMatches = [
    ...text.matchAll(
      /\b((?:overall|pooled|total|all|combined|group\s*[12AB]|intervention|treatment|control|placebo))\s*(?:\(\s*)?n\s*=\s*(\d{2,5})/gi,
    ),
  ];
  const armNMatches = rawArmMatches.filter(
    (m) => !/^(?:overall|pooled|total|all|combined)$/i.test(m[1] ?? ""),
  );
  const n1 = armNMatches[0] ? Number(armNMatches[0][2]) : NaN;
  const n2 = armNMatches[1] ? Number(armNMatches[1][2]) : NaN;
  if (
    !Number.isFinite(n1) ||
    !Number.isFinite(n2) ||
    n1 < 15 ||
    n2 < 15 ||
    (text.length > 4000 && !hasBaselineCue)
  ) {
    return findings;
  }

  let scanScope = text;
  if (text.length > 4000) {
    const baselineMatch = text.match(
      /\b(?:baseline(?:\s+characteristics|\s+data|\s+demographics)?|table\s*1\b|demographic\s+characteristics)/i,
    );
    if (baselineMatch && baselineMatch.index !== undefined) {
      const start = Math.max(0, baselineMatch.index - 400);
      scanScope = text.slice(start, start + 6000);
    } else {
      return findings;
    }
  }

  const pairPattern =
    /(\d+(?:\.\d+)?)\s*(?:±|\+\/-)\s*(\d+(?:\.\d+)?)\s*(?:vs\.?|versus|\||;|\s{2,})\s*(\d+(?:\.\d+)?)\s*(?:±|\+\/-)\s*(\d+(?:\.\d+)?)/gi;
  const pValues: number[] = [];
  const samples: string[] = [];

  for (const m of scanScope.matchAll(pairPattern)) {
    const m1 = Number(m[1]);
    const sd1 = Number(m[2]);
    const m2 = Number(m[3]);
    const sd2 = Number(m[4]);
    if (sd1 <= 0 || sd2 <= 0) continue;
    const se = Math.sqrt((sd1 * sd1) / n1 + (sd2 * sd2) / n2);
    if (se <= 0) continue;
    const dp = Math.min(decimalsOf(m[1] ?? ""), decimalsOf(m[3] ?? ""));
    const roundStep = 10 ** -dp;
    if (roundStep > se * 0.85) continue;
    const z = Math.abs(m1 - m2) / se;
    const rawP = pFromZ(z);
    if (Number.isFinite(rawP)) {
      const p = Math.min(1, Math.max(0, rawP));
      pValues.push(p);
      samples.push(m[0]);
    }
  }

  if (pValues.length >= 6) {
    const meanP = pValues.reduce((a, b) => a + b, 0) / pValues.length;
    const seMean = Math.sqrt(1 / (12 * pValues.length));
    const zUniform = (meanP - 0.5) / seMean;
    const combinedP = pFromZ(Math.abs(zUniform));

    if (meanP > 0.78 && combinedP < 0.005) {
      findings.push({
        id: "carlisle-similar",
        detector: "carlisle_rct",
        label: "Baseline means unusually similar (Carlisle screen)",
        severity: combinedP < 0.0005 ? "CRITICAL" : "HIGH",
        excerpt: `${pValues.length} baseline pairs (n1=${n1}, n2=${n2}): ${samples.slice(0, 3).join("; ")}`,
        reported: `Mean baseline p = ${meanP.toFixed(3)} across ${pValues.length} variables`,
        computed: `Expected 0.500 (uniformity p = ${combinedP.toExponential(2)})`,
        explanation: `Under simple randomization with continuous, correctly calibrated tests, the expected mean baseline p-value is 0.50. These ${pValues.length} variables are far closer between arms than expected by chance.`,
        assumption:
          "Assumes simple randomization of independent variables. Stratified/minimized randomization or correlated measurements can legitimately raise mean baseline p.",
      });
    } else if (meanP < 0.22 && combinedP < 0.005) {
      findings.push({
        id: "carlisle-imbalanced",
        detector: "carlisle_rct",
        label: "Baseline arms unusually imbalanced (Carlisle screen)",
        severity: combinedP < 0.0005 ? "HIGH" : "MEDIUM",
        excerpt: `${pValues.length} baseline pairs (n1=${n1}, n2=${n2}): ${samples.slice(0, 3).join("; ")}`,
        reported: `Mean baseline p = ${meanP.toFixed(3)} across ${pValues.length} variables`,
        computed: `Expected 0.500 (uniformity p = ${combinedP.toExponential(2)})`,
        explanation: `Baseline means differ across arms much more strongly than expected under simple randomization (check whether arms are observational cohorts or whether SE was printed instead of SD).`,
        assumption:
          "Verify whether printed spread values are standard errors (SEM) rather than standard deviations (SD), which shrinks p-values artificially.",
      });
    }
  }

  return findings;
}

export function scanContextGuardrails(text: string): ContextGuardrail[] {
  const rules: Array<{
    kind: ContextGuardrail["kind"];
    label: string;
    regex: RegExp;
    advice: string;
  }> = [
    {
      kind: "shared_control",
      label: "Shared control / reference mentioned",
      regex:
        /\b(?:same|shared|identical)\s+(?:control|loading\s+control|beta-?actin|GAPDH|baseline|reference\s+(?:image|panel|spectrum|curve|trace))\b/i,
      advice:
        "Authors explicitly mention a shared control or reference. Verify caption wording before flagging duplicated panels or traces.",
    },
    {
      kind: "reproduced_figure",
      label: "Reproduced / adapted figure noted",
      regex:
        /\b(?:reproduced|adapted|reprinted|re-?plotted)\s+(?:with\s+permission\s+)?from\b/i,
      advice:
        "Figure text cites a prior source. Confirm whether an overlap is an acknowledged reuse.",
    },
    {
      kind: "erratum",
      label: "Correction / erratum language in text",
      regex: /\b(?:corrigendum|erratum|author\s+correction|publisher\s+correction)\b/i,
      advice:
        "Check whether the publisher already issued a correction covering this table or figure.",
    },
    {
      kind: "weighted_adjusted",
      label: "Survey weights or adjusted models noted",
      regex:
        /\b(?:survey-?weighted|inverse\s+probability\s+weight|propensity-?matched|multivariable-?adjusted|multiple\s+imputation)\b/i,
      advice:
        "Weighted or imputed estimates can legitimately produce percentages or means that fail unweighted GRIM/whole-count checks.",
    },
    {
      kind: "one_sided",
      label: "One-sided test mentioned",
      regex: /\b(?:one-?sided|one-?tailed)\s+(?:test|t-?test|p-?value|alpha)\b/i,
      advice:
        "Standard statcheck assumes two-sided tests; divide the recomputed p-value by 2 if a one-sided test was pre-specified.",
    },
    {
      kind: "multiple_comparison",
      label: "Multiple-testing adjustment mentioned",
      regex:
        /\b(?:Bonferroni|Holm|Benjamini-?Hochberg|FDR-?adjusted|Tukey|Greenhouse-?Geisser)\b/i,
      advice:
        "Adjusted p-values and Greenhouse-Geisser degrees of freedom can legitimately differ from raw test-statistic recomputations.",
    },
    {
      kind: "reference_standard",
      label: "Standard reference spectrum / calibration grid cited",
      regex:
        /\b(?:ASTM\s*G173|AM\s*1\.5G|NIST\s+(?:standard|reference)|JCPDS|PDF#?\s*\d{2}-\d{4}|standard\s+reference\s+(?:spectrum|irradiance))\b/i,
      advice:
        "Standard reference curves (such as ASTM G173-03 solar irradiance or JCPDS/NIST standards) can match across papers without indicating data reuse.",
    },
    {
      kind: "pooled_subgroup",
      label: "Subgroup, phase-specific, or pooled denominators noted",
      regex:
        /\b(?:safety\s+population|per-?protocol\s+population|evaluable\s+patients|phase-?specific\s+denominator|intention-?to-?treat|modified\s+ITT)\b/i,
      advice:
        "Confirm that event percentages and 2×2 counts use the exact phase-specific or evaluable denominator rather than overall enrolled N.",
    },
  ];

  const found: ContextGuardrail[] = [];
  for (const rule of rules) {
    const m = text.match(rule.regex);
    if (!m || m.index === undefined) continue;
    const start = Math.max(0, m.index - 65);
    const end = Math.min(text.length, m.index + m[0].length + 95);
    const snippet = text.slice(start, end).replace(/\s+/g, " ").trim();
    found.push({
      id: `ctx-${rule.kind}`,
      kind: rule.kind,
      label: rule.label,
      snippet: (start > 0 ? "…" : "") + snippet + (end < text.length ? "…" : ""),
      advice: rule.advice,
    });
  }
  return found;
}

export function normalizeMetricUnit(val: number, other: number): number {
  return normalizeUnit(val, other);
}
