import catalog from "../../../data/blot-stages.json";
import type { UnifiedCase } from "../ledger";

export type BlotStageData = {
  slug: string;
  revision: string;
  figures: string;
  panelALabel: string;
  panelBLabel: string;
  transform: string;
  grayscale: string;
  detail: string;
  hdiff: string;
  controlLabel: string;
  controlValue: string;
  controlMetric: string;
  caption: string;
};

const stages: Record<string, BlotStageData> = catalog;

export function blotStageFor(c: UnifiedCase): BlotStageData | undefined {
  if (
    c.origin === "community" ||
    c.corrected ||
    !["open", "reproduced"].includes(c.status)
  ) {
    return undefined;
  }
  const entry = stages[c.caseId];
  return entry &&
    entry.revision === c.claimRevisionHash &&
    entry.slug === c.publicSlug
    ? entry
    : undefined;
}
