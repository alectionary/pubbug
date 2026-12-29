
import {
  scanAnovaEta,
  scanAnovaOmega,
  scanCarlisleBaseline,
  scanMlMetrics,
  scanRegressionCi,
  scanSymmetricCiMidpoint,
  type AdvancedFinding,
} from "./advanced";
import { scanInlineStats } from "./inline-stats";
import { scanSemFitIndices } from "./sem-fit";
import { scanSemAdvanced } from "./sem-advanced";
import { scanClosureFeasibility } from "./closure";
import { scanPsychometrics } from "./psychometrics";
import { scanPsychometricsWave2 } from "./psychometrics-wave2";
import { scanPsychometricsWave3 } from "./psychometrics-wave3";
import { scanPsychometricsWave4 } from "./psychometrics-wave4";
import { scanPsychometricsWave5 } from "./psychometrics-wave5";
import { scanPsychometricsWave6 } from "./psychometrics-wave6";
import { scanPsychometricsWave7Revelle } from "./psychometrics-wave7-revelle";
import { scanPsychometricsWave8Preacher } from "./psychometrics-wave8-preacher";
import { scanPsychometricsWave9Reise } from "./psychometrics-wave9-reise";
import { scanPsychometricsWave10Borsboom } from "./psychometrics-wave10-borsboom";
import { scanPsychometricsWave11Thissen } from "./psychometrics-wave11-thissen";
import { scanPsychometricsWave12Enders } from "./psychometrics-wave12-enders";
import { scanPsychometricsWave13Icc } from "./psychometrics-wave13-icc";
import { scanPsychometricsWave14Effects } from "./psychometrics-wave14-effects";
import { scanPsychometricsWave15Mixture } from "./psychometrics-wave15-mixture";
import { scanPsychometricsWave16Corr } from "./psychometrics-wave16-corr";
import { scanIndustrialEngineering } from "./field-industrial-eng";
import { scanFieldSociology } from "./field-sociology";
import { scanFieldPersonalityPsych } from "./field-personality-psych";
import { scanFieldPsychometricsCapstone } from "./field-psychometrics-capstone";
import { scanFieldOrgPsych } from "./field-org-psych";
import { scanFieldClinicalEpi } from "./field-clinical-epi";
import { scanFieldMlBenchmarks } from "./field-ml-benchmarks";
import { scanFieldEcologyGenetics } from "./field-ecology-genetics";
import { scanFieldEarthEnv } from "./field-earth-env";
import { scanEarthBounds } from "./earth-bounds";
import { scanFieldChemistryMaterials } from "./field-chemistry-materials";
import { scanFieldEngOmics } from "./field-eng-omics";
import { scanFieldEconometrics } from "./field-econometrics";
import { scanFieldPharmaId } from "./field-pharma-id";
import { scanFieldNeuroscience } from "./field-neuroscience";
import { scanFieldMolbioStruct } from "./field-molbio-struct";
import { scanFieldPhysicsAstro } from "./field-physics-astro";
import { scanFieldEeChemeSys } from "./field-ee-cheme-sys";
import { scanFieldBayesianTrials } from "./field-bayesian-trials";
import { scanGenomicsAccessions } from "./genomics-qc";
import { scanPeerClosures } from "./peer-closures";

export interface RegisteredAdvancedScanner {
  readonly id: string;
  readonly scan: (text: string) => AdvancedFinding[];
  readonly cue?: RegExp;
}

export type IsolatedScannerRunner = <T>(
  name: string,
  fn: () => T,
  fallback: T,
) => T;

const ANY_DIGIT_RE = /\d/;

export const TEXT_ADVANCED_SCANNERS: readonly RegisteredAdvancedScanner[] = [
  {
    id: "ml_metrics",
    scan: scanMlMetrics,
    cue: /\b(?:sensitivity|specificity|recall|precision|accuracy|acc|f1(?:-score|\s*score)?|f-measure|tpr|tnr|ppv)\b/i,
  },
  { id: "anova_eta", scan: scanAnovaEta, cue: /(?:η|eta)/i },
  { id: "anova_omega", scan: scanAnovaOmega, cue: /(?:ω|omega)/i },
  {
    id: "regression_ci",
    scan: scanRegressionCi,
    cue: /\b(?:relative\s+risk|odds\s+ratio|hazard\s+ratio|risk\s+ratio|rate\s+ratio|a?or|a?hr|a?rr|irr)\b/i,
  },
  {
    id: "symmetric_ci_midpoint",
    scan: scanSymmetricCiMidpoint,
    cue: /(?:se\b|\bwald\b|\bnormal\b|\bsymmetric\b|\bci\b|\bconfidence\b)/i,
  },
  {
    id: "inline_stats",
    scan: scanInlineStats,
    cue: /(?:\bsd\s*=|χ|chi[-\u2010-\u2014 ]?square|chi2)/i,
  },
  {
    id: "carlisle_rct",
    scan: scanCarlisleBaseline,
    cue: /\bn\s*=/i,
  },
  {
    id: "sem_fit",
    scan: scanSemFitIndices,
    cue: /\b(?:sem|cfa|structural\s+equation|confirmatory\s+factor|path\s+analysis|path\s+model|lavaan|mplus|proc\s+calis|amos|lisrel|eqs|semopy|rmsea|cfi|tli|srmr|nnfi)\b/i,
  },
  {
    id: "sem_advanced",
    scan: scanSemAdvanced,
    cue: /\t|\b(?:harman|male|men|female|women)\b/i,
  },
  {
    id: "closure_feasibility",
    scan: scanClosureFeasibility,
    cue: /\t|\b(?:scale|likert|rating|response|integer|ranging|rated|scored|anchors?|vas|nrs|pain\s+scale)\b/i,
  },
  {
    id: "psychometrics",
    scan: scanPsychometrics,
    cue: /\b(?:i[- ]?cvi|s[- ]?cvi|cvr|content\s+validity\s+(?:index|ratio)|configural|standard\s+error\s+of\s+measurement|minimal\s+detectable\s+change|smallest\s+detectable\s+change|mdc\s*9[05]?|sdc\s*9[05]?|intraclass\s+correlation|test[- ]retest)\b|spearman[-–— ]?brown/i,
  },
  {
    id: "psychometrics_wave2",
    scan: scanPsychometricsWave2,
    cue: /(?:youden|r\s*[2²]|adjusted\s+r|adj\.?\s*r|\brasch\b|\bwinsteps\b|\bfacets\b|kappa|κ|\bkr-?20\b)/i,
  },
  {
    id: "psychometrics_wave3",
    scan: scanPsychometricsWave3,
    cue: /(?:mantel[\s-\u2010-\u2014]*haenszel|\bmh[\s-\u2010-\u2014]*d(?:if)?\b|Δ\s*mh|\bd[-\u2010-\u2014]dif\b|spearman[\s-\u2010-\u2014]*brown|\bbifactor\b|omega\s*hierarchical|ω\s*_?\s*h\b|disattenuat|attenuation|thorndike|range\s*restriction)/i,
  },
  {
    id: "psychometrics_wave4",
    scan: scanPsychometricsWave4,
    cue: /(?:generalizability\s*theory|\b[gd][-\u2010-\u2014]?study\b|\b(?:g|phi)[-\u2010-\u2014]?coefficient\b|dependability\s*coefficient|graded\s*response\s*model|\bgrm\b|\b[23]pl\b|item\s*response\s*theory|\birt\b|test\s*information|difficulty\s*index|discrimination\s*index|point[\s-\u2010-\u2014]*biserial|biserial\s*correlat|\b[tz][-\u2010-\u2014]?score\b|\bstandard\s*score\b|\biq\b)/i,
  },
  {
    id: "psychometrics_wave5",
    scan: scanPsychometricsWave5,
    cue: /(?:meta[\s-\u2010-\u2014]*analy|cochran|heterogeneity|\bi\s*²|\bi2\s*(?:\(\s*%\s*\)|=\s*\d)|prediction\s*interval|validity\s*generalization|bland[\s-\u2010-\u2014]*altman|limits?\s*of\s*agreement|\bloa\b|standardi[sz]ed\s*response\s*mean|\bicc\s*\(\s*[12]\s*\)|design\s*effect|\bdeff\b|multilevel|mokken|loevinger|scalability\s*coef|expected\s*influence|bridge\s*strength|network\s*analysis|qgraph|bootnet|eganet)/i,
  },
  {
    id: "psychometrics_wave6",
    scan: scanPsychometricsWave6,
    cue: /(?:moderated\s*mediation|conditional\s*indirect|simple\s*slopes?|process\s*macro|\bmodel\s*(?:1|7|8|14|15)\b|latent\s*growth|growth\s*curve|\blg(?:m|cm)\b|median\s*odds\s*ratio|\bmor\b|proportional\s*change\s*in\s*variance|\bpcv\b|variance\s*partition\s*coef|\bvpc\b|random\s*intercept\s*var|\baic\b)/i,
  },
  {
    id: "psychometrics_wave7_revelle",
    scan: scanPsychometricsWave7Revelle,
    cue: /\t|cronbach/i,
  },
  {
    id: "psychometrics_wave8_preacher",
    scan: scanPsychometricsWave8Preacher,
    cue: /(?:indirect|mediat|a\s*[×x*·]\s*b|\b(?:sobel|aroian|goodman)\b|johnson[\s\-\u2010\u2011–—]*neyman|\bllci\b|\bulci\b|conditional\s+effect)/i,
  },
  {
    id: "psychometrics_wave9_reise",
    scan: scanPsychometricsWave9Reise,
    cue: /(?:\b(?:puc|pcu|ecv|i[-\u2010-\u2014]?ecv|item[\s-\u2010-\u2014]*ecv|bifactor|hancock)\b|uncontaminated\s+correlations|explained\s+common\s+variance|construct\s+replicability|omega\s*hierarchical|ω\s*_?\s*h\b)/i,
  },
  {
    id: "psychometrics_wave10_borsboom",
    scan: scanPsychometricsWave10Borsboom,
    cue: /(?:\b(?:ebicglasso|glasso|bootnet|qgraph|network|gaussian\s+graphical\s+model|non[-\u2010-\u2014]?zero\s+edges?|possible\s+edges?|edge\s+weights?|weight\s+matrix|adjacency|partial\s+correlation|corstability|case[-\u2010-\u2014]?dropping)\b|\bbridge\s*(?:strength|expected\s*influence|ei|centrality)\b|\bcs[-\u2010-\u2014]?\s*coefficients?\b|\b(?:correlation|centrality)\s+stability\s+coefficients?\b|\bcs\s*\(\s*cor\s*=)/i,
  },
  {
    id: "psychometrics_wave11_thissen",
    scan: scanPsychometricsWave11Thissen,
    cue: /\b(?:mdisc|mdiff|mirt|irt|irtpro|item\s+response|graded\s+response|2pl|3pl|grm|gpcm|slope|discrimination|intercept|communality|factor\s+loading|f1|(?:marginal|empirical|conditional|irt)\s+reliab(?:ility)?|test\s+information|tif|dif|differential\s+item\s+functioning|lordif|zumbo|jodoin)\b/i,
  },
  {
    id: "psychometrics_wave12_enders",
    scan: scanPsychometricsWave12Enders,
    cue: /\b(?:multiple\s+imputation|imputations?|mianalyze|mi\s+estimate|rubin['’ʻ`]?s?\s+rules?|fraction\s+(?:of\s+)?missing\s+info(?:rmation)?|relative\s+(?:increase\s+in\s+variance|variance\s+increase)|within[-\u2010-\u2014 ]?imputation|between[-\u2010-\u2014 ]?imputation|fmi|riv|rvi|blimp|mice|little['’ʻ`]?s?\s+(?:(?:test\s+(?:of|for)\s+)?mcar|missing\s+completely\s+at\s+random|chi[-\u2010-\u2014 ]?square))\b/i,
  },
  {
    id: "psychometrics_wave13_icc",
    scan: scanPsychometricsWave13Icc,
    cue: /(?:\b(?:intraclass\s+correlation|icc|kappa|po)\b|κ)/i,
  },
  {
    id: "psychometrics_wave14_effects",
    scan: scanPsychometricsWave14Effects,
    cue: /\t|\b(?:cohen|hedges?|eta[-\u2010-\u2014 ]?squared|omega[-\u2010-\u2014 ]?squared)\b|[ηω]|\b[tr]\s*\(|f\s*(?:²|2|\^2)\s*=/i,
  },
  {
    id: "psychometrics_wave15_mixture",
    scan: scanPsychometricsWave15Mixture,
    cue: /\b(?:latent\s+class|latent\s+profile|lca|lpa|lcga|gbtm|gmm|growth\s+mixture|group[-\u2010-\u2014 ]?based\s+trajectory|mixture\s+model|avepp|average\s+posterior|odds\s+of\s+correct\s+classification|latent\s+transition|lta|mplus|proc\s+traj|tidylpa|polca|lcmm|flexmix)\b|\bclassification\s+probabilit/i,
  },
  {
    id: "psychometrics_wave16_corr",
    scan: scanPsychometricsWave16Corr,
    cue: /(?:\t|fisher|steiger|meng|hotelling|williams|dependent[-\u2010-\u2014 ]correlations?|overlapping[-\u2010-\u2014 ]correlations?|cocor|\b(?:r|rho)\s*(?:\(\s*\d{1,5}\s*\))?\s*=|ρ\s*(?:\(\s*\d{1,5}\s*\))?\s*=)/i,
  },
  {
    id: "field_industrial_eng",
    scan: scanIndustrialEngineering,
    cue: /\b(?:process\s+capability|capability\s+ind(?:ex|ices)|six\s+sigma|cpk|ppk|cpm|cpu|cpl|usl|lsl|specification\s+limits?|statistical\s+process\s+control|spc|dpmo|response\s+surface|box[-\u2010-\u2014 ]?behnken|central\s+composite|ccd|bbd|rsm|design[-\u2010-\u2014 ]?expert|minitab|lack\s+of\s+fit|pure\s+error|taguchi|orthogonal\s+array|signal[-\u2010-\u2014 ]?to[-\u2010-\u2014 ]?noise|s\/n\s+ratio|factorial\s+design|fractional\s+factorial|plackett[-\u2010-\u2014 ]?burman|doehlert|d[-\u2010-\u2014 ]?optimal|mtbf|mttf|mttr|mean\s+time\s+between\s+failures?|mean\s+time\s+to\s+(?:repair|failure)|inherent\s+availability|steady[-\u2010-\u2014 ]?state\s+availability|reliability\s+engineering|series\s+system\s+reliability|parallel\s+system\s+reliability|failure\s+rate|data\s+envelopment\s+analysis|dea|ccr|bcc|scale\s+efficiency|technical\s+efficiency|vrs|crs|charnes|banker|dmu|decision[-\u2010-\u2014 ]?making\s+unit|malmquist|tfpch|effch|techch|pech|sech|total\s+factor\s+productivity\s+change|deap|overall\s+equipment\s+effectiveness|oee)\b/i,
  },
  {
    id: "field_sociology",
    scan: scanFieldSociology,
    cue: /\t|\b(?:gini|dissimilarity|atkinson|theil|concentration|sigma_?u)\b|σ[_\s]?[uᵤ]/i,
  },
  {
    id: "field_personality_psych",
    scan: scanFieldPersonalityPsych,
    cue: /\t/,
  },
  {
    id: "field_psychometrics_capstone",
    scan: scanFieldPsychometricsCapstone,
    cue: /\t|\bH\s*(?:\^?\s*T|_T)\s*(?:=|was|of)/i,
  },
  {
    id: "field_org_psych",
    scan: scanFieldOrgPsych,
    cue: /\t|\b(?:r_?wg|a_?wg|ad[_\s]md?|(?:in)?direct\s+effect|total\s+effect)\b/i,
  },
  {
    id: "field_clinical_epi",
    scan: scanFieldClinicalEpi,
    cue: /\t|\b(?:arr|ard|nnt[bh]?|nnh|absolute\s+risk|number\s+needed|brier|subgroup\s+differences|limits?\s*of\s*agreement|loa)\b/i,
  },
  {
    id: "field_ml_benchmarks",
    scan: scanFieldMlBenchmarks,
    cue: /\t|\b(?:dice|dsc|iou|jaccard|rmse|mae|mse)\b/i,
  },
  {
    id: "field_ecology_genetics",
    scan: scanFieldEcologyGenetics,
    cue: /\b(?:shannon|pielou|chao\s*1|simpson|evenness|richness|alpha[-\u2010-\u2014 ]?diversity|hill\s+number|otus?|asvs?|biodiversity|species\s+diversity|margalef|ace|sobs|observed\s+(?:species|otus|asvs|features)|baselga|betapart|s[øo]rensen|jaccard|bray[-\u2010-\u2014 ]?curtis|nestedness[-\u2010-\u2014 ]?resultant|turnover\s+and\s+nestedness|beta[-\u2010-\u2014 ]?diversity|heterozygosity|f_?is|f_?st|f_?it|inbreeding\s+coefficient|microsatellite|ssr\s+loc(?:us|i)|polymorphic\s+information\s+content|pic|wright['’]?s?\s+f|weir|cockerham|nei['’]?s?\s+(?:gene\s+diversity|gst|g_?st)|genalex|fstat|arlequin|genepop|hierfstat|hardy[-\u2010-\u2014 ]?weinberg|hwe|genotype\s+(?:frequencies?|counts?|distributions?)|minor\s+allele|maf|homozygote|heterozygote|snp|polymorphism|rs\d{3,}|amova|analysis\s+of\s+molecular\s+variance|variance\s+components?|percentage\s+of\s+variation|fixation\s+index|phist|phi_?st|heritability|narrow[-\u2010-\u2014 ]?sense|broad[-\u2010-\u2014 ]?sense|genetic\s+variance|additive\s+variance|phenotypic\s+variance|breeder['’]?s?\s+equation|selection\s+differential|response\s+to\s+selection|h\s*2|permanova|adonis2?|sumofsqs|sumsofsqs|f\.model|surface\s+area|biovolume|cell\s+volume)\b|\ballele\s+frequenc|\bh²|[βφϕ]/i,
  },
  {
    id: "field_earth_env",
    scan: scanFieldEarthEnv,
    cue: /\t|\b(?:nash[-\u2010-\u2014 ]?sutcliffe|kling[-\u2010-\u2014 ]?gupta|kge|swat|hec[-\u2010-\u2014 ]?hms|hydrolog\w*|watershed|catchment|streamflow|runoff|discharge|baseflow|evapotranspiration|moriasi|pbias|rsr|hydrograph|geoaccumulation|i[\s_-\u2010-\u2014]?geo|contamination\s+factor|pollution\s+load\s+index|pli|hakanson|håkanson|ecological\s+risk|heavy\s+metal|trace\s+metal|trace\s+element|sediment|topsoil|soil\s+pollution|m[uü]ller|tomlinson|hazard\s+quotient|hazard\s+index|carcinogenic\s+risk|non[-\u2010-\u2014 ]?carcinogenic|hq|hi|tcr|ilcr|us\s*epa|reference\s+dose|rfd|slope\s+factor|exposure\s+pathway|dermal|ingestion|inhalation|moran['’]?s?\s*(?:index|i))\b/i,
  },
  {
    id: "earth_bounds",
    scan: scanEarthBounds,
    cue: /\b(?:nse|nmb|nme|nash[-\u2010-\u2014 ]?sutcliffe|normali[sz]ed\s+mean\s+(?:bias|error))\b/i,
  },
  {
    id: "field_chemistry_materials",
    scan: scanFieldChemistryMaterials,
    cue: /\t|\b(?:removal\s+(?:efficiency|rate|percentage)|adsorption\s+efficiency|degradation\s+efficiency|faradaic|fe|coulombic|ce|yield|conversion\s+rate|selectivity|ph|lod|limit\s+of\s+detection)\b/i,
  },
  {
    id: "field_eng_omics",
    scan: scanFieldEngOmics,
    cue: /\t/,
  },
  {
    id: "field_econometrics",
    scan: scanFieldEconometrics,
    cue: /\t|durbin[-\u2010-\u2014 ]?watson/i,
  },
  {
    id: "field_pharma_id",
    scan: scanFieldPharmaId,
    cue: /\t|\b(?:vaccine\s+eff(?:icacy|ectiveness)|ve|growth\s+rate|basic\s+reproduc(?:tion|tive)\s+number|effective\s+reproduc(?:tion|tive)\s+number|r\s*_?\s*[0te])\b|\br\s*_?\s*₀/i,
  },
  {
    id: "field_neuroscience",
    scan: scanFieldNeuroscience,
    cue: /\t|\bdf\s*=/i,
  },
  {
    id: "field_molbio_struct",
    scan: scanFieldMolbioStruct,
    cue: /\t|(?:Δ|∆){1,2}ct|2[-−^]\s*(?:Δ|∆){2}|\b(?:kcat|k_cat|k\s*cat|km|k_m|michaelis|cheng[-\u2010-\u2014 ]?prusoff|ic50|ic\s*50|ki|k_i|kd|k_d|catalytic\s+efficiency|binding\s+(?:free\s+)?energy|dissociation\s+constant|qpcr|rt[-\u2010-\u2014 ]?qpcr|rt[-\u2010-\u2014 ]?pcr|ct|cq|ddct|livak|schmittgen|fold[-\u2010-\u2014 ]?change|housekeeping|apoptos\w*|apoptotic|annexin|flow\s+cytometr\w*|facs|cell[-\u2010-\u2014 ]?cycle|g0\s*\/\s*g1|g2\s*\/\s*m|sub[-\u2010-\u2014]?g1|necrot\w*|necros\w*|singlets?|gating|cd45|cd3|r\s*[-\u2010-\u2014_]?\s*(?:work|free|cryst|merge|sym|meas|pim)|ramachandran|data\s+collection|refinement|crystallograph\w*|cryo[-\u2010-\u2014 ]?em|pdb\s*id|space\s+group|viabilit\w*|cytotox\w*|mortalit\w*|cell\s+death|h?a?emolys\w*|lysis|inhibit\w*|elisa|spike\w*|recovery|mtt|cck[-\u2010-\u2014]?8|ldh|trypan|hep[-\u2010-\u2014]?2|kb|wish|chang\s+liver|int[-\u2010-\u2014 ]?407|intestine[-\u2010-\u2014 ]?407|mda[-\u2010-\u2014]?mb[-\u2010-\u2014]?435s?|ecv[-\u2010-\u2014]?304|l[-\u2010-\u2014]?02|lo2|hl[-\u2010-\u2014]?7702|bel[-\u2010-\u2014]?7402|smmc[-\u2010-\u2014]?7721|bgc[-\u2010-\u2014]?823|mgc[-\u2010-\u2014]?803|sgc[-\u2010-\u2014]?7901)\b/i,
  },
  {
    id: "field_physics_astro",
    scan: scanFieldPhysicsAstro,
    cue: /\t|\d\s*(?:nm|μm|µm|um|mev|kev|ev)\b|\d\s*cm\s*(?:\^?-1|⁻¹)|\b(?:lambda|wavelength|x[-\u2010-\u2014]?ray|xrd|bragg|scherrer|crystallite\s+size|d[-\u2010-\u2014]?spacing|interplanar|2theta|fwhm|chsh|bell|tsirelson|qubit|qutrit|qudit|quantum)\b|[λθ]|χ[²2]|chi[²2]|cu\s*[-\u2010-\u2014 ]?k\s*[αa]|mo\s*[-\u2010-\u2014 ]?k\s*[αa]/i,
  },
  {
    id: "field_ee_cheme_sys",
    scan: scanFieldEeChemeSys,
    cue: /\b(?:power\s+factor|apparent\s+power|reactive\s+power|active\s+power|real\s+power|kva|kvar|mva|mvar|inverter|converter|rectifier|transformer|amplifier|pae|antenna|wireless\s+power|db|snr|sinr|awgn|shannon|channel\s+capacity|spectral\s+efficiency|bandwidth|mhz|ghz|buck|boost|microgrid|ac\s+power|batter(?:y|ies)|lithium|li[-\u2010-\u2014]?ion|sodium[-\u2010-\u2014]?ion|na[-\u2010-\u2014]?ion|zinc[-\u2010-\u2014]?ion|zn[-\u2010-\u2014]?ion|cathode|anode|electrolyte|coulombic\s+efficiency|specific\s+capacity|mah\s*\/?\s*g|wh\s*\/?\s*kg|capacity\s+retention|round[-\u2010-\u2014 ]?trip|flow\s+battery|vanadium|energy\s+storage|pouch\s+cell|coin\s+cell|full[-\u2010-\u2014 ]?cell|half[-\u2010-\u2014 ]?cell|bess|conversion|selectivity|yield|reactor|catalyst|catalytic|syngas|biogas|flue\s+gas|mass\s+fraction|mole\s+fraction|heat\s+exchanger|effectiveness|ntu|exergy|exergetic|second[-\u2010-\u2014 ]?law|distillation|pyrolysis|gasification|reforming|feed\s+composition|product\s+composition|reynolds|p[eé]clet|prandtl|schmidt|lewis\s+number|nusselt|sherwood|kinematic\s+viscosity|dynamic\s+viscosity|laminar|turbulent|pipe\s+flow|boundary\s+layer|heat\s+transfer|mass\s+transfer|convective\s+heat|speedup|speed[-\u2010-\u2014]?up|parallel\s+efficiency|strong\s+scaling|weak\s+scaling|cores?|processors?|threads?|gpus?|mpi|openmp|cuda|compression\s+ratio|space\s+savings?|space\s+reduction|size\s+reduction|little['’]?s\s+law|throughput|latency|concurrency|in[-\u2010-\u2014]?flight|wip|queue\s+length|qps|rps|tps|req\s*\/\s*s|ops\s*\/\s*s|mmlu|gsm8k|humaneval|mbpp|bbh|arc[-\u2010-\u2014]?[ce]|hellaswag|winogrande|truthfulqa|gpqa|ifeval|boolq|piqa|triviaqa|agieval|c[-\u2010-\u2014]?eval|cmmlu|livecodebench|aime|mgsm|squad|superglue|glue|mmmu|mathvista|docvqa|chartqa|textvqa|vqav2|swe[-\u2010-\u2014]?bench|simpleqa|pass@\d+|bleu|rouge|exact\s+match|language\s+model|llm|benchmark)\b|\b(?:mol|wt|vol)\.?\s*%/i,
  },
  {
    id: "field_bayesian_trials",
    scan: scanFieldBayesianTrials,
    cue: /\t|\b(?:prior\s+odds?|posterior|r\s*[-\u2010-\u2014_ ]?hat|psrf|gelman[-\u2010-\u2014 ]?rubin|elpd|loo[-\u2010-\u2014 ]?ic|waic|d\s*_?\s*bar|deviance|pfs|progression[-\u2010-\u2014 ]?free|orr|objective\s+response|overall\s+response|assessed\s+for\s+eligibility|randomi[sz]ed|randomly\s+(?:assigned|allocated)|allocated\s+to|assigned\s+to|identified\s+(?:through|from|via)|screened|sbp|systolic\s+blood\s+pressure|sodium|height)\b|\b(?:bf\s*_?\s*(?:10|₁₀|01|₀₁)|p\s*\(\s*[mh]|na\+?)|r̂|d̄/i,
  },
  {
    id: "genomics_accessions",
    scan: scanGenomicsAccessions,
    cue: /\b(?:(?:srr|err|drr|srp|erp|drp|srx|erx|drx|srs|ers|drs|crs|crx|gse|gsm|gpl|prjna|prjeb|prjdb|samn|samd|samea|sameg|encsr|encbs|encdo)(?:[\dx?]|tbd|nnn)|e-(?:mtab|geod)-)|\b(?:geo|sra|ena|ddbj|encode|bioproject|biosample|accessions?|deposited)\b/i,
  },
  {
    id: "peer_closures",
    scan: scanPeerClosures,
    cue: /\t|\||\b(?:wilcoxon|exclu\w*|remov\w*|missing|incomplete|cram[eé]r|phi)\b|φ|χ\s*[²2]|chi[-\s]?square/i,
  },
];

export function runRegisteredAdvancedScanners(
  text: string,
  runIsolated?: IsolatedScannerRunner,
): AdvancedFinding[] {
  if (!text || !ANY_DIGIT_RE.test(text)) return [];
  const findings: AdvancedFinding[] = [];
  for (const scanner of TEXT_ADVANCED_SCANNERS) {
    if (scanner.cue && !scanner.cue.test(text)) continue;
    const hits = runIsolated
      ? runIsolated(scanner.id, () => scanner.scan(text), [])
      : (() => {
          try {
            return scanner.scan(text);
          } catch {
            return [];
          }
        })();
    for (const h of hits) {
      findings.push(h);
    }
  }
  return findings;
}
