import { calculate, type Proof } from "../proof";
import { pFromZ } from "./statcheck";

export interface AdvancedFinding {
  id: string;
  detector:
    | "ml_metrics"
    | "anova_eta"
    | "anova_omega"
    | "regression_ci"
    | "symmetric_ci_midpoint"
    | "carlisle_rct"
    | "inline_t_replay"
    | "inline_paired_t_bounds"
    | "inline_prose_chi2"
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
    | "closure_feasibility"
    | "sem_pls_q2"
    | "sem_nested_ladder"
    | "logistic_table"
    | "one_sample_t_table"
    | "nested_ll_monotonicity"
    | "psych_cvi_cvr"
    | "psych_invariance_ladder"
    | "psych_ctt_error"
    | "psych_youden_cutscore"
    | "psych_hierarchical_regression"
    | "psych_rasch_separation"
    | "psych_interrater_kr"
    | "psych_dif_mantel_haenszel"
    | "psych_split_half_sb"
    | "psych_bifactor_omega"
    | "psych_disattenuation"
    | "psych_g_theory"
    | "psych_irt_bounds"
    | "psych_ctt_item_analysis"
    | "psych_norm_scales"
    | "psych_meta_heterogeneity"
    | "psych_bland_altman_srm"
    | "psych_multilevel_icc"
    | "psych_mokken_network"
    | "psych_moderated_mediation"
    | "psych_lgm_covariance"
    | "psych_mlm_variance_r2"
    | "psych_ml_ic_replay"
    | "psych_efa_communality"
    | "psych_efa_ss_variance"
    | "psych_alpha_mean_r"
    | "psych_guttman_alpha_omega"
    | "psych_parallel_mediation_sum"
    | "psych_mediation_product"
    | "psych_sobel_replay"
    | "psych_jn_boundary"
    | "psych_bifactor_puc"
    | "psych_bifactor_ecv_replay"
    | "psych_hancock_h_replay"
    | "psych_bifactor_omega_replay"
    | "psych_network_density"
    | "psych_network_edge_centrality"
    | "psych_network_bridge_bound"
    | "psych_network_cs_grid"
    | "psych_irt_slope_intercept"
    | "psych_irt_loading_a"
    | "psych_irt_marginal_rel"
    | "psych_irt_dif_lr"
    | "psych_rubin_variance"
    | "psych_rubin_riv_fmi"
    | "psych_rubin_re"
    | "psych_little_mcar_replay"
    | "psych_icc_single_avg"
    | "psych_icc_consistency_agreement"
    | "psych_icc_f_replay"
    | "psych_kappa_po_pe"
    | "psych_effect_d_hedges_g"
    | "psych_effect_t_to_d_r"
    | "psych_effect_f2_r2"
    | "psych_anova_effect_order"
    | "psych_lca_avepp_matrix"
    | "psych_gbtm_occ_replay"
    | "psych_lca_class_partition"
    | "psych_lca_entropy_df"
    | "psych_fisher_r_diff"
    | "psych_fisher_r_ci"
    | "psych_steiger_dep_corr"
    | "psych_corr_r_to_r2"
    | "ie_process_capability"
    | "ie_doe_rsm_anova"
    | "ie_reliability_availability"
    | "ie_dea_efficiency"
    | "ie_malmquist_index"
    | "ie_oee_six_sigma"
    | "soc_survival_py_rate"
    | "soc_bic_ll_replay"
    | "soc_contingency_or"
    | "soc_inequality_bounds"
    | "soc_panel_r2_bounds"
    | "soc_propensity_balance"
    | "pers_circumplex_ssm"
    | "pers_twin_ace_bounds"
    | "pers_facet_domain_composite"
    | "pers_likert_range_bounds"
    | "pers_profile_agreement_bounds"
    | "pers_change_d_bounds"
    | "psych_cdm_dina_bounds"
    | "psych_riclpm_within_between"
    | "psych_mokken_hij_replay"
    | "psych_lavaan_scaling_replay"
    | "psych_rasch_fit_bounds"
    | "psych_cat_classification_bounds"
    | "org_rsa_polynomial"
    | "org_relative_weights"
    | "org_hunter_schmidt_vg"
    | "org_rwg_agreement_bounds"
    | "org_mediation_vaf_indirect"
    | "org_selection_adverse_impact"
    | "epi_nnt_risk_closure"
    | "epi_diagnostic_lr_dor"
    | "epi_survival_km_closure"
    | "epi_prediction_calibration"
    | "epi_meta_forest_closure"
    | "epi_agreement_ccc_ba"
    | "ml_segmentation_overlap"
    | "ml_mcc_gmean_fbeta"
    | "ml_multiclass_averaging"
    | "ml_regression_metrics"
    | "ml_vision_lm_benchmarks"
    | "ml_confusion_matrix"
    | "eco_alpha_diversity"
    | "eco_beta_partition"
    | "eco_popgen_fstats"
    | "eco_hwe_genotypes"
    | "eco_amova_closure"
    | "eco_quantgen_heritability"
    | "earth_hydro_nse_rsr"
    | "earth_hydro_nse_r2_bound"
    | "earth_air_quality_nmb_nme"
    | "earth_hydro_kge_replay"
    | "earth_geochem_igeo_pli"
    | "earth_ecorisk_hakanson"
    | "earth_health_risk_closure"
    | "earth_soil_lulc_balance"
    | "chem_gibbs_vant_hoff"
    | "chem_bet_porosity"
    | "chem_adsorption_isotherm"
    | "chem_electrochemistry_storage"
    | "chem_composition_yield_ph"
    | "chem_analytical_validation"
    | "eng_concrete_mix_closure"
    | "eng_thermal_energy_bounds"
    | "eng_mechanical_lca_closure"
    | "omics_deg_fdr_closure"
    | "omics_gwas_z_p_replay"
    | "omics_ora_enrichment"
    | "econ_did_2x2_closure"
    | "econ_iv_wald_closure"
    | "econ_ols_fit_diagnostics"
    | "econ_inequality_concentration"
    | "econ_cea_icer_closure"
    | "econ_oaxaca_decomposition"
    | "pharma_nca_pk"
    | "pharma_pd_si_fic"
    | "pharma_amr_mic_bounds"
    | "id_vaccine_efficacy"
    | "id_epidem_growth_r0"
    | "id_cfr_attack_rate"
    | "neuro_sdt_replay"
    | "neuro_dti_tensor"
    | "neuro_fmri_cluster"
    | "neuro_eeg_spectral"
    | "neuro_connectome_graph"
    | "neuro_laterality_psychophysics"
    | "genomics_accessions"
    | "molbio_enzyme_kinetics"
    | "molbio_qpcr_fold_change"
    | "molbio_cell_flow_partition"
    | "molbio_struct_table1_closure"
    | "molbio_viability_elisa_bounds"
    | "molbio_reagent_cellline_check"
    | "phys_astro_distance_parallax"
    | "phys_astro_stellar_exoplanet"
    | "phys_optics_photonics"
    | "phys_xrd_condensed"
    | "phys_particle_fit_stats"
    | "phys_quantum_bounds"
    | "eng_ee_power_rf"
    | "eng_battery_storage"
    | "eng_cheme_reactor_balance"
    | "eng_cheme_dimensionless"
    | "eng_sys_perf_scaling"
    | "eng_llm_eval_benchmark"
    | "bayes_factor_odds"
    | "bayes_mcmc_diagnostics"
    | "bayes_ic_loo_waic"
    | "trial_oncology_recist"
    | "trial_consort_prisma"
    | "clinical_physio_metabolic";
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
    | "pooled_subgroup"
    | "cross_domain_match";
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

const ML_PROSE_MULTI_ENTITY_CUE =
  /\b(?:vs\.?|versus|whereas|while|compared\s+(?:to|with)|than\s+for|respectively|as\s+well\s+as|best\s+individual|highest\s+individual|maximum\s+(?:specificity|recall|sensitivity|precision|accuracy)|target\s+(?:sensitivity|specificity|recall)|ranging\s+from|ranged\s+from|prior\s+research|pooled\s+(?:sensitivity|specificity|accuracy|precision|recall|f1))\b|\(\s*(?:\d+|two|three|four|five|six|seven|eight|nine|ten)\s+studies\s*\)/i;

const ML_PROSE_MULTICLASS_ACC_CUE =
  /\b(?:multi-?class|macro[- ]?averag|average\s+accuracy|[3-9]-class|three-class|four-class|five-class)\b/i;

export function scanMlMetrics(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const sentences = text.split(/(?<=[.;])\s+|\r?\n+/);

  for (const rawBlock of sentences) {
    const block = rawBlock.trim();
    if (block.length < 12 || block.length > 900 || block.includes("\t")) continue;
    if (ML_PROSE_MULTI_ENTITY_CUE.test(block)) continue;

    const sensMatches = [
      ...block.matchAll(
        /\b(sensitivity|recall|TPR)\s*(?:=|of(?:\s+only)?|:|was|were)?\s*(\d{1,3}(?:\.\d+)?)\s*(%?)/gi,
      ),
    ];
    const specMatches = [
      ...block.matchAll(
        /\b(?:specificity|TNR)\s*(?:=|of(?:\s+only)?|:|was|were)?\s*(\d{1,3}(?:\.\d+)?)\s*(%?)/gi,
      ),
    ];
    const accMatches = [
      ...block.matchAll(
        /\b(?:accuracy|ACC)\s*(?:=|of(?:\s+only)?|:|was|were)?\s*(\d{1,3}(?:\.\d+)?)\s*(%?)/gi,
      ),
    ];

    const sensOnly = sensMatches.filter((m) => /^sensitivity$/i.test(m[1] ?? ""));
    const sensM =
      sensMatches.length === 1
        ? sensMatches[0]
        : sensOnly.length === 1 && sensMatches.length === 2
          ? sensOnly[0]
          : null;
    const specM = specMatches.length === 1 ? specMatches[0] : null;
    const accM = accMatches.length === 1 ? accMatches[0] : null;
    const accSpanStart =
      sensM && specM && accM
        ? Math.min(sensM.index ?? 0, specM.index ?? 0, accM.index ?? 0)
        : 0;
    const accSpanEnd =
      sensM && specM && accM
        ? Math.max(sensM.index ?? 0, specM.index ?? 0, accM.index ?? 0)
        : 0;
    const accHasCrossCitation =
      sensM && specM && accM
        ? /\[\s*\d+\s*\]/.test(block.slice(accSpanStart, accSpanEnd))
        : false;

    const sRaw = sensM?.[2];
    const spRaw = specM?.[1];
    const aRaw = accM?.[1];
    if (
      sensM &&
      specM &&
      accM &&
      !accHasCrossCitation &&
      !ML_PROSE_MULTICLASS_ACC_CUE.test(block) &&
      sRaw !== undefined &&
      spRaw !== undefined &&
      aRaw !== undefined
    ) {
      const isPct =
        Boolean(sensM[3] || specM[2] || accM[2]) ||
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

    const precMatches = [
      ...block.matchAll(
        /\b(?:precision|PPV)\s*(?:=|of(?:\s+only)?|:|was|were)?\s*(\d{1,3}(?:\.\d+)?)\s*(%?)/gi,
      ),
    ];
    const recMatches = [
      ...block.matchAll(
        /\b(recall|sensitivity)\s*(?:=|of(?:\s+only)?|:|was|were)?\s*(\d{1,3}(?:\.\d+)?)\s*(%?)/gi,
      ),
    ];
    const f1Matches = [
      ...block.matchAll(
        /\b(?:F1(?:-score|\s*score)?|F-measure)\s*(?:=|of(?:\s+only)?|:|was|were)?\s*(\d{1,3}(?:\.\d+)?)\s*(%?)/gi,
      ),
    ];

    const precM = precMatches.length === 1 ? precMatches[0] : null;
    const recOnly = recMatches.filter((m) => /^recall$/i.test(m[1] ?? ""));
    const recM =
      recMatches.length === 1
        ? recMatches[0]
        : recOnly.length === 1 && recMatches.length === 2
          ? recOnly[0]
          : null;
    const f1M = f1Matches.length === 1 ? f1Matches[0] : null;
    const f1SpanStart =
      precM && recM && f1M
        ? Math.min(precM.index ?? 0, recM.index ?? 0, f1M.index ?? 0)
        : 0;
    const f1SpanEnd =
      precM && recM && f1M
        ? Math.max(precM.index ?? 0, recM.index ?? 0, f1M.index ?? 0)
        : 0;
    const f1HasCrossCitation =
      precM && recM && f1M
        ? /\[\s*\d+\s*\]/.test(block.slice(f1SpanStart, f1SpanEnd))
        : false;
    const mixedMacroClass =
      /\b(?:macro[- ]?average|overall\s*\(\s*macro)\b/i.test(block) &&
      !/\bmacro[- ]?(?:recall|sensitivity)\b/i.test(block);

    const multiForClass =
      /\bbut\b/i.test(block) &&
      [...block.matchAll(/\bfor\s+[a-z][a-z0-9-]{2,}/gi)].length >= 2;

    const pRaw = precM?.[1];
    const rRaw = recM?.[2];
    const fRaw = f1M?.[1];
    if (
      precM &&
      recM &&
      f1M &&
      !f1HasCrossCitation &&
      !mixedMacroClass &&
      !multiForClass &&
      pRaw !== undefined &&
      rRaw !== undefined &&
      fRaw !== undefined
    ) {
      const pNum = Number(pRaw);
      const rNum = Number(rRaw);
      const fNum = Number(fRaw);
      const isPct =
        Boolean(precM[2] || recM[3] || f1M[2]) ||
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
    /F\s*\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*\)\s*=\s*(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s*[,;](?:\.\d|[^.;\n]){0,90}?(?:partial\s*(?:η²|η2|eta-?squared|eta\s*2)|ηp²|η_p\^2|η²p)\s*=\s*(\.?\d+(?:\.\d+)?)/gi;

  for (const m of text.matchAll(pattern)) {
    const etaRaw = m[4];
    if (etaRaw === undefined) continue;
    const idx = m.index ?? 0;
    const ctx = text.slice(Math.max(0, idx - 180), Math.min(text.length, idx + m[0].length + 80));
    if (
      /\b(?:manova|pillai['’]?s?|wilks['’]?|hotelling['’]?s?|roy['’]?s|welch['’]?s?|brown[- ]?forsythe)\b/i.test(
        ctx,
      )
    ) {
      continue;
    }
    const df1 = Number(m[1]);
    const df2 = Number(m[2]);
    const fVal = Number((m[3] ?? "").replace(/,/g, ""));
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

export function scanAnovaOmega(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = text.replace(/[\u2009\u00a0\u202f]/g, " ");

  const inlinePattern =
    /F\s*\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*\)\s*=\s*(\d+(?:\.\d+)?)\s*[,;](?:\.\d|[^.;\n]){0,110}?(?:(partial)\s*(?:ω²|ω2|omega[- ]?squared|omega\s*2)|(ωp²|ω_p\^2|ω²p|ωp2)|(?:ω²|ω2|omega[- ]?squared))\s*=\s*(-?\.?\d+(?:\.\d+)?)/gi;

  for (const m of norm.matchAll(inlinePattern)) {
    const omegaRaw = m[6];
    if (omegaRaw === undefined) continue;
    const df1 = Number(m[1]);
    const df2 = Number(m[2]);
    const fVal = Number(m[3]);
    const omegaRep = Number(omegaRaw);
    const isPartial = Boolean(m[4] || m[5]);
    if (
      !Number.isFinite(df1) ||
      !Number.isFinite(df2) ||
      !Number.isFinite(fVal) ||
      !Number.isFinite(omegaRep) ||
      df1 <= 0 ||
      df2 <= 0 ||
      fVal < 0 ||
      omegaRep < -0.5 ||
      omegaRep > 1.005
    ) {
      continue;
    }

    const idx = m.index ?? 0;
    const ctx = norm.slice(Math.max(0, idx - 180), Math.min(norm.length, idx + m[0].length + 120));
    const nMatch = ctx.match(/\bN\s*=\s*(\d{2,6})\b/);
    const statedN = nMatch?.[1] ? Number(nMatch[1]) : null;
    const nOneWay = df1 + df2 + 1;
    const nUse = statedN && statedN >= nOneWay ? statedN : nOneWay;

    const calcOmega = (f: number, nDen: number) => {
      const num = df1 * (f - 1);
      const den = num + nDen;
      return den > 0 ? num / den : 0;
    };

    const fHalf = 0.5 * Math.pow(10, -decimalsOf(m[3] ?? ""));
    const oHalf = 0.5 * Math.pow(10, -decimalsOf(omegaRaw));
    const fLo = Math.max(0, fVal - fHalf);
    const fHi = fVal + fHalf;

    const denoms = new Set<number>([nUse, nOneWay, df2 + 1, df2]);
    const candsLo: number[] = [];
    const candsHi: number[] = [];
    for (const d of denoms) {
      const vLo = calcOmega(fLo, d);
      const vHi = calcOmega(fHi, d);
      candsLo.push(vLo, Math.max(0, vLo));
      candsHi.push(vHi, Math.max(0, vHi));
    }
    const bandLo = Math.min(...candsLo);
    const bandHi = Math.max(...candsHi);
    const calcMid = calcOmega(fVal, nUse);

    const isMultiWayNoN =
      statedN === null &&
      /\b(?:two[- ]?way|three[- ]?way|factorial|interaction|repeated[- ]?measures|mixed[- ]?model|multivariate)\b/i.test(
        ctx,
      );

    const exceedsUpper = omegaRep - oHalf > bandHi + 0.025;
    const belowLower = !isMultiWayNoN && omegaRep + oHalf < bandLo - 0.025;

    if (exceedsUpper || belowLower) {
      const key = `omega-inline:${df1}:${df2}:${fVal}:${omegaRaw}`;
      if (!seen.has(key)) {
        seen.add(key);
        const gap = exceedsUpper ? omegaRep - bandHi : bandLo - omegaRep;
        findings.push({
          id: `anova-omega-${findings.length + 1}`,
          detector: "anova_omega",
          label: `${isPartial ? "Partial ω²" : "ω²"} inconsistent with F and df`,
          severity: gap > 0.08 ? "CRITICAL" : "HIGH",
          excerpt: m[0].slice(0, 200),
          reported: `${isPartial ? "ωp²" : "ω²"} = ${omegaRaw} (F(${df1}, ${df2}) = ${m[3]})`,
          computed: `ωp² = df₁(F − 1) / [df₁(F − 1) + N] = ${calcMid.toFixed(3)} (N = ${nUse}; plausible variant band [${bandLo.toFixed(3)}, ${bandHi.toFixed(3)}])`,
          explanation: `From F(${df1}, ${df2}) = ${m[3]} (N = ${nUse}), partial ω² = df₁(F − 1) / [df₁(F − 1) + N] = ${calcMid.toFixed(3)} (and across standard df₂/N variants lies in [${bandLo.toFixed(3)}, ${bandHi.toFixed(3)}]), contradicting reported ${omegaRaw}.`,
          assumption:
            "Applies to fixed-effects ANOVA partial/total omega-squared (Olejnik & Algina 2003).",
        });
      }
    }
  }

  const lines = norm.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.includes("\t")) continue;
    const hdr = line.split("\t").map((c) => c.trim());
    const dfCol = hdr.findIndex((h) => /^(?:df|d\.f\.)$/i.test(h));
    const fCol = hdr.findIndex((h) => /^(?:f|f[- ]?(?:val(?:ue)?|stat(?:istic)?|ratio))$/i.test(h));
    const omCol = hdr.findIndex((h) =>
      /^(?:partial\s*(?:ω²|ω2|omega(?:[- ]?squared)?)|ωp²|ω_p\^2|ω²p|ω²|omega[- ]?squared)$/i.test(h),
    );
    if (dfCol === -1 || fCol === -1 || omCol === -1) continue;

    const rows: Array<{
      label: string;
      df: number;
      f: number | null;
      fRaw: string;
      omega: number | null;
      omegaRaw: string;
      isResid: boolean;
      line: string;
    }> = [];

    for (let r = i + 1; r < Math.min(lines.length, i + 30); r++) {
      const rl = lines[r] ?? "";
      if (!rl.includes("\t")) break;
      const cells = rl.split("\t").map((c) => c.trim());
      if (cells.length < Math.max(dfCol, fCol, omCol) + 1) continue;
      const label = cells[0] ?? "";
      const dfVal = Number((cells[dfCol] ?? "").replace(/,/g, ""));
      if (!Number.isFinite(dfVal) || dfVal <= 0) continue;
      const fRaw = (cells[fCol] ?? "").replace(/[−–—]/g, "-").replace(/[*†‡]+$/, "").trim();
      const omRaw = (cells[omCol] ?? "").replace(/[−–—]/g, "-").replace(/[*†‡]+$/, "").trim();
      const fVal = fRaw && /^-?\d+(?:\.\d+)?$/.test(fRaw) ? Number(fRaw) : null;
      const omVal = omRaw && /^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(omRaw) ? Number(omRaw) : null;
      const isResid = /\b(?:residual|error|within)\b/i.test(label);
      rows.push({ label, df: dfVal, f: fVal, fRaw, omega: omVal, omegaRaw: omRaw, isResid, line: rl });
    }

    const residRow = rows.find((r) => r.isResid);
    if (!residRow) continue;
    const totalN = rows.reduce((s, r) => s + r.df, 0) + 1;
    if (totalN <= 3) continue;

    for (const row of rows) {
      if (row.isResid || row.f === null || row.omega === null) continue;
      if (row.omega < -0.5 || row.omega > 1.005 || row.f < 0) continue;
      const fHalf = 0.5 * Math.pow(10, -decimalsOf(row.fRaw));
      const oHalf = 0.5 * Math.pow(10, -decimalsOf(row.omegaRaw));
      const calcAt = (f: number, nDen: number) => {
        const num = row.df * (f - 1);
        return num / (num + nDen);
      };
      const denoms = [totalN, residRow.df + 1, residRow.df + row.df + 1];
      const rowF = row.f;
      const vals = denoms.flatMap((d) => [
        calcAt(Math.max(0, rowF - fHalf), d),
        calcAt(rowF + fHalf, d),
        Math.max(0, calcAt(Math.max(0, rowF - fHalf), d)),
        Math.max(0, calcAt(rowF + fHalf, d)),
      ]);
      const lo = Math.min(...vals);
      const hi = Math.max(...vals);
      const exactMid = calcAt(row.f, totalN);

      if (row.omega - oHalf > hi + 0.025 || row.omega + oHalf < lo - 0.025) {
        const key = `omega-tbl:${row.label}:${row.df}:${row.fRaw}:${row.omegaRaw}`;
        if (!seen.has(key)) {
          seen.add(key);
          findings.push({
            id: `anova-omega-tbl-${findings.length + 1}`,
            detector: "anova_omega",
            label: `Tabular partial ω² contradicts F, df, and N (${row.label})`,
            severity: Math.abs(row.omega - exactMid) > 0.08 ? "CRITICAL" : "HIGH",
            excerpt: row.line.replace(/\s+/g, " ").trim().slice(0, 180),
            reported: `${row.label}: F(${row.df}, ${residRow.df}) = ${row.fRaw}, ωp² = ${row.omegaRaw}`,
            computed: `ωp² = df(F − 1) / [df(F − 1) + N] = ${exactMid.toFixed(4)} (N = ${totalN})`,
            explanation: `From the ANOVA table (N = Σdf + 1 = ${totalN}), F = ${row.fRaw} on df = ${row.df} yields partial ω² = ${exactMid.toFixed(4)} (plausible variant band [${lo.toFixed(3)}, ${hi.toFixed(3)}]), contradicting reported ${row.omegaRaw}.`,
            assumption: "Applies to fixed-effects ANOVA tables with residual df and partial omega-squared.",
          });
        }
      }
    }
  }

  return findings;
}

const NON_SYMMETRIC_CI_CUE =
  /\b(?:odds\s+ratio|hazard\s+ratio|relative\s+risk|risk\s+ratio|rate\s+ratio|incidence\s+rate|\bOR\b|\baOR\b|\bHR\b|\baHR\b|\bRR\b|\baRR\b|\bIRR\b|fold[- ]?change|bootstrap(?:ped)?|BCa|bias[- ]?corrected|percentile\s+(?:CI|interval)|Monte\s+Carlo|credible|CrI|HDI|HPD|Bayesian|posterior|profile[- ]?likelihood|exact\s+(?:CI|interval)|Clopper[- ]?Pearson|Wilson|Agresti|Jeffreys|Fisher|RMSEA|ICC|Cronbach|McDonald|AUC|AUROC|C[- ]?index|log[- ]?transform|back[- ]?transform|geometric|median|IQR|interquartile|quantile|indirect\s+effect|mediation|proportion|prevalence|percentage|%)\b/i;

const DOC_BAYESIAN_MODEL_CUE =
  /\b(?:bayesian\s+(?:inference|model|models|regression|multilevel|hierarchical|logistic|mixed|analysis|meta-?analysis|approach|framework)|hamiltonian\s+(?:monte\s+carlo|mcmc)|\b(?:brms|rstan|rstanarm|cmdstan|stan\s+inference|jags|winbugs|openbugs)\b)/i;

const SYM_CI_FAST_CUE = /(?:SE\b|\bWald\b|\bnormal\b|\bsymmetric\b|\bCI\b|\bconfidence\b)/i;
const SYM_EXPLICIT_CUE = /(?:SE\b|\bWald\b|\bnormal\b|\bsymmetric\b)/i;
const SYM_LINEAR_CUE = /\b(?:CI|confidence)\b/i;
const SYM_TABLE_CUE = /(?:se\b|\bwald\b)/i;
const SYM_EXPLICIT_RE =
  /(?:two[- ]?SE|±\s*2\s*SE|2\s*SE|Wald\s+(?:90|95|99)%?\s*CI|normal\s+(?:90|95|99)%?\s*CI|symmetric\s+(?:90|95|99)%?\s*CI)[^.;\n]{0,60}?(?<![\d.])([−–—-]?(?:\d+\.\d+|\.\d+))[^.;\n]{0,35}?[[(]\s*([−–—-]?(?:\d+\.\d+|\.\d+))\s*[,;]\s*([−–—-]?(?:\d+\.\d+|\.\d+))\s*[\])]|(?<![\d.])([−–—-]?(?:\d+\.\d+|\.\d+))\s*[,;]?\s*(?:two[- ]?SE|±\s*2\s*SE|Wald\s+(?:90|95|99)%?\s*CI|normal\s+(?:90|95|99)%?\s*CI|symmetric\s+(?:90|95|99)%?\s*CI)\s*(?:interval\s*)?[:=]?\s*[[(]\s*([−–—-]?(?:\d+\.\d+|\.\d+))\s*(?:[,;]|to)\s*([−–—-]?(?:\d+\.\d+|\.\d+))\s*[\])]/gi;
const SYM_LINEAR_CI_RE =
  /\b(mean\s+difference|MD|M|mean|b|slope|difference)\s*=\s*([−–—-]?\d+\.\d+)\s*(?:,\s*(?:90|95|99)%\s*(?:CI|confidence\s+interval)\s*[:=]?\s*[[(]\s*|\(\s*(?:90|95|99)%\s*(?:CI|confidence\s+interval)\s*[:=]?\s*)([−–—-]?\d+\.\d+)\s*(?:,|;|\s+to\s+)\s*([−–—-]?\d+\.\d+)\s*[\])]/gi;
const SYM_TABLE_HDR_RE =
  /\b(?:two[- ]?se|±\s*2\s*se|2\s*se|wald\s*(?:90|95|99)%?\s*ci)\b/i;
const SYM_TABLE_EST_RE = /^-?(?:\d+\.\d+|\.\d+)$/;
const SYM_TABLE_CI_RE =
  /[[(]\s*([−–—-]?(?:\d+\.\d+|\.\d+))\s*[,;]\s*([−–—-]?(?:\d+\.\d+|\.\d+))\s*[\])]/;
const SYM_INDIRECT_CUE =
  /\b(?:indirect|mediat\w*|moderat\w*|conditional|process\s+macro|hayes|bootstrapp?\w*|simple\s+slope)\b/i;
const SYM_NETWORK_CUE =
  /\b(?:network\s+(?:structure|invariance|comparison)|global\s+strength|nct|edge\s+(?:weight|difference)|ΔS\s*=)\b/i;

export function scanSymmetricCiMidpoint(text: string): AdvancedFinding[] {
  if (!SYM_CI_FAST_CUE.test(text)) return [];
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const norm = text.replace(/[\u2009\u00a0\u202f]/g, " ");
  const docIsBayesianModel = DOC_BAYESIAN_MODEL_CUE.test(norm);

  const checkMidpoint = (
    estRaw: string,
    loRaw: string,
    hiRaw: string,
    explicitSym: boolean,
    excerpt: string,
    labelHint: string,
  ) => {
    const estClean = estRaw.replace(/[−–—]/g, "-").trim();
    const loClean = loRaw.replace(/[−–—]/g, "-").trim();
    const hiClean = hiRaw.replace(/[−–—]/g, "-").trim();
    const est = Number(estClean);
    const lo = Number(loClean);
    const hi = Number(hiClean);
    if (!Number.isFinite(est) || !Number.isFinite(lo) || !Number.isFinite(hi)) return;
    if (lo >= hi || est < lo || est > hi) return;

    const mid = (lo + hi) / 2;
    const width = hi - lo;
    if (width <= 0) return;

    const hEst = 0.5 * Math.pow(10, -decimalsOf(estClean));
    const hLo = 0.5 * Math.pow(10, -decimalsOf(loClean));
    const hHi = 0.5 * Math.pow(10, -decimalsOf(hiClean));

    if (explicitSym && est > 0 && lo > 0 && hi > 0 && hi / lo >= 1.3) {
      const geoMid = Math.sqrt(lo * hi);
      const geoLo = Math.sqrt(Math.max(0, lo - hLo) * Math.max(0, hi - hHi));
      const geoHi = Math.sqrt((lo + hLo) * (hi + hHi));
      if (
        ((est >= geoLo - hEst - 0.002 && est <= geoHi + hEst + 0.002) ||
          Math.abs(est - geoMid) <= Math.max(hEst + 0.003 * geoMid, 0.002)) &&
        Math.abs(est - geoMid) < 0.2 * Math.abs(est - mid)
      ) {
        return;
      }
    }

    if (!explicitSym && lo >= 0 && hi <= 1 && (lo < 0.15 || hi > 0.85)) return;
    const roundingSlack = hEst + 0.5 * (hLo + hHi);
    const tol = explicitSym
      ? roundingSlack + Math.max(1e-5, 0.005 * width)
      : roundingSlack + Math.max(0.02, 0.06 * width);

    const diff = Math.abs(est - mid);
    if (diff > tol) {
      const key = `symci:${estClean}:${loClean}:${hiClean}`;
      if (seen.has(key)) return;
      seen.add(key);
      const dp = Math.max(decimalsOf(estClean), decimalsOf(loClean), decimalsOf(hiClean), 2);
      findings.push({
        id: `sym-ci-${findings.length + 1}`,
        detector: "symmetric_ci_midpoint",
        label: `Symmetric confidence interval is off-center from point estimate (${labelHint})`,
        severity: diff > tol * 2.5 ? "HIGH" : "MEDIUM",
        excerpt: excerpt.replace(/\s+/g, " ").trim().slice(0, 200),
        reported: `${estClean}, CI [${loClean}, ${hiClean}]`,
        computed: `Midpoint (L + U)/2 = ${mid.toFixed(dp + 1)} (offset = ${diff.toFixed(dp + 1)}, rounding slack = ${roundingSlack.toFixed(dp + 1)})`,
        explanation: `A symmetric ${labelHint} [L, U] must be centered at the point estimate (L + U)/2 = ${mid.toFixed(dp + 1)}. Reported ${estClean} differs from the interval midpoint by ${diff.toFixed(dp + 1)}, exceeding half-digit rounding slack (${roundingSlack.toFixed(dp + 1)}).`,
        assumption:
          "Applies to symmetric Wald, normal, t, or ±2 SE intervals on a linear scale (not log-transformed, bootstrap, BCa, or exact intervals).",
      });
    }
  };

  if (SYM_EXPLICIT_CUE.test(norm)) {
    for (const m of norm.matchAll(SYM_EXPLICIT_RE)) {
      const estRaw = m[1] ?? m[4];
      const loRaw = m[2] ?? m[5];
      const hiRaw = m[3] ?? m[6];
      if (!estRaw || !loRaw || !hiRaw) continue;
      const idx = m.index ?? 0;
      const ctx = norm.slice(Math.max(0, idx - 120), Math.min(norm.length, idx + m[0].length + 120));
      if (NON_SYMMETRIC_CI_CUE.test(ctx)) continue;
      checkMidpoint(estRaw, loRaw, hiRaw, true, m[0], "two-SE / Wald interval");
    }
  }

  if (SYM_LINEAR_CUE.test(norm)) {
    for (const m of norm.matchAll(SYM_LINEAR_CI_RE)) {
      const lbl = m[1];
      const estRaw = m[2];
      const loRaw = m[3];
      const hiRaw = m[4];
      if (!lbl || !estRaw || !loRaw || !hiRaw) continue;
      const idx = m.index ?? 0;
      const radius = /^(?:b|slope)$/i.test(lbl) ? 450 : 180;
      const ctx = norm.slice(
        Math.max(0, idx - radius),
        Math.min(norm.length, idx + m[0].length + radius),
      );
      if (
        docIsBayesianModel ||
        NON_SYMMETRIC_CI_CUE.test(ctx) ||
        (/^(?:b|slope)$/i.test(lbl) && SYM_INDIRECT_CUE.test(ctx)) ||
        (lbl === "M" && SYM_NETWORK_CUE.test(ctx))
      ) {
        continue;
      }
      checkMidpoint(estRaw, loRaw, hiRaw, false, m[0], `linear ${lbl} CI`);
    }
  }

  if (norm.includes("\t") && SYM_TABLE_CUE.test(norm)) {
    const lines = norm.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] ?? "";
      if (!line.includes("\t")) continue;
      const hdr = line.split("\t").map((c) => c.trim());
      const ciCol = hdr.findIndex((h) => SYM_TABLE_HDR_RE.test(h));
      if (ciCol <= 0) continue;
      const estCol = ciCol - 1;
      for (let r = i + 1; r < Math.min(lines.length, i + 40); r++) {
        const rl = lines[r] ?? "";
        if (!rl.includes("\t")) break;
        const cells = rl.split("\t").map((c) => c.trim());
        if (cells.length <= ciCol) continue;
        const estStr = (cells[estCol] ?? "").replace(/[−–—]/g, "-").trim();
        if (!SYM_TABLE_EST_RE.test(estStr)) continue;
        const ciM = (cells[ciCol] ?? "").match(SYM_TABLE_CI_RE);
        if (!ciM?.[1] || !ciM[2]) continue;
        checkMidpoint(estStr, ciM[1], ciM[2], true, rl, "two-SE interval");
      }
    }
  }

  return findings;
}

export function scanRegressionCi(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const seen = new Set<string>();
  const pattern =
    /\b(relative\s+risk|odds\s+ratio|hazard\s+ratio|risk\s+ratio|rate\s+ratio|OR|aOR|HR|aHR|RR|aRR|IRR)\s*(?:=|:)?\s*(\d+(?:\.\d+)?)\s*(?:\(\s*(?:95%\s*(?:CI|confidence\s+interval(?:\s*\[CI\])?)\s*[:=]?\s*)?(\d+(?:\.\d+)?)\s*(?:to|–|—|-|,)\s*(\d+(?:\.\d+)?)\s*\)|,\s*95%\s*(?:CI|confidence\s+interval(?:\s*\[CI\])?)\s*[:=]?\s*[[(]?\s*(\d+(?:\.\d+)?)\s*(?:to|–|—|-|,)\s*(\d+(?:\.\d+)?)\s*[\])]?)(?:\s*[,;]\s*[pP]\s*=\s*(\d+(?:\.\d+)?))?/gi;

  const nonWaldRatioCue =
    /\b(?:profile[- ]?likelihood|exact\s+(?:ci|confidence|logistic|method)|bootstrap(?:ped)?|bca|bias[- ]?corrected|percentile|credible|cri|hdi|hpd|bayesian|posterior|firth|penalized|monte\s+carlo|delta[- ]?method|on\s+the\s+(?:or|odds\s+ratio|rr|hr|irr)\s+scale)\b/i;

  const docNonWaldRatio =
    /\b(?:firth['’]?s?\s+(?:penalized|bias[- ]?reduced|logistic|regression|method)|penalized\s+(?:maximum\s+)?likelihood|profile[- ]likelihood\s+(?:ci|confidence|interval|method)|exact\s+(?:logistic|conditional|poisson)\s+regression|bayesian\s+(?:inference|model|models|regression|multilevel|hierarchical|logistic|mixed|analysis|meta-?analysis|approach|framework|credible)|credible\s+interval|hamiltonian\s+monte\s+carlo|\b(?:brms|rstan|rstanarm|cmdstan|jags|winbugs|openbugs|logistf|elrm)\b)\b/i.test(
      text,
    );
  const docHasHeartRateNoHazard =
    /\b(?:heart\s+rate|beats\s*[·/]?\s*min|bpm)\b/i.test(text) &&
    !/\b(?:hazard\s+ratio|cox\s+(?:regression|proportional|model)|survival\s+analysis)\b/i.test(text);

  for (const m of text.matchAll(pattern)) {
    const label = m[1];
    if (!label) continue;
    const estRaw = m[2] ?? "";
    const loRaw = m[3] ?? m[5] ?? "";
    const hiRaw = m[4] ?? m[6] ?? "";
    const est = Number(estRaw);
    const lo = Number(loRaw);
    const hi = Number(hiRaw);
    const repP = m[7] !== undefined ? Number(m[7]) : null;
    if (est <= 0 || lo <= 0 || hi <= 0 || lo >= hi) continue;
    if (est < lo || est > hi) continue;
    if (docNonWaldRatio) continue;
    if (label.toUpperCase() === "HR" && docHasHeartRateNoHazard) continue;

    const idx = m.index ?? 0;
    const before18 = text.slice(Math.max(0, idx - 18), idx);
    if (/\b(?:log(?:arithm|ged)?|ln)\s*[-/(]?\s*$/i.test(before18)) continue;
    const before90 = text.slice(Math.max(0, idx - 90), idx);
    if (/\bstandardized\s+mean\s+difference\b/i.test(before90)) continue;
    const ctx = text.slice(Math.max(0, idx - 220), Math.min(text.length, idx + m[0].length + 220));
    if (nonWaldRatioCue.test(ctx)) continue;

    const wideCtx = text.slice(Math.max(0, idx - 800), Math.min(text.length, idx + m[0].length + 800));
    const linMid = 0.5 * (lo + hi);
    const isLinearlySymmetric = Math.abs(est - linMid) <= Math.max(0.02, 0.04 * (hi - lo));
    if (
      label.toUpperCase() === "HR" &&
      isLinearlySymmetric &&
      /\bLR\b/.test(wideCtx) &&
      /\bSR\b/.test(wideCtx)
    ) {
      continue;
    }
    if (
      isLinearlySymmetric &&
      /\b(?:OR|aOR|HR|aHR|RR|aRR|IRR)\s*[:=]\s*[−–—-]\s*\d/i.test(wideCtx)
    ) {
      continue;
    }

    const hEst = 0.5 * 10 ** -decimalsOf(estRaw);
    const hLo = 0.5 * 10 ** -decimalsOf(loRaw);
    const hHi = 0.5 * 10 ** -decimalsOf(hiRaw);
    const logEstLo = Math.log(Math.max(1e-6, est - hEst));
    const logEstHi = Math.log(est + hEst);
    const midLo = 0.5 * (Math.log(Math.max(1e-6, lo - hLo)) + Math.log(Math.max(1e-6, hi - hHi)));
    const midHi = 0.5 * (Math.log(lo + hLo) + Math.log(hi + hHi));
    if (logEstLo <= midHi + 1e-6 && logEstHi >= midLo - 1e-6) continue;

    const dLo = Math.log(est) - Math.log(lo);
    const dHi = Math.log(hi) - Math.log(est);
    if ((est >= 10 && hi >= 100 && dHi > dLo) || (est <= 0.15 && lo <= 0.015 && dLo > dHi)) {
      continue;
    }
    const maxSide = Math.max(dLo, dHi);
    const minSide = Math.min(dLo, dHi);
    const relAsym = maxSide > 0 ? (maxSide - minSide) / maxSide : 0;
    const roundingSlack =
      (hEst + hLo) / Math.min(lo, est) + (hEst + hHi) / Math.min(est, hi);

    if (relAsym > 0.28 && Math.abs(dHi - dLo) > Math.max(0.08, roundingSlack * 2.5)) {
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

const CARLISLE_MENDELIAN_OR_ORDER_RE =
  /\b(?:mendelian\s+randomi[sz]ation|(?:stimuli|trials?|items?|order|presentation|sequence|blocks?|questions?)\s+(?:were|was)\s+randomi[sz]ed|randomi[sz]ed\s+(?:order|sequence|presentation))\b/gi;
const CARLISLE_DOC_RANDOMIZED_RE =
  /\b(?:randomi[sz]ed\s+(?:controlled\s+)?(?:clinical\s+)?trials?|randomly\s+(?:assigned|allocated)\s+(?:to|into)|randomi[sz]ed\s+to\s+(?:receive|either|the)|random\s+allocation|\bRCT\b)\b/i;
const CARLISLE_TABLE_BASELINE_RE =
  /\b(?:baseline|table\s*1\b|demographic|participant\s+characteristics|patient\s+characteristics|sample\s+characteristics)\b/i;
const CARLISLE_TABLE_SKIP_RE =
  /\b(?:sem|s\.?e\.?m\.?|standard\s+error|post[- ]?treatment|post[- ]?intervention|follow[- ]?up|outcome|change\s+from\s+baseline|observational|case[- ]?control|healthy\s+controls?|matched|propensity|secondary\s+analysis|stratified\s+by|by\s+age|by\s+sex|by\s+gender)\b/i;
const CARLISLE_NON_RANDOM_ARM_RE =
  /\b(?:young(?:er)?|old(?:er)?|elderly|adolescent|adult|child(?:ren)?|male|female|men|women|boys?|girls?|hc|hcs|healthy(?:\s+controls?)?|patients?|cases?|non[- ]?cases?|survivors?|non[- ]?survivors?|responders?|non[- ]?responders?|remitters?|non[- ]?remitters?|completers?|dropouts?|depressed|non[- ]?depressed|anxious|an|bn|mdd|bd|sz|asd|adhd|ptsd|ocd|high[- ]?risk|low[- ]?risk|mild|moderate|severe|rural|urban)\b|age\s*[<>≤≥]/i;
const CARLISLE_ARM_N_RE = /\bn\s*=\s*(\d{1,3}(?:,\d{3})+|\d+)\b/gi;
const CARLISLE_POOLED_HDR_RE = /\b(?:overall|pooled|total|all|combined)\b/i;
const CARLISLE_CELL_PM_RE =
  /^\s*([+-]?\d+(?:\.\d+)?)\s*(?:±|\+\/-|\+-)\s*(\d+(?:\.\d+)?)\s*$/;
const CARLISLE_CELL_PAREN_RE =
  /^\s*([+-]?\d+(?:\.\d+)?)\s*\(\s*(\d+(?:\.\d+)?)\s*\)\s*$/;
const CARLISLE_NON_CONT_ROW_RE =
  /\b(?:n\s*\(\s*%\s*\)|%|percent|median|iqr|interquartile|range|min|max|95\s*%\s*ci|confidence\s+interval)\b/i;

function splitCarlisleTableLine(line: string): string[] | null {
  if (line.includes("\t")) return line.split("\t").map((c) => c.trim());
  if (line.includes("|")) {
    const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
    return trimmed.split("|").map((c) => c.trim());
  }
  const cols = line.trim().split(/\s{2,}/).map((c) => c.trim());
  return cols.length >= 3 ? cols : null;
}

function scanCarlisleStructuredBaselineTables(text: string): AdvancedFinding[] {
  const findings: AdvancedFinding[] = [];
  const cleanedForRand = text.replace(CARLISLE_MENDELIAN_OR_ORDER_RE, " ");
  if (!CARLISLE_DOC_RANDOMIZED_RE.test(cleanedForRand)) return findings;

  const lines = text.split(/\r?\n/);
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    const hdr = splitCarlisleTableLine(line);
    if (!hdr || hdr.length < 3) {
      i++;
      continue;
    }

    const arms: Array<[number, number, string]> = [];
    let validHeader = true;
    for (let c = 0; c < hdr.length; c++) {
      const h = hdr[c] ?? "";
      const ms = [...h.matchAll(CARLISLE_ARM_N_RE)];
      if (!ms.length) continue;
      if (ms.length !== 1 || !ms[0]?.[1]) {
        validHeader = false;
        break;
      }
      if (CARLISLE_POOLED_HDR_RE.test(h)) continue;
      const n = Number(ms[0][1].replace(/,/g, ""));
      if (!Number.isFinite(n) || n < 15) continue;
      arms.push([c, n, h]);
    }
    if (!validHeader || arms.length !== 2) {
      i++;
      continue;
    }

    const captionCtx = lines.slice(Math.max(0, i - 3), i + 1).join(" ");
    if (!CARLISLE_TABLE_BASELINE_RE.test(captionCtx) || CARLISLE_TABLE_SKIP_RE.test(captionCtx)) {
      i++;
      continue;
    }

    const [[c1, n1, h1], [c2, n2, h2]] = arms as [[number, number, string], [number, number, string]];
    if (CARLISLE_NON_RANDOM_ARM_RE.test(h1) || CARLISLE_NON_RANDOM_ARM_RE.test(h2)) {
      i++;
      continue;
    }
    const tableHasMeanSdCue =
      /\b(?:mean|sd|s\.?d\.?|standard\s+deviation|m\s*\(\s*sd\s*\)|m\s*±\s*sd)\b/i.test(captionCtx);
    const pValues: number[] = [];
    const samples: string[] = [];

    let j = i + 1;
    while (j < lines.length) {
      const rowLine = lines[j] ?? "";
      if (!rowLine.trim()) break;
      const cells = splitCarlisleTableLine(rowLine);
      if (!cells || cells.length <= Math.max(c1, c2)) break;
      j++;

      const rowLabel = cells[0] ?? "";
      if (CARLISLE_NON_CONT_ROW_RE.test(rowLabel)) continue;
      const v1 = (cells[c1] ?? "").trim();
      const v2 = (cells[c2] ?? "").trim();
      if (!v1 || !v2 || /%/.test(v1) || /%/.test(v2)) continue;

      const pm1 = v1.match(CARLISLE_CELL_PM_RE);
      const pm2 = v2.match(CARLISLE_CELL_PM_RE);
      const pr1 = pm1 ? null : v1.match(CARLISLE_CELL_PAREN_RE);
      const pr2 = pm2 ? null : v2.match(CARLISLE_CELL_PAREN_RE);

      const m1Raw = pm1?.[1] ?? pr1?.[1];
      const sd1Raw = pm1?.[2] ?? pr1?.[2];
      const m2Raw = pm2?.[1] ?? pr2?.[1];
      const sd2Raw = pm2?.[2] ?? pr2?.[2];
      if (!m1Raw || !sd1Raw || !m2Raw || !sd2Raw) continue;

      const isParenPair = Boolean(pr1 && pr2);
      if (isParenPair) {
        if (!tableHasMeanSdCue && !m1Raw.includes(".") && !m2Raw.includes(".")) continue;
        const mu1 = Number(m1Raw);
        const s1 = Number(sd1Raw);
        const mu2 = Number(m2Raw);
        const s2 = Number(sd2Raw);
        const looksPct1 =
          Number.isInteger(mu1) && mu1 >= 0 && mu1 <= n1 && Math.abs(s1 - (100 * mu1) / n1) <= 1.5;
        const looksPct2 =
          Number.isInteger(mu2) && mu2 >= 0 && mu2 <= n2 && Math.abs(s2 - (100 * mu2) / n2) <= 1.5;
        if (looksPct1 || looksPct2) continue;
      }

      const m1 = Number(m1Raw);
      const sd1 = Number(sd1Raw);
      const m2 = Number(m2Raw);
      const sd2 = Number(sd2Raw);
      if (!(sd1 > 0 && sd2 > 0)) continue;
      const se = Math.sqrt((sd1 * sd1) / n1 + (sd2 * sd2) / n2);
      if (!(se > 0)) continue;
      const dp = Math.min(decimalsOf(m1Raw), decimalsOf(m2Raw));
      const roundStep = 10 ** -dp;
      if (roundStep > se * 0.85) continue;
      const z = Math.abs(m1 - m2) / se;
      const rawP = pFromZ(z);
      if (Number.isFinite(rawP)) {
        pValues.push(Math.min(1, Math.max(0, rawP)));
        samples.push(`${rowLabel.slice(0, 24)}: ${v1} vs ${v2}`);
      }
    }

    if (pValues.length >= 6) {
      const meanP = pValues.reduce((a, b) => a + b, 0) / pValues.length;
      const seMean = Math.sqrt(1 / (12 * pValues.length));
      const zUniform = (meanP - 0.5) / seMean;
      const combinedP = pFromZ(Math.abs(zUniform));

      if (meanP > 0.78 && combinedP < 0.005) {
        findings.push({
          id: `carlisle-tbl-similar-${i}`,
          detector: "carlisle_rct",
          label: "Baseline means unusually similar (Carlisle screen)",
          severity: combinedP < 0.0005 ? "CRITICAL" : "HIGH",
          excerpt: `${pValues.length} baseline pairs (${h1.slice(0, 28)} vs ${h2.slice(0, 28)}): ${samples.slice(0, 3).join("; ")}`,
          reported: `Mean baseline p = ${meanP.toFixed(3)} across ${pValues.length} variables`,
          computed: `Expected 0.500 (uniformity p = ${combinedP.toExponential(2)})`,
          explanation: `Under simple randomization with continuous, correctly calibrated tests, the expected mean baseline p-value is 0.50. These ${pValues.length} variables are far closer between arms than expected by chance.`,
          assumption:
            "Assumes simple randomization of independent variables. Stratified/minimized randomization or correlated measurements can legitimately raise mean baseline p.",
        });
      } else if (meanP < 0.22 && combinedP < 0.005) {
        findings.push({
          id: `carlisle-tbl-imbalanced-${i}`,
          detector: "carlisle_rct",
          label: "Baseline arms unusually imbalanced (Carlisle screen)",
          severity: combinedP < 0.0005 ? "HIGH" : "MEDIUM",
          excerpt: `${pValues.length} baseline pairs (${h1.slice(0, 28)} vs ${h2.slice(0, 28)}): ${samples.slice(0, 3).join("; ")}`,
          reported: `Mean baseline p = ${meanP.toFixed(3)} across ${pValues.length} variables`,
          computed: `Expected 0.500 (uniformity p = ${combinedP.toExponential(2)})`,
          explanation: `Baseline means differ across arms much more strongly than expected under simple randomization (check whether arms are observational cohorts or whether SE was printed instead of SD).`,
          assumption:
            "Verify whether printed spread values are standard errors (SEM) rather than standard deviations (SD), which shrinks p-values artificially.",
        });
      }
    }

    i = Math.max(j, i + 1);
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
    return scanCarlisleStructuredBaselineTables(text);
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
      return scanCarlisleStructuredBaselineTables(text);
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

  return findings.length > 0 ? findings : scanCarlisleStructuredBaselineTables(text);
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
