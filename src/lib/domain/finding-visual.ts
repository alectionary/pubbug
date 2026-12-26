import { currentDurability } from "./durability";
import comparisons from "../../../data/finding-comparisons.json";
import type { UnifiedCase } from "../ledger";
import {worksheet} from "./worksheet";

export type Comparison = {
  revision:string;
  leftLabel:string;
  left:string;
  rightLabel:string;
  right:string;
  note:string;
};

const pairs:Record<string,Comparison> = comparisons;

export function findingVisual(c:UnifiedCase) {
  if (c.impactWithdrawn || c.origin==="community" || ["withdrawn","overturned"].includes(c.baseStatus)) return null;
  if (c.pbId && c.proof && c.baseStatus!=="retracted" && worksheet(c.pbId,c.proof))
    return {kind:"worksheet" as const,id:c.pbId,proof:c.proof,assumption:c.assumption};
  if (currentDurability(c)) return {kind:"durability" as const};
  const pair = pairs[c.caseId];
  if (!pair || !c.claimRevisionHash || pair.revision!==c.claimRevisionHash) return null;
  return {kind:"comparison" as const,pair};
}
