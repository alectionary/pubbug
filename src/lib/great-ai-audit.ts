import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { paperLink } from "./community-meta";
import { readFallbackDataText } from "./data-file";
import { replays as blacklightReplays } from "./domain/blacklight";
import { scanTotals, snapshot as snapshotUrl } from "./external-reports";
import type {
  AuditArtifact,
  ConsensusPaper,
  GreatAiAuditData,
  JournalSummary,
  LedgerOverview,
  RecheckDossier,
  RecheckOutcomeKind,
  ScreeningFunnel,
  SeedControlCase,
  ShoulderCorrelationRow,
  SourcePairOverlap,
  SourceSummary,
  TopicSummary,
  YearBucket,
} from "./great-ai-audit-types";
import { STATIC_CASES } from "./ledger";
import { rechecks as coreRechecks } from "./rechecks";
import { searchReports } from "./report-search";
import { getProcessSingleton } from "./process-cache";
import { reportSnapshot } from "./report-snapshot";

type RecheckMeta = {
  domain: string;
  outcomeKind: RecheckOutcomeKind;
  reportedLabel: string;
  reportedValue: string;
  calculatedLabel: string;
  calculatedValue: string;
  summary: string;
  openQuestion: string;
  scriptUrl?: string;
  csvUrl?: string;
  featured?: boolean;
  anchorId?: string;
  fallbackJournal?: string;
  fallbackYear?: number;
};

type WorkbookObservationFileEntry = {
  doi: string;
  pmcid?: string;
  journal?: string;
  year?: number;
  title?: string;
  notes: {
    location?: string;
    text: string;
    detail?: string;
    calculation?: string;
    context?: string;
    reports?: { label: string; url: string }[];
  }[];
};

const OUTCOME_LABELS: Record<RecheckOutcomeKind, string> = {
  rng: "Generator reproduced",
  mismatch: "Table or math gap",
  both: "Generator + table gap",
  nuanced: "Mixed result",
};

const TOPIC_BLURBS: Record<string, string> = {
  images: "Overlap, reuse, or edited panels reported in figures.",
  numbers: "Percentages, p-values, effect sizes, and table arithmetic.",
  repeated: "Copied rows, columns, or duplicate values in tables and sheets.",
  rng: "Columns matching scaled or shifted pseudorandom number sequences.",
  records: "Data deposits, metadata mismatches, and retracted references.",
  materials: "Misidentified cell lines or reagent target mismatches.",
  other: "Reports without a finer issue category in the source list.",
};

const JOURNAL_OPEN_DATA_NOTES: Record<string, string> = {
  "Nature Communications":
    "Open-access journal with mandatory source-data spreadsheets for figures, making it highly parseable by automated scanners.",
  "PLOS ONE":
    "High-volume open-access journal with full XML and public supporting datasets indexed in PubMed Central.",
  "Scientific Reports":
    "High-volume open-access journal with downloadable XML and supplementary tables in PMC.",
  eLife:
    "Open-access life-sciences journal requiring source-data files linked directly to figure panels.",
  Nature:
    "Requires source-data workbooks for many experimental figures, exposing numerical supplements to automated screens.",
  Oncotarget:
    "Open-access cancer journal heavily represented in historical image-overlap and figure-reuse datasets.",
  "Cell Death & Disease":
    "Open-access Springer Nature journal with public PMC full text and figure panels.",
  "Communications Biology":
    "Open-access Nature Portfolio journal depositing figure source workbooks alongside PMC XML.",
  "PLOS Biology":
    "Open-access journal requiring underlying numerical data for figures and tables.",
  "Frontiers in Oncology":
    "Open-access journal with public PMC full text and supplementary workbooks.",
  "Science Advances":
    "Open-access AAAS journal with public PMC full text and downloadable supplementary spreadsheets.",
};

const SOURCE_FOCUS: Record<string, string> = {
  "Promontory Labs":
    "Image reuse, repeated table and spreadsheet values, and data deposit checks.",
  "Audit Science":
    "Calculation and reporting checks, repeated data, image overlap, statistics, and RNG.",
  "Metascience Observatory":
    "Generator sequences, image overlaps, and spreadsheet checks with review status.",
  Blacklight:
    "Seeded random number generator sequences in supplementary workbooks.",
  "Casey Handmer · Physics":
    "Physics paper reviews from Evidence Guide.",
  "Casey Handmer · ScienceAudit":
    "Cross-field paper reviews from Evidence Guide.",
  "Xingyu Zhang · SciAudit":
    "Automated paper audits from Evidence Guide.",
  "Audit Academia · review":
    "Structured paper reviews from Evidence Guide.",
  "Sean Westwood · author corrections":
    "Documented author-reviewed paper checks and correction records.",
  "Audit Academia · recomputation":
    "Numerical recomputations from Evidence Guide.",
  "X discussion":
    "Selected public X threads pointing to specific columns or figure panels.",
};

const SHOULDER_COLUMN_LABELS: Record<string, string> = {
  SRET_Seconds: "SRET seconds",
  CKCUEST_Touches: "CKCUEST touches",
  ASES_Score: "ASES score",
  DASH_Score: "DASH score",
  Pain_Intensity_NRS: "Pain NRS",
  Dyskinesis: "Dyskinesis",
};

const CORE_RECHECK_META: Record<string, RecheckMeta> = {
  wood: {
    domain: "Wood strength",
    outcomeKind: "rng",
    reportedLabel: "Workbook Fig. 6",
    reportedValue: "80 values",
    calculatedLabel: "Seed 834 (40 draws)",
    calculatedValue: "80 / 80 match",
    summary:
      "Twenty normal draws from NumPy seed 834 scale to columns G, H, and I in identical rank order. The next 20 reproduce column B to eight decimal places. Rotating by one row leaves 0 matches.",
    openQuestion:
      "Which testing-machine force records map to the Figure 6 spreadsheet rows?",
    scriptUrl: "/recheck-reports.py",
    featured: true,
    anchorId: "wood",
  },
  flies: {
    domain: "Fruit flies",
    outcomeKind: "nuanced",
    reportedLabel: "Repeated block",
    reportedValue: "12 rows twice",
    calculatedLabel: "Median without copy",
    calculatedValue: "102.033597 (same)",
    summary:
      "Cells B18:B29 repeat verbatim in B30:B41 among 47 fasted control readings, while the other seven groups have no repeats. Removing one copy leaves the plotted median unchanged at 102.033597.",
    openQuestion:
      "Which rows map to individual cells and which file entered the statistical test?",
    scriptUrl: "/recheck-reports.py",
    featured: true,
    anchorId: "flies",
  },
  engineering: {
    domain: "Engineering survey",
    outcomeKind: "both",
    reportedLabel: "Table 3 mean",
    reportedValue: "4.17",
    calculatedLabel: "File first 4 items",
    calculatedValue: "3.64 (max 3.712)",
    summary:
      "NumPy seed 42 reproduces all 1,538 student grades and 4,056 survey answers (nearby seeds 40–44 match 9–18 grades). Separately, the first four survey items average 3.64 and no single item exceeds 3.712, below Table 3's 4.17.",
    openQuestion:
      "What respondent weights, recoding, or separate export produced the Table 3 averages?",
    scriptUrl: "/recheck-reports.py",
    featured: true,
    anchorId: "engineering",
    fallbackJournal: "Scientific Reports",
    fallbackYear: 2026,
  },
  shoulder: {
    domain: "Shoulder surgery",
    outcomeKind: "both",
    reportedLabel: "Fig. 1 correlations",
    reportedValue: "15 pairs",
    calculatedLabel: "Raw workbook matches",
    calculatedValue: "0 / 15 match",
    summary:
      "All 110 BMI values match NumPy seed 42. None of the 15 Figure 1 correlations match the raw workbook (ASES vs DASH is −0.31 in the file vs −0.78 printed). Table 2 weighted means and Table 4 power (83.3% vs 92%) also diverge.",
    openQuestion:
      "Which analysis file, group totals, and power settings produced Figure 1 and Tables 1–4?",
    scriptUrl: "/recheck-shoulder.py",
    csvUrl: "/shoulder-correlations.csv",
  },
  cardiomyopathy: {
    domain: "Heart failure",
    outcomeKind: "mismatch",
    reportedLabel: "Table 2 vs Table S3",
    reportedValue: "96 pairs",
    calculatedLabel: "Exact 3-decimal match",
    calculatedValue: "1 / 96 match",
    summary:
      "Across 96 comparable protein-clinical correlations, Table 2 and Table S3 agree on sign, yet only one pair (CCL15 vs CRP) agrees to three decimals. SPP1 vs LDL shifts from 0.499 to 0.764, and none cross the 0.3 cutoff.",
    openQuestion:
      "Did Table 2 and Table S3 use different participant subsets, transformations, or analysis versions?",
    scriptUrl: "/recheck-eight.py",
    csvUrl: "/cardiomyopathy-correlations.csv",
  },
  bmi: {
    domain: "Diabetes BMI",
    outcomeKind: "mismatch",
    reportedLabel: "Table 1 BMI SD",
    reportedValue: "2.8",
    calculatedLabel: "Max for [18, 24]",
    calculatedValue: "≤ 1.61",
    summary:
      "Thirty participants bounded within BMI 18–24 with a mean of 23.6 (down to 23.55 before rounding) cannot have a sample SD above 1.607. Table 1 prints 2.8.",
    openQuestion:
      "Do the eligibility range and Table 1 summary describe measurements from different occasions?",
    scriptUrl: "/recheck-eight.py",
  },
  "vitamin-d": {
    domain: "Vitamin D genetics",
    outcomeKind: "mismatch",
    reportedLabel: "Table 4 carriers",
    reportedValue: "167 / 250",
    calculatedLabel: "Table 3 genotype sum",
    calculatedValue: "176 / 250",
    summary:
      "Table 3 rs7975232 genotypes (57 + 25 + 84 + 10) give 176 A-allele carriers and 74 non-carriers. Table 4 splits the same 250 people into 167 and 83, and printed allele percentages also diverge.",
    openQuestion:
      "Which genotype grouping underlies the statistical comparisons in Table 4?",
    scriptUrl: "/recheck-eight.py",
  },
  gait: {
    domain: "Dual-task gait",
    outcomeKind: "mismatch",
    reportedLabel: "Table 7 Cohen's d",
    reportedValue: "0.86",
    calculatedLabel: "From printed means/SD",
    calculatedValue: "1.60 (1.58–1.63)",
    summary:
      "Means of 73.4% (SD 8.9) and 85.7% (SD 6.2) with 45 per arm give a pooled SD of 7.67 and |d| = 1.60 (1.58–1.63 allowing rounding). Table 7 prints 0.86, and 40 per arm gives about 60% power at d = 0.5.",
    openQuestion:
      "What raw task scores and denominator produced the reported Cohen's d of 0.86?",
    scriptUrl: "/recheck-eight.py",
  },
  baijiu: {
    domain: "Baijiu chemistry",
    outcomeKind: "mismatch",
    reportedLabel: "Stated blend age",
    reportedValue: "10 years",
    calculatedLabel: "50/50 weighted average",
    calculatedValue: "7.5 years",
    summary:
      "Section 2.1 calls an equal-volume blend of 5-year and 10-year liquor 10 years old by weighted average. The weighted average is 7.5 years (and the 5-year recipe averages 3.7 years). Equation 2 concavity caps equivalent age at the weighted mean.",
    openQuestion:
      "Were the age labels target categories, and what blending records and rate entered Equation 2?",
    scriptUrl: "/recheck-eight.py",
  },
  cervical: {
    domain: "Arthritis neck sense",
    outcomeKind: "mismatch",
    reportedLabel: "Sample plan total",
    reportedValue: "84 (82/group)",
    calculatedLabel: "Two-sided 80% power",
    calculatedValue: "200 (100/group)",
    summary:
      "The sample-size paragraph cites 82 participants per group and a total of 84, whereas Table 1 lists 164 (82 per group). At d = 0.4 and two-sided alpha = 0.05, 82 per arm gives 72.1% power (one-sided gives 81.7%; two-sided 80% requires 100 per arm).",
    openQuestion:
      "Does the original G*Power output show a one-sided test or different design settings?",
    scriptUrl: "/recheck-eight.py",
  },
  acl: {
    domain: "ACL surgery",
    outcomeKind: "mismatch",
    reportedLabel: "Planned sample / p",
    reportedValue: "72 / p = 0.003",
    calculatedLabel: "80% power / Pearson p",
    calculatedValue: "90 / p = 0.000022",
    summary:
      "A two-sided test at d = 0.60 and 80% power requires 90 participants (72 gives 70.9%, while the enrolled 86 gives 78.5%). In Table 4, r = 0.44 across 86 pairs gives two-sided Pearson p = 0.000022 versus 0.003 printed.",
    openQuestion:
      "What G*Power settings, complete pair count, or p-value adjustments were used for Table 4?",
    scriptUrl: "/recheck-eight.py",
  },
  colorectal: {
    domain: "Colorectal cancer",
    outcomeKind: "mismatch",
    reportedLabel: "Table 2 smokers",
    reportedValue: "112 early / 92 adv.",
    calculatedLabel: "All subset sums",
    calculatedValue: "0 combinations fit",
    summary:
      "Across 245 early-stage rows (62 Yes, 64 Occasionally, 70 Unclear, 49 No) and 174 advanced rows (44, 47, 42, 41), no union of whole categories sums to 112 or 92. The same holds for the workbook symptom categories.",
    openQuestion:
      "How were individual uncertain or anonymized records mapped from the released sheet to Table 2?",
    scriptUrl: "/recheck-eight.py",
  },
  physiotherapy: {
    domain: "Physiotherapy survey",
    outcomeKind: "both",
    reportedLabel: "A2:G385 / Table 2",
    reportedValue: "2,688 cells / N = 261",
    calculatedLabel: "Seed 0 / implied N",
    calculatedValue: "2,688 match / N = 262–264",
    summary:
      "NumPy seed 0 with Table 1 means, SDs, and a floor at age 65 reproduces all 2,688 values in A2:G385 within 10⁻¹² (1-row rotation matches only 4 floored ages). Separately, Table 2 balance percentages imply denominators of 264 and 262 against N = 261.",
    openQuestion:
      "Was the workbook an illustration or analysis input, and what were the eligible denominators in Table 2?",
    scriptUrl: "/recheck-reports.py",
  },
  music: {
    domain: "Music therapy",
    outcomeKind: "both",
    reportedLabel: "20 / 45 children",
    reportedValue: "4.44%",
    calculatedLabel: "Exact ratio / seed 0",
    calculatedValue: "44.44% / 31 of 32 r ≥ 0.88",
    summary:
      "In 31 of 32 column comparisons across Data Sheets 1 and 3, scores correlate at r ≥ 0.88 with NumPy seed 0 normal draws (1-row shift drops all |r| below 0.16). Separately, Table 1 prints 4.44% for 20 of 45 children (44.44%) and 93.5% for 45 of 48 (93.75%).",
    openQuestion:
      "Could the original scoring sheets and export order clarify the seed-0 correlations and percentage typos?",
    scriptUrl: "/recheck-reports.py",
  },
};

const BLACKLIGHT_META: Record<string, RecheckMeta> = {
  PMC13166171: {
    domain: "Rice straw FTIR",
    outcomeKind: "nuanced",
    reportedLabel: "Checked FTIR cells",
    reportedValue: "59,744 values",
    calculatedLabel: "Seed 42 (11 misses)",
    calculatedValue: "59,733 / 59,744",
    summary:
      "Subtracting reading 1 from readings 2 and 3 repeats the same NumPy seed 42 (SD 0.5) sequence across days 0, 3, 6, and 9, matching 59,733 of 59,744 checked cells with 11 misses (8 reading-3 endpoints and 3 day-3 rows). A 1-draw shift leaves 0 matches.",
    openQuestion:
      "Do instrument exports show three separate readings for each day, and how were the endpoints handled?",
    scriptUrl: "/replay-blacklight.py",
  },
  PMC10850548: {
    domain: "Conductance maps",
    outcomeKind: "rng",
    reportedLabel: "Fig. 4 experimental",
    reportedValue: "1,248 values",
    calculatedLabel: "MATLAB default stream",
    calculatedValue: "1,248 / 1,248",
    summary:
      "Rebuilding MATLAB's default uniform stream from zero-based draws 13,012 and 13,876 matches all 864 entries on one Figure 4 sheet and 384 on the other within 5 × 10⁻⁶, while shifting by 1 draw drops matches to 0.",
    openQuestion:
      "Which files preserve the device readouts, and which show a simulation of programming error?",
    scriptUrl: "/replay-blacklight.py",
  },
  PMC12185761: {
    domain: "Tissue imaging",
    outcomeKind: "rng",
    reportedLabel: "Data S8 features",
    reportedValue: "400 selected cells",
    calculatedLabel: "Normal stream (±0.69925)",
    calculatedValue: "400 / 400 match",
    summary:
      "Across 25 of 67 patients and 16 features in Supplementary Data S8, a Python normal stream from draw 19,921 offset by ±0.69925 matches all 400 checked values within 10⁻¹² (three features share one draw; 1-draw shift drops to 0).",
    openQuestion:
      "Can the image processing records reproduce the selected features and explain any imputation?",
    scriptUrl: "/replay-blacklight.py",
  },
};

const WORKBOOK_RECHECK_META: Record<string, RecheckMeta> = {
  "10.7554/elife.110703": {
    domain: "Oocyte maturation",
    outcomeKind: "both",
    reportedLabel: "Fig2-S1B diameters",
    reportedValue: "100 values (ctrl + cKO)",
    calculatedLabel: "Seed 42 draws 0–99",
    calculatedValue: "100 / 100 match",
    summary:
      "NumPy seed 42 normal draws match 50 of 50 control diameters (draws 0–49) and continue through 50 of 50 knockout values (draws 50–99) with zero error (seeds 41 and 43 match 0). On Fig2-S1C, one cKO column sums to 3,910 against TF 3,905.",
    openQuestion:
      "How was sheet Fig2-S1B prepared relative to the raw PD14 oocyte microscopy measurements?",
  },
  "10.1038/s41467-026-79605-3": {
    domain: "Optical PUFs",
    outcomeKind: "both",
    reportedLabel: "Fig. 4f 64-device block",
    reportedValue: "2,016 pairs (4,032 cells)",
    calculatedLabel: "default_rng(42) truncnorm",
    calculatedValue: "2,016 / 2,016 match",
    summary:
      "SciPy truncnorm with NumPy default_rng(42) matches all 2,016 upper-triangle pairs (4,032 cells) for devices 0–63 in Fig. 4f, plus 500 earlier cells in Fig. 4b and Fig. S8g. Despite Methods stating values were retained, Fig. S29a column B has 0 of 2,016 positional matches.",
    openQuestion:
      "How were the optical readout sheets assembled, and why do Fig. 4f and Fig. S29a column B differ?",
  },
  "10.1021/acs.est.6c01112": {
    domain: "Microbial degradation",
    outcomeKind: "both",
    reportedLabel: "Table S12 predictions",
    reportedValue: "162 cells (27 rows)",
    calculatedLabel: "Seed 42 normal(0, 7)",
    calculatedValue: "162 / 162 match",
    summary:
      "NumPy seed 42 normal(0, 7) noise reproduces all 27 residuals and 135 derived cells in Table S12 (seeds 41 and 43 match 0). Separately, all 9 Table S1 accessions resolve to 2020 mouse samples, Simpson D (0.947) exceeds the 9-strain bound (0.8933), and day-7 fluoride exceeds PFOS fluorine.",
    openQuestion:
      "Which model exports, BioSample mappings, ASV counts, and SPADNS logs underlie Tables S1–S12?",
  },
  "10.3389/fnut.2026.1945382": {
    domain: "Hip arthroplasty",
    outcomeKind: "both",
    reportedLabel: "Tables 1–2 / GNRI",
    reportedValue: "17,100 cells / 900 rows",
    calculatedLabel: "Seed 42 / GNRI cap",
    calculatedValue: "17,100 match / 301 exceed",
    summary:
      "Two NumPy seed 42 runs reproduce 17,100 baseline and surgical values across 900 rows in columns B–T. Separately, 301 rows list a Geriatric Nutritional Risk Index above the formula's upper bound even after allowing for rounding.",
    openQuestion:
      "Which original clinical records and albumin measurements entered Tables 1 and 2?",
  },
  "10.3389/fonc.2026.1905407": {
    domain: "Liver cancer survival",
    outcomeKind: "both",
    reportedLabel: "Prognosis 0 / file SD",
    reportedValue: "98 times / SD 1.65 mo",
    calculatedLabel: "Seed 42 / all-row SD",
    calculatedValue: "98 / 98 match / SD 6.22 mo",
    summary:
      "All 98 survival times for prognosis code 0 match NumPy seed 42 normal draws capped at 24 months and rounded to two decimals. Across all 185 rows, the mean matches 17.81 months, but the file SD is 6.22 months versus 1.65 printed.",
    openQuestion:
      "Which follow-up interval does the spreadsheet column represent in the survival analysis?",
  },
  "10.1016/j.isci.2026.118165": {
    domain: "Lymphoma imaging",
    outcomeKind: "nuanced",
    reportedLabel: "Table S1 nuclear rows",
    reportedValue: "712 cells (178 rows)",
    calculatedLabel: "Seed 42 + repeat",
    calculatedValue: "660 draws + 52 repeated",
    summary:
      "The paper mentions synthetic examples without specifying whether Table S1 is included. In rows 47–224, 660 cells match NumPy seed 42 normal draws after bounds and rounding, and rows 212–224 repeat rows 148–160 (52 cells) while reproducing the reported B-cell area summary.",
    openQuestion:
      "Does Table S1 include the paper's synthetic examples, and which dataset trained the classifier?",
  },
  "10.3389/fendo.2026.1997068": {
    domain: "Obesity exercise",
    outcomeKind: "rng",
    reportedLabel: "5–30 min recovery RER",
    reportedValue: "387 ratios (9 cols)",
    calculatedLabel: "Python seeds 1001–1009",
    calculatedValue: "387 / 387 match",
    summary:
      "Nine Python random.Random seeds (1001–1009) rescaled to printed means and SDs reproduce all 387 recovery respiratory exchange ratios across rows 263–305. A separate fitted exponential curve also matches 85 of 86 first-five-minute ratios in two protocols.",
    openQuestion:
      "How do the workbook recovery ratios trace back to the original gas-exchange instrument exports?",
  },
  "10.1371/journal.pgph.0006354": {
    domain: "Postpartum VR trial",
    outcomeKind: "both",
    reportedLabel: "Table 2 VR week 8",
    reportedValue: "3.19 ± 2.28",
    calculatedLabel: "VR 30 vs pooled 60",
    calculatedValue: "5.16 ± 0.95 vs 3.19 ± 2.28",
    summary:
      "NumPy seed 42 reproduces all 120 baseline and week-4 simulator sickness scores and 52 of 60 week-8 scores (4 of 8 misses repeat week 4). Although Methods restrict the scale to the VR arm, pooling all 60 reconstructed scores matches Table 2's VR mean and SD.",
    openQuestion:
      "Which participants completed the simulator sickness scale and which scores entered Table 2?",
  },
};

const CORE_DISPLAY_ORDER = [
  "wood",
  "flies",
  "engineering",
  "shoulder",
  "cardiomyopathy",
  "bmi",
  "vitamin-d",
  "gait",
  "baijiu",
  "cervical",
  "acl",
  "colorectal",
  "physiotherapy",
  "music",
];

const SEED_CONTROLS: SeedControlCase[] = [
  {
    id: "wood",
    label: "Wood strength",
    paper: "Nature Communications (2025) · Fig. 6",
    doi: "10.1038/s41467-024-55782-x",
    generator: "NumPy RandomState(834) normal",
    matchedLabel: "Seed 834 (40 draws → 4 cols)",
    matchedCount: 80,
    totalCount: 80,
    controlLabel: "Shifted +1 row",
    controlCount: 0,
    tolerance: "≤ 5.01 × 10⁻⁹",
    note: "Columns G, H, and I reuse the same 20 draws on different scales; column B uses draws 21–40.",
    recheckUrl: "/investigations/rechecks#wood",
    scriptUrl: "/recheck-reports.py",
  },
  {
    id: "engineering",
    label: "Engineering grades",
    paper: "Scientific Reports (2026) · Supplement 3",
    doi: "10.1038/s41598-026-56297-9",
    generator: "NumPy RandomState(42) normal",
    matchedLabel: "Seed 42 (after 1,538 uniform draws)",
    matchedCount: 1538,
    totalCount: 1538,
    controlLabel: "Best nearby seed (41)",
    controlCount: 18,
    tolerance: "Exact (2 decimals, clipped [2, 4])",
    note: "Nearby seeds 40, 41, 43, and 44 match 9, 18, 12, and 10 grades out of 1,538.",
    recheckUrl: "/investigations/rechecks#engineering",
    scriptUrl: "/recheck-reports.py",
  },
  {
    id: "physiotherapy",
    label: "Physiotherapy table",
    paper: "Frontiers in Public Health (2024) · Table 1",
    doi: "10.3389/fpubh.2024.1415882",
    generator: "NumPy RandomState(0) normal",
    matchedLabel: "Seed 0 (7 cols × 384 rows)",
    matchedCount: 2688,
    totalCount: 2688,
    controlLabel: "Shifted +1 row (age floor 65)",
    controlCount: 4,
    tolerance: "≤ 10⁻¹²",
    note: "43 ages below 65 are clipped to 65; all 4 rotated matches occur at that floor.",
    recheckUrl: "/investigations/rechecks#physiotherapy",
    scriptUrl: "/recheck-reports.py",
  },
  {
    id: "PMC13166171",
    label: "Rice straw FTIR",
    paper: "Access Microbiology (2026) · Days 0–9",
    doi: "10.1099/acmi.0.001097.v3",
    generator: "NumPy RandomState(42) normal(0, 0.5)",
    matchedLabel: "Seed 42 (R2 interior + R3 diffs)",
    matchedCount: 59733,
    totalCount: 59744,
    controlLabel: "Shifted +1 draw",
    controlCount: 0,
    tolerance: "≤ 5 × 10⁻⁹",
    note: "All 11 misses are 8 reading-3 endpoints plus 3 day-3 rows (2 within 1.4 × 10⁻⁸, 1 row-3 outlier).",
    recheckUrl: "/investigations/blacklight#PMC13166171",
    scriptUrl: "/replay-blacklight.py",
  },
];

const AUDIT_ARTIFACTS: AuditArtifact[] = [
  {
    title: "recheck-eight.py",
    detail:
      "Repeats eight paper table, statistical power, and arithmetic checks with SHA-256 verification.",
    href: "/recheck-eight.py",
    kind: "script",
    download: true,
  },
  {
    title: "recheck-reports.py",
    detail:
      "Repeats the wood, fruit fly, engineering, physiotherapy, and music therapy workbook checks with shifted and nearby-seed controls.",
    href: "/recheck-reports.py",
    kind: "script",
    download: true,
  },
  {
    title: "recheck-shoulder.py",
    detail:
      "Computes all 15 rotator-cuff workbook correlations, BMI seed-42 matches, weighted Table 2 means, and Table 4 power.",
    href: "/recheck-shoulder.py",
    kind: "script",
    download: true,
  },
  {
    title: "replay-blacklight.py",
    detail:
      "Replays three Blacklight generator recipes (rice straw FTIR, conductance maps, tissue imaging) against +1 draw shift controls.",
    href: "/replay-blacklight.py",
    kind: "script",
    download: true,
  },
  {
    title: "cardiomyopathy-correlations.csv",
    detail:
      "All 96 comparable Table 2 versus Table S3 protein-clinical correlations from the heart-failure proteomics study.",
    href: "/cardiomyopathy-correlations.csv",
    kind: "data",
    download: true,
  },
  {
    title: "shoulder-correlations.csv",
    detail:
      "All 15 Figure 1 versus raw workbook Pearson correlations, plus integer-rounded inputs, for the rotator-cuff study.",
    href: "/shoulder-correlations.csv",
    kind: "data",
    download: true,
  },
  {
    title: "blacklight-protocol.md",
    detail:
      "Pre-registered December 18, 2026 selection rule for rows 1, 251, and 500, plus the verification protocol.",
    href: "/blacklight-protocol.md",
    kind: "protocol",
    download: true,
  },
  {
    title: "Source Data Checker",
    detail:
      "Browser-local workbook checker to inspect supplementary spreadsheets for generator patterns and repeats.",
    href: "/tools/source-data-checker",
    kind: "tool",
  },
  {
    title: "Paper and statistics checker",
    detail:
      "Browser-local checker for paper statistics, tables, and numerical consistency.",
    href: "/audit",
    kind: "tool",
  },
];

function roundShare(count: number, total: number): number {
  return Math.round((count / Math.max(1, total)) * 1000) / 10;
}

function toRelativeUrl(url: string): string {
  return url.replace(/^https:\/\/pubbug\.org/, "");
}

function readWorkbookObservations(): WorkbookObservationFileEntry[] {
  let raw: string;
  try {
    raw = readFileSync(
      join(process.cwd(), "data", "workbook-observations.json"),
      "utf8",
    );
  } catch (error) {
    raw = readFallbackDataText("workbook-observations.json", error);
  }
  return JSON.parse(raw) as WorkbookObservationFileEntry[];
}

function readShoulderCsvText(): string {
  try {
    return readFileSync(
      join(process.cwd(), "public", "shoulder-correlations.csv"),
      "utf8",
    );
  } catch (error) {
    const dataDir = process.env.PUBBUG_DATA_DIR;
    if ((error as NodeJS.ErrnoException | null)?.code === "ENOENT" && dataDir) {
      return readFileSync(
        join(dirname(dataDir), "public", "shoulder-correlations.csv"),
        "utf8",
      );
    }
    throw error;
  }
}

function parseShoulderCorrelations(): ShoulderCorrelationRow[] {
  const lines = readShoulderCsvText()
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const rows: ShoulderCorrelationRow[] = [];
  for (const line of lines.slice(1)) {
    const parts = line.split(",");
    const col1 = parts[0]?.trim();
    const col2 = parts[1]?.trim();
    const reportedRaw = parts[2]?.trim();
    const workbookRaw = parts[3]?.trim();
    const roundedRaw = parts[4]?.trim();
    if (!col1 || !col2 || !reportedRaw || !workbookRaw || !roundedRaw) {
      continue;
    }
    const reported = Number(reportedRaw);
    const workbook = Number(workbookRaw);
    const rounded = Number(roundedRaw);
    if (
      !Number.isFinite(reported) ||
      !Number.isFinite(workbook) ||
      !Number.isFinite(rounded)
    ) {
      continue;
    }
    const leftLabel = SHOULDER_COLUMN_LABELS[col1] ?? col1.replaceAll("_", " ");
    const rightLabel =
      SHOULDER_COLUMN_LABELS[col2] ?? col2.replaceAll("_", " ");
    rows.push({
      id: col1 + "--" + col2,
      pair: leftLabel + " ↔ " + rightLabel,
      reported,
      workbook,
      rounded,
      gap: Math.abs(reported - workbook),
    });
  }
  return rows.toSorted((a, b) => b.gap - a.gap || a.id.localeCompare(b.id));
}

export function buildGreatAiAuditData(): GreatAiAuditData {
  return getProcessSingleton("great-ai-audit:data", computeGreatAiAuditData);
}

function computeGreatAiAuditData(): GreatAiAuditData {
  const snap = reportSnapshot();
  const search = searchReports({});
  const totalPapers = snap.papers.length;
  let totalLinks = 0;

  let singleSourceCount = 0;
  let twoSourceCount = 0;
  let threeSourceCount = 0;
  let fourSourceCount = 0;

  const ledgerDois = new Set(
    STATIC_CASES.map((entry) => entry.doi.toLowerCase()).filter(Boolean),
  );
  let ledgerOverlapCount = 0;

  const sourceStats = new Map<string, { papers: number; links: number }>();
  const journalCounts = new Map<string, number>();
  let withJournalCount = 0;
  const pairCounts = new Map<string, number>();
  const yearCounts = new Map<number, number>();
  let earlierCount = 0;
  let unknownCount = 0;

  const fourSourcePapers: ConsensusPaper[] = [];
  const paperLookup = new Map<
    string,
    { journal: string; year: number; sources: string[] }
  >();

  for (const paper of snap.papers) {
    totalLinks += paper.links.length;
    const distinctSources = [
      ...new Set(paper.links.map((item) => item.source)),
    ].toSorted();

    if (paper.doi) {
      const lowerDoi = paper.doi.toLowerCase();
      if (ledgerDois.has(lowerDoi)) ledgerOverlapCount += 1;
      paperLookup.set(lowerDoi, {
        journal: paper.journal,
        year: paper.year,
        sources: distinctSources,
      });
    }

    if (distinctSources.length === 1) {
      singleSourceCount += 1;
    } else if (distinctSources.length === 2) {
      twoSourceCount += 1;
    } else if (distinctSources.length === 3) {
      threeSourceCount += 1;
    } else if (distinctSources.length >= 4) {
      fourSourceCount += 1;
      fourSourcePapers.push({
        doi: paper.doi,
        title: paper.title,
        journal: paper.journal,
        year: paper.year,
        sources: distinctSources,
        linkCount: paper.links.length,
        paperUrl: paperLink(paper.doi || paper.id) + "#external-reports",
        ...(paper.recheck
          ? { recheckUrl: toRelativeUrl(paper.recheck.url) }
          : {}),
      });
    }

    if (distinctSources.length >= 2) {
      const pairKey = distinctSources.join(" + ");
      pairCounts.set(pairKey, (pairCounts.get(pairKey) ?? 0) + 1);
    }

    for (const sourceName of distinctSources) {
      const bucket = sourceStats.get(sourceName) ?? { papers: 0, links: 0 };
      bucket.papers += 1;
      sourceStats.set(sourceName, bucket);
    }
    for (const item of paper.links) {
      const bucket = sourceStats.get(item.source) ?? { papers: 0, links: 0 };
      bucket.links += 1;
      sourceStats.set(item.source, bucket);
    }

    if (paper.journal) {
      withJournalCount += 1;
      journalCounts.set(
        paper.journal,
        (journalCounts.get(paper.journal) ?? 0) + 1,
      );
    }

    if (!paper.year || paper.year <= 0) {
      unknownCount += 1;
    } else if (paper.year < 2010) {
      earlierCount += 1;
    } else {
      yearCounts.set(paper.year, (yearCounts.get(paper.year) ?? 0) + 1);
    }
  }

  const topics: TopicSummary[] = Object.entries(search.topics)
    .map(([key, label]) => {
      const papers = search.counts[key] ?? 0;
      return {
        key,
        label,
        papers,
        sharePct: roundShare(papers, totalPapers),
        blurb:
          TOPIC_BLURBS[key] ??
          "Reports grouped under this issue category in the source list.",
        href: "/investigations/rechecks?topic=" + key,
      };
    })
    .filter((entry) => entry.papers > 0)
    .toSorted((a, b) => b.papers - a.papers || a.key.localeCompare(b.key));

  const sources: SourceSummary[] = [...sourceStats.entries()]
    .map(([name, stats]) => ({
      name,
      papers: stats.papers,
      links: stats.links,
      sharePct: roundShare(stats.papers, totalPapers),
      focus:
        SOURCE_FOCUS[name] ??
        "External paper audit reports indexed by identifier.",
      href: "/investigations/rechecks?source=" + encodeURIComponent(name),
    }))
    .toSorted((a, b) => b.papers - a.papers || a.name.localeCompare(b.name));

  const topJournals: JournalSummary[] = [...journalCounts.entries()]
    .toSorted((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 10)
    .map(([name, papers]) => ({
      name,
      papers,
      sharePct: roundShare(papers, totalPapers),
      openDataNote:
        JOURNAL_OPEN_DATA_NOTES[name] ??
        "Open full text or deposited supplementary files indexed by automated screens.",
      href: "/investigations/rechecks?journal=" + encodeURIComponent(name),
    }));

  const topTenJournalPapers = topJournals.reduce(
    (sum, entry) => sum + entry.papers,
    0,
  );
  const topTenSharePct = roundShare(topTenJournalPapers, totalPapers);

  const ledger: LedgerOverview = {
    totalCases: STATIC_CASES.length,
    openScriptCases: STATIC_CASES.filter(
      (c) => Boolean(c.proofStandard?.openScript?.present),
    ).length,
    correctedCases: STATIC_CASES.filter((c) => c.status === "corrected").length,
    retractedCases: STATIC_CASES.filter((c) => c.status === "retracted").length,
    overlapWithDirectory: ledgerOverlapCount,
  };

  const recent: YearBucket[] = [];
  let peakYear = 2010;
  let peakPapers = 0;
  for (let year = 2010; year <= 2026; year += 1) {
    const papers = yearCounts.get(year) ?? 0;
    recent.push({
      year,
      papers,
      href: "/investigations/rechecks?period=year-" + year,
    });
    if (papers > peakPapers) {
      peakPapers = papers;
      peakYear = year;
    }
  }

  const topPairs: SourcePairOverlap[] = [...pairCounts.entries()]
    .map(([pair, papers]) => ({ pair, papers }))
    .toSorted((a, b) => b.papers - a.papers || a.pair.localeCompare(b.pair))
    .slice(0, 6);

  const sortedFourSourcePapers = fourSourcePapers.toSorted(
    (a, b) => b.year - a.year || a.title.localeCompare(b.title),
  );

  const orderedCoreRechecks = [...coreRechecks].toSorted((a, b) => {
    const idxA = CORE_DISPLAY_ORDER.indexOf(a.id);
    const idxB = CORE_DISPLAY_ORDER.indexOf(b.id);
    const posA = idxA === -1 ? CORE_DISPLAY_ORDER.length : idxA;
    const posB = idxB === -1 ? CORE_DISPLAY_ORDER.length : idxB;
    return posA - posB || a.id.localeCompare(b.id);
  });

  const dossiers: RecheckDossier[] = [];
  const seenDois = new Set<string>();

  for (const item of orderedCoreRechecks) {
    const lowerDoi = item.doi.toLowerCase();
    seenDois.add(lowerDoi);
    const info = paperLookup.get(lowerDoi);
    const meta = CORE_RECHECK_META[item.id];
    const outcomeKind: RecheckOutcomeKind = meta?.outcomeKind ?? "mismatch";
    const scriptUrl = meta?.scriptUrl ?? item.script;
    const csvUrl = meta?.csvUrl;
    const anchorId = meta?.anchorId;
    dossiers.push({
      id: item.id,
      doi: item.doi,
      domain: meta?.domain ?? item.id,
      title: item.title,
      outcomeKind,
      outcomeLabel: OUTCOME_LABELS[outcomeKind],
      reportedLabel: meta?.reportedLabel ?? "Reported value",
      reportedValue: meta?.reportedValue ?? "See recheck",
      calculatedLabel: meta?.calculatedLabel ?? "PubBug check",
      calculatedValue: meta?.calculatedValue ?? "See calculation",
      summary: meta?.summary ?? item.paragraphs[0] ?? "",
      openQuestion:
        meta?.openQuestion ?? item.paragraphs[item.paragraphs.length - 1] ?? "",
      journal: info?.journal || meta?.fallbackJournal || "",
      year: info?.year || meta?.fallbackYear || 0,
      sourceAuditors: info?.sources ?? [],
      recheckUrl: "/investigations/rechecks#" + item.id,
      paperUrl: paperLink(item.doi) + "#external-reports",
      ...(scriptUrl ? { scriptUrl } : {}),
      ...(csvUrl ? { csvUrl } : {}),
      featured: Boolean(meta?.featured),
      ...(anchorId ? { anchorId } : {}),
    });
  }

  for (const item of blacklightReplays) {
    const lowerDoi = item.doi.toLowerCase();
    if (seenDois.has(lowerDoi)) continue;
    seenDois.add(lowerDoi);
    const info = paperLookup.get(lowerDoi);
    const meta = BLACKLIGHT_META[item.id];
    const outcomeKind: RecheckOutcomeKind = meta?.outcomeKind ?? "rng";
    const scriptUrl = meta?.scriptUrl ?? "/replay-blacklight.py";
    dossiers.push({
      id: item.id,
      doi: item.doi,
      domain: meta?.domain ?? item.name,
      title: item.name + ": " + item.result,
      outcomeKind,
      outcomeLabel: OUTCOME_LABELS[outcomeKind],
      reportedLabel: meta?.reportedLabel ?? "Checked values",
      reportedValue: meta?.reportedValue ?? item.result,
      calculatedLabel: meta?.calculatedLabel ?? "Generator replay",
      calculatedValue: meta?.calculatedValue ?? item.result,
      summary: meta?.summary ?? item.paragraphs[0] ?? "",
      openQuestion: meta?.openQuestion ?? item.question,
      journal: info?.journal ?? "",
      year: info?.year ?? 0,
      sourceAuditors: info?.sources ?? [],
      recheckUrl: "/investigations/blacklight#" + item.id,
      paperUrl: paperLink(item.doi) + "#external-reports",
      scriptUrl,
      featured: false,
    });
  }

  for (const entry of readWorkbookObservations()) {
    const note = entry.notes.find(
      (candidate) => "reports" in candidate && Boolean(candidate.reports?.length),
    );
    if (!note) continue;
    const lowerDoi = entry.doi.toLowerCase();
    if (seenDois.has(lowerDoi)) continue;
    seenDois.add(lowerDoi);
    const info = paperLookup.get(lowerDoi);
    const meta = WORKBOOK_RECHECK_META[lowerDoi];
    const outcomeKind: RecheckOutcomeKind = meta?.outcomeKind ?? "rng";
    const externalLabels = (note.reports ?? [])
      .map((rep) => rep.label.replace(/\s*\(#\d+\)$/, ""))
      .filter(Boolean);
    const sourceAuditors =
      info?.sources.length
        ? info.sources
        : [...new Set(externalLabels)].toSorted();
    dossiers.push({
      id: entry.pmcid || entry.doi,
      doi: entry.doi,
      domain: meta?.domain ?? note.location ?? "Workbook check",
      title: note.text,
      outcomeKind,
      outcomeLabel: OUTCOME_LABELS[outcomeKind],
      reportedLabel: meta?.reportedLabel ?? "Source workbook",
      reportedValue: meta?.reportedValue ?? note.location ?? "See note",
      calculatedLabel: meta?.calculatedLabel ?? "PubBug check",
      calculatedValue: meta?.calculatedValue ?? "Verified in workbook",
      summary: meta?.summary ?? note.calculation ?? note.detail ?? note.text,
      openQuestion: meta?.openQuestion ?? note.context ?? "",
      journal: entry.journal || info?.journal || "",
      year: entry.year || info?.year || 0,
      sourceAuditors,
      recheckUrl: paperLink(entry.doi) + "#observations",
      paperUrl: paperLink(entry.doi) + "#external-reports",
      featured: false,
    });
  }

  const funnel: ScreeningFunnel = {
    papers: scanTotals.papers,
    xml: scanTotals.xml,
    pairs: scanTotals.pairs,
    tested: scanTotals.tested,
    matched: scanTotals.matched,
    verifiedSecondReader: scanTotals.matched,
    extendedBeyond12: 31,
    shiftedMatches: 0,
  };

  return {
    summary: {
      totalPapers,
      totalLinks,
      totalSources: snap.sources.length,
      recheckedCount: search.counts.rechecked ?? 0,
      multiSourceCount: search.counts.multiple ?? 0,
      singleSourceCount,
      twoSourceCount,
      threeSourceCount,
      fourSourceCount,
      ledgerOverlapCount,
      asOf: "2026-12-27",
      briefUpdated: "2027-01-01",
      snapshotUrl,
    },
    ledger,
    funnel,
    topics,
    sources,
    journals: {
      top: topJournals,
      totalUnique: journalCounts.size,
      topTenSharePct,
      withJournalCount,
    },
    years: {
      recent,
      earlierCount,
      unknownCount,
      peakYear,
      peakPapers,
    },
    overlaps: {
      topPairs,
      fourSourcePapers: sortedFourSourcePapers,
    },
    rechecks: dossiers,
    shoulderCorrelations: parseShoulderCorrelations(),
    seedControls: SEED_CONTROLS,
    artifacts: AUDIT_ARTIFACTS,
  };
}
