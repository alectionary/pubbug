import type { PlaybookId } from "./studio";

export { PROVIDER_NAMES, PROVIDER_SHORT } from "./studio-constants";

export type WorkflowMode = "presubmit" | "peer-review" | "audit";

export type WorkflowMeta = {
  id: WorkflowMode;
  label: string;
  shortLabel: string;
  privacyNote: string;
  defaultPlaybook: PlaybookId;
  description: string;
};

export const WORKFLOW_MODES: readonly WorkflowMeta[] = [
  {
    id: "presubmit",
    label: "Pre-submission check",
    shortLabel: "Pre-submit",
    privacyNote: "Local checks run in your browser. AI review shares text with your provider.",
    defaultPlaybook: "presubmit",
    description:
      "Check your own manuscript, Excel source data, figures, and code before submitting to a journal or preprint server.",
  },
  {
    id: "peer-review",
    label: "Peer review co-pilot",
    shortLabel: "Peer review",
    privacyNote: "Check the journal’s confidentiality policy before using an AI provider.",
    defaultPlaybook: "referee",
    description:
      "Verify numbers, denominators, source spreadsheets, and code while refereeing, then export constructive review notes.",
  },
  {
    id: "audit",
    label: "Public paper audit",
    shortLabel: "Public audit",
    privacyNote: "Verify published papers & test benign explanations before sharing",
    defaultPlaybook: "full",
    description:
      "Inspect a published DOI, PDF, or dataset, test competing explanations, and draft neutral author or PubPeer notes.",
  },
];

export function isWorkflowMode(value: unknown): value is WorkflowMode {
  return value === "presubmit" || value === "peer-review" || value === "audit";
}

export const SAMPLE_PAPERS: {
  id: string;
  label: string;
  subtitle: string;
  doi?: string;
}[] = [
  {
    id: "doi-comfort",
    label: "Patient comfort during enteroscopy",
    subtitle: "Study percentages · 10.1055/a-2870-7457",
    doi: "10.1055/a-2870-7457",
  },
  {
    id: "doi-ml",
    label: "Predicting soccer injuries with GPS",
    subtitle: "Precision, recall and F1 · 10.1371/journal.pone.0201264",
    doi: "10.1371/journal.pone.0201264",
  },
  {
    id: "figure1g",
    label: "Feng et al. · Figure 1G",
    subtitle: "Source spreadsheet · 501 rows",
  },
];
