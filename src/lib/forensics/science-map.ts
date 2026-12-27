import type { AdvancedFinding, ContextGuardrail } from "./advanced";
import type { DetectorCalibration } from "../ledger";

export type ProofCoverageLevel = "full" | "partial" | "none";

export interface ScienceMapEntry {
  readonly id: string;
  readonly discipline: string;
  readonly subfields: readonly string[];
  readonly detectors: readonly AdvancedFinding["detector"][];
  readonly supportedFormats: readonly string[];
  readonly calibrationId: string;
  readonly proofCoverage: ProofCoverageLevel;
  readonly peerSources: readonly string[];
  readonly domainCueRe?: RegExp | undefined;
}

export const SCIENCE_MAP: readonly ScienceMapEntry[] = [
  {
    id: "core_general_stats",
    discipline: "Core Statistics & General Tables",
    subfields: ["APA/NHST p-values", "GRIM/GRIMMER/DEBIT", "CLOSURE", "2×2 & regression tables", "Carlisle baseline"],
    detectors: [
      "ml_metrics",
      "anova_eta",
      "anova_omega",
      "regression_ci",
      "symmetric_ci_midpoint",
      "carlisle_rct",
      "inline_t_replay",
      "inline_paired_t_bounds",
      "inline_prose_chi2",
      "clinical_bayes",
      "clinical_ci_p",
      "clinical_rct_2x2",
      "clinical_beta_ratio",
      "meta_extreme_smd",
      "corr_matrix",
      "regression_table",
      "cross_table_dup",
      "estimate_se_z",
      "grantham_score",
      "closure_feasibility",
      "logistic_table",
      "one_sample_t_table",
      "nested_ll_monotonicity",
    ],
    supportedFormats: ["PDF", "JATS XML", "DOCX", "TeX", "Markdown"],
    calibrationId: "table_math_contradiction",
    proofCoverage: "partial",
    peerSources: [
      "ianhussey/port",
      "ianhussey/analyticgrimu",
      "ianhussey/strait",
      "ianhussey/recalc",
      "rpinho/rct-arithmetic-consistency-audit-2026",
      "himanshu5trpth/stats-sanity",
    ],
  },
  {
    id: "sem_psychometrics",
    discipline: "SEM & Psychometrics (Waves 1–16 + Capstone)",
    subfields: ["CFA/SEM fit & invariance", "IRT/Rasch/DIF", "Reliability (α, ω, G-theory)", "Mediation/LGM/MLM", "LCA/LPA/GBTM", "CDM/DINA & Mokken"],
    detectors: [
      "sem_fit_algebra",
      "sem_ic_comparability",
      "sem_path_coherence",
      "sem_indirect_algebra",
      "sem_reliability_bounds",
      "sem_pls_identities",
      "sem_efa_algebra",
      "sem_normality_bounds",
      "sem_matrix_path_replay",
      "sem_partition_moments",
      "sem_contingency_replay",
      "sem_mixture_enumeration",
      "sem_harman_bound",
      "sem_small_identities",
      "sem_pls_q2",
      "sem_nested_ladder",
      "psych_cvi_cvr",
      "psych_invariance_ladder",
      "psych_ctt_error",
      "psych_youden_cutscore",
      "psych_hierarchical_regression",
      "psych_rasch_separation",
      "psych_interrater_kr",
      "psych_dif_mantel_haenszel",
      "psych_split_half_sb",
      "psych_bifactor_omega",
      "psych_disattenuation",
      "psych_g_theory",
      "psych_irt_bounds",
      "psych_ctt_item_analysis",
      "psych_norm_scales",
      "psych_meta_heterogeneity",
      "psych_bland_altman_srm",
      "psych_multilevel_icc",
      "psych_mokken_network",
      "psych_moderated_mediation",
      "psych_lgm_covariance",
      "psych_mlm_variance_r2",
      "psych_ml_ic_replay",
      "psych_efa_communality",
      "psych_efa_ss_variance",
      "psych_alpha_mean_r",
      "psych_guttman_alpha_omega",
      "psych_parallel_mediation_sum",
      "psych_mediation_product",
      "psych_sobel_replay",
      "psych_jn_boundary",
      "psych_bifactor_puc",
      "psych_bifactor_ecv_replay",
      "psych_hancock_h_replay",
      "psych_bifactor_omega_replay",
      "psych_network_density",
      "psych_network_edge_centrality",
      "psych_network_bridge_bound",
      "psych_network_cs_grid",
      "psych_irt_slope_intercept",
      "psych_irt_loading_a",
      "psych_irt_marginal_rel",
      "psych_irt_dif_lr",
      "psych_rubin_variance",
      "psych_rubin_riv_fmi",
      "psych_rubin_re",
      "psych_little_mcar_replay",
      "psych_icc_single_avg",
      "psych_icc_consistency_agreement",
      "psych_icc_f_replay",
      "psych_kappa_po_pe",
      "psych_effect_d_hedges_g",
      "psych_effect_t_to_d_r",
      "psych_effect_f2_r2",
      "psych_anova_effect_order",
      "psych_lca_avepp_matrix",
      "psych_gbtm_occ_replay",
      "psych_lca_class_partition",
      "psych_lca_entropy_df",
      "psych_fisher_r_diff",
      "psych_fisher_r_ci",
      "psych_steiger_dep_corr",
      "psych_corr_r_to_r2",
      "psych_cdm_dina_bounds",
      "psych_riclpm_within_between",
      "psych_mokken_hij_replay",
      "psych_lavaan_scaling_replay",
      "psych_rasch_fit_bounds",
      "psych_cat_classification_bounds",
    ],
    supportedFormats: ["PDF", "JATS XML", "R", "SAS", "Mplus .inp/.out"],
    calibrationId: "table_math_contradiction",
    proofCoverage: "partial",
    peerSources: ["Yousef-Nasher/cosmin-fit-rule", "anchorlytics/anchorMplus", "CHandmer/figure-screen"],
    domainCueRe: /\b(?:psychometr|cfa|sem|rmsea|srmr|lavaan|mplus|rasch|mokken|irt|dina|invariance|cronbach|omega|bifactor|latent\s+class|lpa|lca)\b/i,
  },
  {
    id: "field_industrial_eng",
    discipline: "Industrial & Operations Engineering",
    subfields: ["Process capability (Cp/Cpk)", "DOE/RSM ANOVA", "Reliability & availability", "DEA & Malmquist TFP", "OEE & Six Sigma"],
    detectors: [
      "ie_process_capability",
      "ie_doe_rsm_anova",
      "ie_reliability_availability",
      "ie_dea_efficiency",
      "ie_malmquist_index",
      "ie_oee_six_sigma",
    ],
    supportedFormats: ["PDF", "JATS XML", "DOCX", "TeX"],
    calibrationId: "field_industrial_eng",
    proofCoverage: "partial",
    peerSources: [],
    domainCueRe: /\b(?:cpk|process\s+capability|malmquist|tfpch|effch|techch|dea\b|dmu|oee\b|six\s+sigma|mtbf|mttr|response\s+surface|rsm\b|taguchi|weibull)\b/i,
  },
  {
    id: "field_sociology",
    discipline: "Sociology & Demography",
    subfields: ["Person-years incidence", "BIC/log-likelihood", "Contingency OR", "Inequality bounds", "Panel R²/ρ", "Propensity SMD balance"],
    detectors: [
      "soc_survival_py_rate",
      "soc_bic_ll_replay",
      "soc_contingency_or",
      "soc_inequality_bounds",
      "soc_panel_r2_bounds",
      "soc_propensity_balance",
    ],
    supportedFormats: ["PDF", "JATS XML", "DOCX", "TeX"],
    calibrationId: "field_sociology",
    proofCoverage: "partial",
    peerSources: [],
    domainCueRe: /\b(?:person[- ]?years?|incidence\s+rate|propensity|standardized\s+mean\s+difference|gini|panel\s+regression|random[- ]?effects|fixed[- ]?effects|log[- ]?likelihood|sociolog|demograph)\b/i,
  },
  {
    id: "field_personality_psych",
    discipline: "Personality & Behavioral Genetics",
    subfields: ["Circumplex SSM", "Twin ACE / Falconer h²", "Facet-domain composites", "Likert bounds", "Profile agreement", "Longitudinal change d"],
    detectors: [
      "pers_circumplex_ssm",
      "pers_twin_ace_bounds",
      "pers_facet_domain_composite",
      "pers_likert_range_bounds",
      "pers_profile_agreement_bounds",
      "pers_change_d_bounds",
    ],
    supportedFormats: ["PDF", "JATS XML", "DOCX", "TeX"],
    calibrationId: "field_personality_psych",
    proofCoverage: "partial",
    peerSources: [],
    domainCueRe: /\b(?:circumplex|octant|monozygotic|dizygotic|falconer|heritabilit|big\s+five|hexaco|facet|likert|profile\s+agreement|personality)\b/i,
  },
  {
    id: "field_org_psych",
    discipline: "Organizational Psychology & Management",
    subfields: ["Polynomial RSA", "Relative weights", "Hunter-Schmidt VG", "r_wg agreement", "Mediation VAF", "Selection & adverse impact"],
    detectors: [
      "org_rsa_polynomial",
      "org_relative_weights",
      "org_hunter_schmidt_vg",
      "org_rwg_agreement_bounds",
      "org_mediation_vaf_indirect",
      "org_selection_adverse_impact",
    ],
    supportedFormats: ["PDF", "JATS XML", "DOCX", "TeX"],
    calibrationId: "field_org_psych",
    proofCoverage: "partial",
    peerSources: [],
    domainCueRe: /\b(?:response\s+surface|relative\s+weight|hunter[- ]?schmidt|rwg|adverse\s+impact|selection\s+ratio|proportion\s+mediated|vaf\b|organizational|workplace)\b/i,
  },
  {
    id: "field_clinical_epi",
    discipline: "Clinical Epidemiology & Biostatistics",
    subfields: ["NNT/ARR/RRR", "Diagnostic LR+/LR−/DOR", "Kaplan-Meier survival", "Prediction calibration (NRI, Brier, Somers Dxy)", "Meta-analysis forest", "Lin's CCC & Bland-Altman"],
    detectors: [
      "epi_nnt_risk_closure",
      "epi_diagnostic_lr_dor",
      "epi_survival_km_closure",
      "epi_prediction_calibration",
      "epi_meta_forest_closure",
      "epi_agreement_ccc_ba",
    ],
    supportedFormats: ["PDF", "JATS XML", "DOCX", "TeX"],
    calibrationId: "field_clinical_epi",
    proofCoverage: "partial",
    peerSources: ["rpinho/rct-arithmetic-consistency-audit-2026"],
    domainCueRe: /\b(?:nnt\b|arr\b|rrr\b|diagnostic\s+odds\s+ratio|likelihood\s+ratio|kaplan[- ]?meier|brier|somers|reclassification|bland[- ]?altman|concordance\s+correlation|epidemiol|clinical\s+trial|cohort)\b/i,
  },
  {
    id: "field_ml_benchmarks",
    discipline: "Machine Learning, Computer Vision & AI Benchmarks",
    subfields: ["Segmentation Dice/IoU", "MCC/G-mean/Fβ", "Multiclass averaging", "MSE/RMSE/PSNR", "Perplexity/NLL & FPS", "Confusion-matrix replay"],
    detectors: [
      "ml_segmentation_overlap",
      "ml_mcc_gmean_fbeta",
      "ml_multiclass_averaging",
      "ml_regression_metrics",
      "ml_vision_lm_benchmarks",
      "ml_confusion_matrix",
    ],
    supportedFormats: ["PDF", "JATS XML", "Python", "Jupyter .ipynb"],
    calibrationId: "field_ml_benchmarks",
    proofCoverage: "partial",
    peerSources: ["eyadstein/leaklens"],
    domainCueRe: /\b(?:dice|jaccard|iou|miou|psnr|ssim|perplexity|rmse|mse|confusion\s+matrix|precision|recall|f1[- ]?score|neural\s+network|classifier|segmentation|benchmark)\b/i,
  },
  {
    id: "field_ecology_genetics",
    discipline: "Ecology, Evolution & Population Genetics",
    subfields: ["Alpha diversity (Shannon/Pielou/Hill)", "Baselga beta partition", "Wright F-statistics & G_ST", "Hardy-Weinberg equilibrium", "AMOVA Φ_ST", "Quantitative genetics & Breeder's eq."],
    detectors: [
      "eco_alpha_diversity",
      "eco_beta_partition",
      "eco_popgen_fstats",
      "eco_hwe_genotypes",
      "eco_amova_closure",
      "eco_quantgen_heritability",
    ],
    supportedFormats: ["PDF", "JATS XML", "DOCX", "TeX"],
    calibrationId: "field_ecology_genetics",
    proofCoverage: "partial",
    peerSources: [],
    domainCueRe: /\b(?:shannon|pielou|simpson|chao1|baselga|beta\s+diversity|hardy[- ]?weinberg|amova|heterozygosit|fst|fis|fit|heritabilit|breeder|species\s+richness|ecolog|phylogen)\b/i,
  },
  {
    id: "field_earth_env",
    discipline: "Earth, Environmental & Hydrological Sciences",
    subfields: ["Hydrology NSE/RSR & NSE ≤ r²", "Kling-Gupta KGE", "Air-quality NMB/NME bounds", "Geochemistry Igeo/PLI", "Hakanson ecological risk", "USEPA health risk (HQ/HI/CR)", "Soil texture & water balance"],
    detectors: [
      "earth_hydro_nse_rsr",
      "earth_hydro_nse_r2_bound",
      "earth_air_quality_nmb_nme",
      "earth_hydro_kge_replay",
      "earth_geochem_igeo_pli",
      "earth_ecorisk_hakanson",
      "earth_health_risk_closure",
      "earth_soil_lulc_balance",
    ],
    supportedFormats: ["PDF", "JATS XML", "DOCX", "TeX"],
    calibrationId: "field_earth_env",
    proofCoverage: "partial",
    peerSources: [],
    domainCueRe: /\b(?:nash[- ]?sutcliffe|nse\b|kge\b|kling[- ]?gupta|rsr\b|igeo|hakanson|hazard\s+quotient|hazard\s+index|watershed|catchment|hydrolog|geochem|heavy\s+metal|sediment|soil\s+texture|normalized\s+mean\s+bias|normalised\s+mean\s+bias|nmb\b|nme\b|cmaq|wrf[- ]?chem|geos[- ]?chem|air\s+quality|pm2\.?5|pm10|ozone)\b/i,
  },
  {
    id: "field_chemistry_materials",
    discipline: "Chemistry, Materials Science & Electrochemistry",
    subfields: ["Gibbs & van 't Hoff", "BET porosity", "Adsorption isotherms/kinetics", "Electrochemistry & supercapacitors", "Composition/yield/pH", "Analytical validation (RSD/R²)"],
    detectors: [
      "chem_gibbs_vant_hoff",
      "chem_bet_porosity",
      "chem_adsorption_isotherm",
      "chem_electrochemistry_storage",
      "chem_composition_yield_ph",
      "chem_analytical_validation",
    ],
    supportedFormats: ["PDF", "JATS XML", "CIF", "XLSX", "CSV"],
    calibrationId: "field_chemistry_materials",
    proofCoverage: "partial",
    peerSources: ["kjappelbaum/mofchecker"],
    domainCueRe: /\b(?:gibbs|enthalp|entrop|van\s*'?\s*t\s+hoff|langmuir|freundlich|adsorption|bet\s+surface|pore\s+volume|supercapacitor|capacitance|impedance|nyquist|rsd|catalyst|electrochem|crystallograph|mof)\b/i,
  },
  {
    id: "field_eng_omics",
    discipline: "Civil/Mechanical/Energy Engineering & Omics Tables",
    subfields: ["Concrete mix w/b", "Carnot & solar PV bounds", "Mechanical safety factor & LCA", "DEG log2FC/FDR", "GWAS Z/p replay", "ORA fold enrichment"],
    detectors: [
      "eng_concrete_mix_closure",
      "eng_thermal_energy_bounds",
      "eng_mechanical_lca_closure",
      "omics_deg_fdr_closure",
      "omics_gwas_z_p_replay",
      "omics_ora_enrichment",
      "genomics_accessions",
    ],
    supportedFormats: ["PDF", "JATS XML", "YAML seqspec", "Barcode TSV"],
    calibrationId: "field_eng_omics",
    proofCoverage: "partial",
    peerSources: ["pachterlab/seqspec", "pachterlab/ffq", "pachterlab/qcbc"],
    domainCueRe: /\b(?:water[- ]?(?:to[- ]?)?(?:cement|binder)|carnot|solar\s+cell|fill\s+factor|safety\s+factor|life[- ]?cycle\s+assessment|log2\s*fc|gwas|deseq2|differential\s+expression|enrichment|gene\s+ontology)\b/i,
  },
  {
    id: "field_econometrics",
    discipline: "Econometrics, Causal Inference & Health Economics",
    subfields: ["2×2 DiD", "IV Wald & first-stage F", "OLS adjusted R² & VIF", "HHI & Palma inequality", "CEA/ICER", "Oaxaca-Blinder & Wagstaff"],
    detectors: [
      "econ_did_2x2_closure",
      "econ_iv_wald_closure",
      "econ_ols_fit_diagnostics",
      "econ_inequality_concentration",
      "econ_cea_icer_closure",
      "econ_oaxaca_decomposition",
    ],
    supportedFormats: ["PDF", "JATS XML", "DOCX", "TeX"],
    calibrationId: "field_econometrics",
    proofCoverage: "partial",
    peerSources: ["I4Replication/AI-Games", "dantebertuzzi/ElectionForensics.jl"],
    domainCueRe: /\b(?:difference[- ]?in[- ]?differences|did\b|2sls|instrumental\s+variable|first[- ]?stage|wald|vif\b|tolerance|herfindahl|hhi\b|palma|icer\b|qaly|oaxaca|wagstaff|econometric)\b/i,
  },
  {
    id: "field_pharma_id",
    discipline: "Pharmacology (PK/PD) & Infectious Disease",
    subfields: ["NCA PK (t1/2, λz, Vd, CL, AUC)", "PD Selectivity Index & FICI", "AMR MIC/MBC", "Vaccine efficacy", "Epidemic R0 & doubling time", "CFR & attack rate"],
    detectors: [
      "pharma_nca_pk",
      "pharma_pd_si_fic",
      "pharma_amr_mic_bounds",
      "id_vaccine_efficacy",
      "id_epidem_growth_r0",
      "id_cfr_attack_rate",
    ],
    supportedFormats: ["PDF", "JATS XML", "DOCX", "TeX"],
    calibrationId: "field_pharma_id",
    proofCoverage: "partial",
    peerSources: [],
    domainCueRe: /\b(?:pharmacokinet|half[- ]?life|auc0|lambda_?z|selectivity\s+index|fici|mic50|mic90|mbc|vaccine\s+efficacy|reproduction\s+number|doubling\s+time|case\s+fatality|attack\s+rate|antimicrobial)\b/i,
  },
  {
    id: "field_neuroscience",
    discipline: "Neuroscience & Neuroimaging",
    subfields: ["Signal Detection Theory (d'/c)", "DTI tensor (AD/RD/MD/FA)", "fMRI cluster & t-to-Z", "EEG spectral band ratios", "Connectome small-world σ", "Laterality & Weber psychophysics"],
    detectors: [
      "neuro_sdt_replay",
      "neuro_dti_tensor",
      "neuro_fmri_cluster",
      "neuro_eeg_spectral",
      "neuro_connectome_graph",
      "neuro_laterality_psychophysics",
    ],
    supportedFormats: ["PDF", "JATS XML", "DOCX", "TeX"],
    calibrationId: "field_neuroscience",
    proofCoverage: "partial",
    peerSources: ["bids-standard/bids-validator"],
    domainCueRe: /\b(?:fmri|mni\b|voxel|dti\b|fractional\s+anisotropy|mean\s+diffusivity|eeg|meg\b|connectome|small[- ]?world|signal\s+detection|d-?prime|laterality|weber\s+fraction|neuroimag|cortex)\b/i,
  },
  {
    id: "field_molbio_struct",
    discipline: "Molecular, Cell & Structural Biology",
    subfields: ["Enzyme kinetics & Cheng-Prusoff", "RT-qPCR ΔCt/2^(-ΔΔCt)", "Flow cytometry & cell cycle", "Crystallography / cryo-EM Table 1", "Viability/ELISA bounds", "Primer GC% & ICLAC cell lines"],
    detectors: [
      "molbio_enzyme_kinetics",
      "molbio_qpcr_fold_change",
      "molbio_cell_flow_partition",
      "molbio_struct_table1_closure",
      "molbio_viability_elisa_bounds",
      "molbio_reagent_cellline_check",
    ],
    supportedFormats: ["PDF", "JATS XML", "DOCX", "TeX"],
    calibrationId: "field_molbio_struct",
    proofCoverage: "partial",
    peerSources: [],
    domainCueRe: /\b(?:kcat|km\b|michaelis|cheng[- ]?prusoff|qpcr|rt[- ]?qpcr|ddct|annexin|flow\s+cytometr|g0\/g1|ramachandran|r_?free|r_?work|cryo[- ]?em|elisa|primer|oligo|cell\s+line|hela)\b/i,
  },
  {
    id: "field_physics_astro",
    discipline: "Physics, Astronomy & Photonics",
    subfields: ["Parallax & distance modulus", "Stefan-Boltzmann, transit & Kepler", "Photon energy & optics R+T+A", "Bragg & Scherrer XRD", "Reduced χ²/ν & branching ratios", "Quantum fidelity, CHSH & EQE/IQE"],
    detectors: [
      "phys_astro_distance_parallax",
      "phys_astro_stellar_exoplanet",
      "phys_optics_photonics",
      "phys_xrd_condensed",
      "phys_particle_fit_stats",
      "phys_quantum_bounds",
    ],
    supportedFormats: ["PDF", "JATS XML", "DOCX", "TeX"],
    calibrationId: "field_physics_astro",
    proofCoverage: "partial",
    peerSources: [],
    domainCueRe: /\b(?:parallax|parsec|distance\s+modulus|exoplanet|transit\s+depth|kepler|stefan[- ]?boltzmann|bandgap|photon|transmittance|reflectance|bragg|scherrer|xrd|branching\s+ratio|chsh|tsirelson|quantum\s+efficiency|fidelity)\b/i,
  },
  {
    id: "field_ee_cheme_sys",
    discipline: "Electrical, Chemical & Computer-Systems Engineering",
    subfields: ["AC power, dB & Shannon", "Li-ion battery Wh/kg & CE", "Reactor Y=X·S & exergy", "Dimensionless Re/Pe/Le", "Parallel speedup & Little's law", "LLM benchmark averages & pass@k"],
    detectors: [
      "eng_ee_power_rf",
      "eng_battery_storage",
      "eng_cheme_reactor_balance",
      "eng_cheme_dimensionless",
      "eng_sys_perf_scaling",
      "eng_llm_eval_benchmark",
    ],
    supportedFormats: ["PDF", "JATS XML", "DOCX", "TeX"],
    calibrationId: "field_ee_cheme_sys",
    proofCoverage: "partial",
    peerSources: [],
    domainCueRe: /\b(?:power\s+factor|inverter|shannon|coulombic|specific\s+energy|mah\/g|selectivity|conversion|exergy|reynolds|peclet|prandtl|speedup|little'?s\s+law|mmlu|gsm8k|humaneval|pass@\d+)\b/i,
  },
  {
    id: "field_bayesian_trials",
    discipline: "Bayesian Statistics & Clinical Trial / Metabolic Accounting",
    subfields: ["Bayes factor reciprocity & odds", "MCMC R-hat, MCSE & CrI", "WAIC/LOOIC/DIC", "Oncology RECIST & AE nesting", "CONSORT / PRISMA flow", "Friedewald LDL, MAP, AG & Atwater"],
    detectors: [
      "bayes_factor_odds",
      "bayes_mcmc_diagnostics",
      "bayes_ic_loo_waic",
      "trial_oncology_recist",
      "trial_consort_prisma",
      "clinical_physio_metabolic",
    ],
    supportedFormats: ["PDF", "JATS XML", "DOCX", "TeX"],
    calibrationId: "field_bayesian_trials",
    proofCoverage: "partial",
    peerSources: [],
    domainCueRe: /\b(?:bayes\s+factor|bf10|bf01|mcmc|r[- ]?hat|mcse|waic|looic|elpd|recist|orr\b|dcr\b|consort|prisma|friedewald|anion\s+gap|mean\s+arterial\s+pressure|atwater|macronutrient)\b/i,
  },
];

const ENTRY_BY_DETECTOR = new Map<AdvancedFinding["detector"], ScienceMapEntry>();
for (const entry of SCIENCE_MAP) {
  for (const det of entry.detectors) {
    ENTRY_BY_DETECTOR.set(det, entry);
  }
}

export function lookupScienceMapEntry(
  detector: AdvancedFinding["detector"],
): ScienceMapEntry | undefined {
  return ENTRY_BY_DETECTOR.get(detector);
}

export function buildCrossDomainGuardrails(
  text: string,
  findings: readonly AdvancedFinding[],
): ContextGuardrail[] {
  const guardrails: ContextGuardrail[] = [];
  const warnedDisciplines = new Set<string>();
  for (const f of findings) {
    const entry = ENTRY_BY_DETECTOR.get(f.detector);
    if (!entry || !entry.domainCueRe || warnedDisciplines.has(entry.id)) continue;
    if (!entry.domainCueRe.test(text)) {
      warnedDisciplines.add(entry.id);
      guardrails.push({
        id: `cross-domain-${entry.id}`,
        kind: "cross_domain_match",
        label: `Specialized ${entry.discipline} detector fired without typical domain cues`,
        snippet: f.excerpt.slice(0, 140),
        advice: `Detector "${f.detector}" belongs to ${entry.discipline}, but the scanned text did not contain standard discipline keywords. Verify column definitions and units before treating this as a contradiction.`,
      });
    }
  }
  return guardrails;
}

export interface ScienceMapSummaryRow {
  readonly id: string;
  readonly discipline: string;
  readonly subfields: readonly string[];
  readonly detectorCount: number;
  readonly supportedFormats: readonly string[];
  readonly proofCoverage: ProofCoverageLevel;
  readonly peerSources: readonly string[];
  readonly calibrationId: string;
  readonly calibrationStatus: string;
  readonly negativeControlsTested: number | null;
  readonly empiricalFpr: number | null;
  readonly fprUpper95Ci: number | null;
}

export function getScienceMapSummary(
  calibrations: readonly DetectorCalibration[],
): ScienceMapSummaryRow[] {
  const byId = new Map(calibrations.map((c) => [c.detectorId, c]));
  return SCIENCE_MAP.map((entry) => {
    const cal = byId.get(entry.calibrationId);
    return {
      id: entry.id,
      discipline: entry.discipline,
      subfields: entry.subfields,
      detectorCount: entry.detectors.length,
      supportedFormats: entry.supportedFormats,
      proofCoverage: entry.proofCoverage,
      peerSources: entry.peerSources,
      calibrationId: entry.calibrationId,
      calibrationStatus: cal?.status ?? "uncalibrated",
      negativeControlsTested: cal?.negativeControlsTested ?? null,
      empiricalFpr: cal?.empiricalFpr ?? null,
      fprUpper95Ci: cal?.fprUpper95Ci ?? null,
    };
  });
}
