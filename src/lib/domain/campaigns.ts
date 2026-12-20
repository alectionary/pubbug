import { z } from "zod";
import registry from "../../../public/campaigns.json";
const text = z.string().trim().min(1);
const record = z.object({
  caseId: text,
  revision: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .nullable(),
});
const campaign = z
  .object({
    id: text,
    registered: z.string().date(),
    reason: text,
    checks: text,
    selection: text,
    failure: text,
    frame: z.string().regex(/^[a-f0-9]{40}$/),
    sample: z.array(record.extend({ title: text })).min(1),
    results: z.array(
      record.extend({
        outcome: z.enum([
          "supported",
          "material error",
          "wording only",
          "unavailable",
          "unresolved",
          "excluded",
          "no flag",
          "false alarm",
        ]),
        reason: text,
        source: z.string().url().startsWith("https://"),
        reviewer: text,
        assessment: z.object({
          observation: z.enum(["supported","unsupported","uncertain","not claimed"]),
          explanation: z.enum(["supported","unsupported","uncertain","not claimed"]),
          consequence: z.enum(["supported","unsupported","uncertain","not claimed"]),
        }).optional(),
        conflictFree: z.literal(true),
        date: z.string().date(),
      }),
    ),
  })
  .refine(
    (c) =>
      new Set(c.sample.map((s) => s.caseId)).size === c.sample.length &&
      new Set(c.results.map((r) => r.caseId)).size === c.results.length &&
      c.results.every(
        (r) =>
          r.date >= c.registered && c.sample.some((s) => s.caseId === r.caseId && s.revision === r.revision),
      ),
    "Each reviewed case needs a single outcome tied to its registered revision",
  );
export const campaigns = z.array(campaign).parse(registry);
export function score(rows: (typeof campaigns)[number]["results"]) {
  const resolved = rows.filter((r) => ["supported", "material error", "wording only"].includes(r.outcome));
  const n = resolved.length,
    errors = resolved.filter((r) => r.outcome === "material error").length;
  if (!n) return { n, errors, interval: null };
  const p = errors / n,
    critical = 1.96,
    mid = p + (critical * critical) / (2 * n),
    margin = critical * Math.sqrt((p * (1 - p) + (critical * critical) / (4 * n)) / n);
  return {
    n,
    errors,
    interval:
      [mid - margin, mid + margin]
        .map((v) => Math.max(0, Math.min(100, (v * 100) / (1 + (critical * critical) / n))).toFixed(1))
        .join("–") + "%",
  };
}
