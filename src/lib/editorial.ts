import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { z } from "zod";
import type { Entry } from "./community";
import { STATIC_CASES } from "./ledger";
import pins from "../../data/review-pins.json";
import { appliesTo } from "./review-scope";

const assessment = z.object({
  fingerprint: z.string().length(64),
  method: z.enum(["editor", "panel"]),
  decision: z.enum(["consistent", "limited", "conflict", "insufficient"]),
  reason: z.string().min(20).max(550),
  next: z.string().min(20).max(550),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export function editorialFingerprint(row: Entry) {
  const target = row.comment || row.draft || row;
  const fields = ["caseId", "claimRevisionHash", "finding", "action", "outcome", "doi", "location", "excerpt", "body", "independentCalculation", "evidence", "assumption", "evidenceUrl"];
  return createHash("sha256").update(JSON.stringify([row.number, row.created, ...fields.map(k => Reflect.get(target, k)), ...(row.draft ? [JSON.stringify(row.draft.proof)] : [])])).digest("hex");
}

export function attachAssessments(entries: Entry[], reports: Record<string, unknown>) {
  return entries.map(row => {
    const { editorial: _ignored, ...entry } = row;
    const parsed = assessment.safeParse(reports[String(row.number)]);
    if (!parsed.success || row.status !== "published" || parsed.data.fingerprint !== editorialFingerprint(row)) return entry;
    const target = row.comment || row;
    const pin = pins[String(row.number) as keyof typeof pins];
    const versioned = (pin && pin[0] === row.created) || ("claimRevisionHash" in target && target.claimRevisionHash);
    if (!row.draft && versioned && !STATIC_CASES.some(c => appliesTo(c,row))) return entry;
    const { fingerprint: _fingerprint, ...editorial } = parsed.data;
    return { ...entry, editorial };
  });
}

export async function publishedAssessments(entries: Entry[]) {
  try {
    const contents = await readFile("/var/lib/pubbug-editorial/reviews.json", "utf8");
    return attachAssessments(entries, JSON.parse(contents));
  } catch {
    return attachAssessments(entries, {});
  }
}
