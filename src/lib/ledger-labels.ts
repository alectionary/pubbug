export type CaseStatus =
  | "open"
  | "reproduced"
  | "disputed"
  | "overturned"
  | "withdrawn"
  | "corrected"
  | "retracted";

export type EpistemicClass =
  | "mathematical-contradiction"
  | "artifact-anomaly"
  | "software-defect"
  | "documented-record";

export type EvidenceBlockKind =
  | "executable_math"
  | "data_workbook"
  | "figure_image"
  | "methods_text";

export const EPISTEMIC_LABELS: Record<EpistemicClass, string> = {
  "mathematical-contradiction": "Mathematical contradiction",
  "artifact-anomaly": "Figure or data anomaly",
  "software-defect": "Software defect",
  "documented-record": "Published notice or record",
};

export const STATUS_LABELS: Record<CaseStatus, string> = {
  open: "Open · Awaiting review",
  reproduced: "Match reported",
  disputed: "Disputed",
  overturned: "Overturned",
  withdrawn: "Withdrawn",
  corrected: "Corrected",
  retracted: "Retracted",
};

export const EVIDENCE_LABELS: Record<EvidenceBlockKind, string> = {
  executable_math: "Repeatable math",
  data_workbook: "Source workbook",
  figure_image: "Figure / image",
  methods_text: "Methods / text",
};
