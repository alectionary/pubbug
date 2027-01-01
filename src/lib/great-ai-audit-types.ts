export type RecheckOutcomeKind = "rng" | "mismatch" | "both" | "nuanced";

export type RecheckDossier = {
  id: string;
  doi: string;
  domain: string;
  title: string;
  outcomeKind: RecheckOutcomeKind;
  outcomeLabel: string;
  reportedLabel: string;
  reportedValue: string;
  calculatedLabel: string;
  calculatedValue: string;
  summary: string;
  openQuestion: string;
  journal: string;
  year: number;
  sourceAuditors: string[];
  recheckUrl: string;
  paperUrl: string;
  scriptUrl?: string;
  csvUrl?: string;
  featured: boolean;
  anchorId?: string;
};

export type TopicSummary = {
  key: string;
  label: string;
  papers: number;
  sharePct: number;
  blurb: string;
  href: string;
};

export type SourceSummary = {
  name: string;
  papers: number;
  links: number;
  sharePct: number;
  focus: string;
  href: string;
};

export type JournalSummary = {
  name: string;
  papers: number;
  sharePct: number;
  openDataNote: string;
  href: string;
};

export type LedgerOverview = {
  totalCases: number;
  openScriptCases: number;
  correctedCases: number;
  retractedCases: number;
  overlapWithDirectory: number;
};

export type YearBucket = {
  year: number;
  papers: number;
  href: string;
};

export type SourcePairOverlap = {
  pair: string;
  papers: number;
};

export type ConsensusPaper = {
  doi: string;
  title: string;
  journal: string;
  year: number;
  sources: string[];
  linkCount: number;
  paperUrl: string;
  recheckUrl?: string;
};

export type ShoulderCorrelationRow = {
  id: string;
  pair: string;
  reported: number;
  workbook: number;
  rounded: number;
  gap: number;
};

export type SeedControlCase = {
  id: string;
  label: string;
  paper: string;
  doi: string;
  generator: string;
  matchedLabel: string;
  matchedCount: number;
  totalCount: number;
  controlLabel: string;
  controlCount: number;
  tolerance: string;
  note: string;
  recheckUrl: string;
  scriptUrl: string;
};

export type ScreeningFunnel = {
  papers: number;
  xml: number;
  pairs: number;
  tested: number;
  matched: number;
  verifiedSecondReader: number;
  extendedBeyond12: number;
  shiftedMatches: number;
};

export type AuditArtifact = {
  title: string;
  detail: string;
  href: string;
  kind: "script" | "data" | "protocol" | "tool";
  download?: boolean;
};

export type GreatAiAuditData = {
  summary: {
    totalPapers: number;
    totalLinks: number;
    totalSources: number;
    recheckedCount: number;
    multiSourceCount: number;
    singleSourceCount: number;
    twoSourceCount: number;
    threeSourceCount: number;
    fourSourceCount: number;
    ledgerOverlapCount: number;
    asOf: string;
    briefUpdated: string;
    snapshotUrl: string;
  };
  ledger: LedgerOverview;
  funnel: ScreeningFunnel;
  topics: TopicSummary[];
  sources: SourceSummary[];
  journals: {
    top: JournalSummary[];
    totalUnique: number;
    topTenSharePct: number;
    withJournalCount: number;
  };
  years: {
    recent: YearBucket[];
    earlierCount: number;
    unknownCount: number;
    peakYear: number;
    peakPapers: number;
  };
  overlaps: {
    topPairs: SourcePairOverlap[];
    fourSourcePapers: ConsensusPaper[];
  };
  rechecks: RecheckDossier[];
  shoulderCorrelations: ShoulderCorrelationRow[];
  seedControls: SeedControlCase[];
  artifacts: AuditArtifact[];
};
