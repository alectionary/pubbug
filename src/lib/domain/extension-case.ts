import type { UnifiedCase } from "@/lib/ledger";

export function extensionCaseId(c: Pick<UnifiedCase, "pbId" | "origin" | "caseId" | "slug">) {
  return c.pbId || (c.origin === "community" ? c.caseId : "CHK-" + c.slug);
}
