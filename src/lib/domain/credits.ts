import { z } from "zod";
import {
  CREDIT_PACKS,
  findCreditPack,
  type CreditPack,
  type CreditPackId,
} from "../validator";

export { CREDIT_PACKS, findCreditPack, type CreditPack, type CreditPackId };

export const MANAGED_AUDIT_TIERS = [
  {
    id: "standard",
    label: "Standard AI audit",
    credits: 1,
    distinctFamilies: 1,
    description:
      "One frontier model audits claims, tables, methods, and statistics, backed by deterministic math replay.",
  },
  {
    id: "cross_model",
    label: "Cross-model blind audit",
    credits: 2,
    distinctFamilies: 2,
    description:
      "Two distinct model families review your manuscript independently and synthesize agreements vs. single-model flags.",
  },
] as const;

export type ManagedAuditTierId = (typeof MANAGED_AUDIT_TIERS)[number]["id"];
export type ManagedAuditTier = (typeof MANAGED_AUDIT_TIERS)[number];

export const ManagedAuditTierSchema = z.enum(["standard", "cross_model"]);

export type CreditRunState = "reserved" | "settled" | "refunded";

export interface UnifiedCreditTransaction {
  id: string;
  delta: number;
  kind: string;
  ref: string;
  createdAt: number;
}

export interface UnifiedCreditWallet {
  handle: string | null;
  balance: number;
  tokenBalance: number;
  tokenValid: boolean;
  transactions: UnifiedCreditTransaction[];
}

export interface ManagedAiCapabilities {
  managedAiConfigured: boolean;
  crossModelReady: boolean;
  billingConfigured: boolean;
  voucherEnabled: boolean;
  configuredProviders: string[];
  standardModelLabel: string | null;
  crossModelLabels: string[];
}

export function getManagedAuditTier(id: string): ManagedAuditTier | undefined {
  return MANAGED_AUDIT_TIERS.find((tier) => tier.id === id);
}

export function tierCreditCost(tier: ManagedAuditTierId): number {
  return tier === "cross_model" ? 2 : 1;
}

const ALLOWED_METADATA_KEYS = new Set([
  "packId",
  "tier",
  "model",
  "reason",
  "stripeSessionId",
]);

export function sanitizeCreditMetadata(
  input: Record<string, unknown> | undefined,
): Record<string, string> {
  if (!input) return {};
  const clean: Record<string, string> = {};
  for (const [key, value] of Object.entries(input)) {
    if (!ALLOWED_METADATA_KEYS.has(key)) continue;
    if (typeof value !== "string") continue;
    const trimmed = value.trim().slice(0, 120);
    if (trimmed) clean[key] = trimmed;
  }
  return clean;
}

export function canTransitionCreditRun(
  from: CreditRunState,
  to: CreditRunState,
): boolean {
  if (from === "reserved") {
    return to === "settled" || to === "refunded";
  }
  return from === to;
}
