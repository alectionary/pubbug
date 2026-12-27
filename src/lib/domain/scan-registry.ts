export type ScanSuiteId =
  | "prng"
  | "image-forensics"
  | "stat-consistency"
  | "source-data"
  | "pdf-forensics"
  | "abstract-math";

export type ScannerVersionInfo = {
  version: string;
  releasedAt: string;
  ruleset: string;
  latest?: boolean;
};

export type ScanSuiteSpec = {
  id: ScanSuiteId;
  name: string;
  shortName: string;
  category: string;
  latestVersion: string;
  summary: string;
  whatItChecks: string;
  whatPassMeans: string;
  whatItDoesNotCover: string;
  checkHref: (identifier: string) => string;
  versions: readonly ScannerVersionInfo[];
};

export const SCAN_SUITE_ORDER: readonly ScanSuiteId[] = [
  "prng",
  "image-forensics",
  "stat-consistency",
  "source-data",
  "pdf-forensics",
  "abstract-math",
];

export const SCAN_SUITES: Record<ScanSuiteId, ScanSuiteSpec> = {
  prng: {
    id: "prng",
    name: "Random number generation",
    shortName: "PRNG",
    category: "Synthetic & volatile data",
    latestVersion: "prng-v1.2",
    summary: "Tests numeric series against common PRNG families and screens workbooks for live random formulas.",
    whatItChecks: "16 NumPy, Python, and R PRNG families across 97 seeds and 160 offsets, plus Excel RAND()/RANDBETWEEN() formulas and order-run patterns.",
    whatPassMeans: "No tested series matched a checked PRNG seed, and no live volatile random formulas appeared.",
    whatItDoesNotCover: "Seeds outside the tested list, paywalled or missing supplements, or non-PRNG issues.",
    checkHref: (id) => "/supplements?q=" + encodeURIComponent(id),
    versions: [
      {
        version: "prng-v1.2",
        releasedAt: "2026-12-25",
        ruleset: "16 PRNG families x 97 seeds + volatile Excel formulas + multi-panel extraction + order-run screening",
        latest: true,
      },
      {
        version: "prng-v1.1",
        releasedAt: "2026-12-24",
        ruleset: "16 PRNG families x 97 seeds + volatile Excel formulas + multi-panel table extraction",
      },
      {
        version: "prng-v1.0",
        releasedAt: "2026-12-24",
        ruleset: "16 PRNG families x 97 seeds + volatile Excel formulas",
      },
    ],
  },
  "image-forensics": {
    id: "image-forensics",
    name: "Image & Western blot forensics",
    shortName: "Images",
    category: "Figures & blots",
    latestVersion: "image-v2.1",
    summary: "Checks open-access figures and blots for duplicated panels, copy-move regions, splice seams, and band reuse.",
    whatItChecks: "Panel duplication, rotation/flip reuse, blot splice seams, repeated lanes, band reuse, and floating paste boxes.",
    whatPassMeans: "Loaded figure panels completed automated duplication and blot checks with zero flags.",
    whatItDoesNotCover: "Figures missing from open packages, low-res thumbnails, or reuse across papers outside the corpus.",
    checkHref: (id) => "/lab?q=" + encodeURIComponent(id),
    versions: [
      {
        version: "image-v2.1",
        releasedAt: "2026-12-25",
        ruleset: "Blot splice, band reuse, lane clone, paste-box aspect gate, noise-floor seam guard, white-gutter veto",
        latest: true,
      },
      {
        version: "image-v2.0",
        releasedAt: "2026-12-25",
        ruleset: "Panel reuse + Western blot splice seams, periodic lane clones, band reuse, floating paste-box screen",
      },
      {
        version: "image-v1.0",
        releasedAt: "2026-12-25",
        ruleset: "Within-paper wet-lab panel reuse, copy-move, rotation, and flip detection",
      },
    ],
  },
  "stat-consistency": {
    id: "stat-consistency",
    name: "Table & statistical consistency",
    shortName: "Statistics",
    category: "Numbers & tables",
    latestVersion: "stats-v2.1",
    summary: "Recomputes test statistics, ratios, intervals, and table totals from JATS XML text and tables.",
    whatItChecks: "ANOVA, t/F/chi-square p-values, odds/risk/hazard ratios, proportions, totals, ML metrics, correlations, and regression tables.",
    whatPassMeans: "Article text and tables passed automated arithmetic and statistical checks within rounding.",
    whatItDoesNotCover: "Checks needing raw patient-level data, or PDF-only tables absent from JATS XML.",
    checkHref: (id) => "/validate?q=" + encodeURIComponent(id),
    versions: [
      {
        version: "stats-v2.1",
        releasedAt: "2026-12-25",
        ruleset: "Expanded corpus consistency suite: ANOVA, odds/risk/hazard ratios, proportions, ML accuracy/F1, meta-analysis I2",
        latest: true,
      },
      {
        version: "stats-v2.0",
        releasedAt: "2026-12-18",
        ruleset: "Observatory multi-detector suite with commit provenance: invariants, interval replay, induced relations, distribution checks",
      },
      {
        version: "stats-v1.0",
        releasedAt: "2026-12-15",
        ruleset: "Cross-journal XML & table panel screen across 7 statistical and table-integrity rules",
      },
    ],
  },
  "source-data": {
    id: "source-data",
    name: "Spreadsheet & source data",
    shortName: "Spreadsheets",
    category: "Supplementary files",
    latestVersion: "workbook-v4.4",
    summary: "Checks supplementary Excel workbooks for repeated columns, shifted or rescaled curves, and unusual formulas.",
    whatItChecks: "Duplicate series, offset or rescaled curves, cross-sheet fingerprints, and hidden or volatile workbook structures.",
    whatPassMeans: "Open supplementary workbooks passed with zero flagged series or structural anomalies.",
    whatItDoesNotCover: "Papers without machine-readable supplements, or upstream errors in raw instrument exports.",
    checkHref: (id) => "/tools/source-data-checker?q=" + encodeURIComponent(id),
    versions: [
      {
        version: "workbook-v4.4",
        releasedAt: "2026-12-15",
        ruleset: "Cross-sheet fingerprints, shifted/rescaled curves, duplicate columns, tightened low-false-positive numeric guards",
        latest: true,
      },
      {
        version: "workbook-v4.3",
        releasedAt: "2026-12-15",
        ruleset: "Physical sciences, chemistry, and biomedical source-data ruleset with affine curve screening",
      },
      {
        version: "workbook-v4.2",
        releasedAt: "2026-12-15",
        ruleset: "Duplicate columns plus shifted and rescaled curve detection across supplementary workbooks",
      },
      {
        version: "workbook-v4.0",
        releasedAt: "2026-12-14",
        ruleset: "Initial duplicate column and sheet screening on Nature/Springer source data",
      },
    ],
  },
  "pdf-forensics": {
    id: "pdf-forensics",
    name: "PDF vector & figure structure",
    shortName: "PDF",
    category: "Published PDFs",
    latestVersion: "pdf-v2.0",
    summary: "Checks published PDFs for repeated vector curves, overlapping plot geometry, and embedded image reuse.",
    whatItChecks: "Vector path reuse across plots, hidden overlapping geometry, and embedded raster consistency in open PDFs.",
    whatPassMeans: "The open-access PDF passed vector geometry and embedded figure screens with zero flags.",
    whatItDoesNotCover: "Scanned bitmap PDFs, rasterized vector plots, or supplementary PDFs outside the main article.",
    checkHref: (id) => "/validate?mode=pdf&q=" + encodeURIComponent(id),
    versions: [
      {
        version: "pdf-v2.0",
        releasedAt: "2026-12-15",
        ruleset: "Multi-publisher PDF vector path geometry, duplicate curve detection, and embedded figure checks",
        latest: true,
      },
      {
        version: "pdf-v1.0",
        releasedAt: "2026-12-15",
        ruleset: "Direct PDF embedded figure and structural consistency scan",
      },
    ],
  },
  "abstract-math": {
    id: "abstract-math",
    name: "Abstract arithmetic replay",
    shortName: "Abstract math",
    category: "Abstract calculations",
    latestVersion: "abstract-v1.0",
    summary: "Replays percentages, fractions, and confidence intervals printed in abstracts.",
    whatItChecks: "Whole-number percentage feasibility, fraction-to-percentage agreement, and CI bounds within rounding.",
    whatPassMeans: "Checked abstract calculations matched the reported numbers within rounding precision.",
    whatItDoesNotCover: "Results outside the abstract, missing denominators, or weighted subgroup adjustments.",
    checkHref: (id) => "/validate?q=" + encodeURIComponent(id),
    versions: [
      {
        version: "abstract-v1.0",
        releasedAt: "2026-12-20",
        ruleset: "Deterministic abstract arithmetic replay with SHA-256 text digests",
        latest: true,
      },
    ],
  },
};

export function isScanSuiteId(value: string): value is ScanSuiteId {
  return Object.hasOwn(SCAN_SUITES, value);
}

export function scanSuiteSpec(id: ScanSuiteId): ScanSuiteSpec {
  return SCAN_SUITES[id];
}

export function versionSpec(suiteId: ScanSuiteId, version: string): ScannerVersionInfo | undefined {
  return SCAN_SUITES[suiteId].versions.find((v) => v.version === version);
}

export function isLatestScannerVersion(suiteId: ScanSuiteId, version: string): boolean {
  return SCAN_SUITES[suiteId].latestVersion === version;
}
