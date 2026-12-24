import { z } from "zod";

const passage = z.object({
  file: z.number().int().nonnegative(),
  quote: z.string().trim().min(8).max(900),
});
const relation = passage.extend({
  role: z.enum([
    "Population",
    "Method",
    "Result",
    "Protocol",
    "Citation",
    "Reviewer",
    "Journal",
    "Code",
    "Data",
    "Alternative",
  ]),
});
const entry = z.object({
  claim: passage,
  links: z.array(relation).min(1).max(12),
  assumption: z.string().trim().min(1),
});
const verdict = z.object({
  index: z.number().int().nonnegative(),
  status: z.enum(["Consistent", "Tension", "Unclear"]),
  reason: z.string().trim().min(1),
  defense: z.string().trim().min(1),
  test: z.string().trim().min(1),
  survives: z.string().trim().min(1),
});
export const MAX_EVIDENCE_CLAIMS = 48;
export const evidenceMap = z.object({
  omitted: z.number().int().nonnegative(),
  entries: z
    .array(entry.extend({ review: verdict.omit({ index: true }).optional() }))
    .max(MAX_EVIDENCE_CLAIMS),
});
type Files = { text: string }[];
type Entry = z.infer<typeof entry>;
export type EvidenceMap = z.infer<typeof evidenceMap>;
export function grounded(files: Files, e: Entry) {
  if (e.claim.file !== 0) return false;
  const seen = new Set<string>();
  for (const { file, quote } of [e.claim, ...e.links]) {
    const text = files[file]?.text;
    if (
      !text ||
      text.indexOf(quote) < 0 ||
      text.indexOf(quote) !== text.lastIndexOf(quote)
    )
      return false;
    const key = JSON.stringify([file, quote]);
    if (seen.has(key)) return false;
    seen.add(key);
  }
  return true;
}
export function collect(files: Files, raw: unknown): EvidenceMap {
  const { entries } = z.object({ entries: z.array(z.unknown()) }).parse(raw);
  const claims = new Set<string>();
  const accepted: Entry[] = [];
  for (const input of entries) {
    const parsed = entry.safeParse(input);
    if (
      !parsed.success ||
      !grounded(files, parsed.data) ||
      claims.has(parsed.data.claim.quote)
    )
      continue;
    claims.add(parsed.data.claim.quote);
    accepted.push(parsed.data);
    if (accepted.length === MAX_EVIDENCE_CLAIMS) break;
  }
  return { entries: accepted, omitted: entries.length - accepted.length };
}
export function adjudicate(map: EvidenceMap, raw: unknown): EvidenceMap {
  const { reviews } = z.object({ reviews: z.array(z.unknown()) }).parse(raw);
  const results = reviews.flatMap((r) => {
    const parsed = verdict.safeParse(r);
    return parsed.success ? [parsed.data] : [];
  });
  return {
    ...map,
    entries: map.entries.map((e, i) => {
      const matches = results.filter((r) => r.index === i);
      if (matches.length !== 1) return e;
      return { ...e, review: verdict.omit({ index: true }).parse(matches[0]) };
    }),
  };
}
export const mapTask =
  'Build a map of up to 48 distinct substantive claims from file 0. Start with the headline conclusion. For each trace the population, outcome, assumptions, time window, exclusions, method, table, supplement, code and data that determine it. Reuse identical passages for shared dependencies. Trace citations to supplied full texts, compare registered with reported endpoints, and match supplied reviewer comments and journal requirements individually to revised passages where present. Prioritize every Author-supplied reviewer request using a Reviewer link to that file and the exact passage in file 0 that best answers it. Use Unclear in the second reading if the answer is incomplete. Include contrary evidence. Use unique contiguous verbatim quotes 8 to 900 characters, no ellipses or repeated links. Never treat a reference list as full text. Return only JSON {"entries":[{"claim":{"file":0,"quote":"..."},"links":[{"role":"Population|Method|Result|Protocol|Citation|Reviewer|Journal|Code|Data|Alternative","file":0,"quote":"..."}],"assumption":"what must be true"}]}. Use one role per passage and zero-based file numbers. Omit links you cannot locate.';
export const testTask =
  'Independently challenge each proposed link by reading its source in context. Try to refute the claim and then defend it. Check population, units, time, selection, causal alternatives and established exceptions. Test whether cited material supports the specific assertion, reviewer requests were answered and supplied journal or protocol requirements are met. Never infer support from a citation alone. Treat missing data as Unclear. Give a decisive counterexample or sensitivity test where possible. Do not claim to have executed code. Return only JSON {"reviews":[{"index":0,"status":"Consistent|Tension|Unclear","reason":"what agrees or differs","defense":"strongest alternative explanation","test":"decisive check with named inputs","survives":"narrowest defensible conclusion"}]}. One short sentence per field. Use one status per zero-based entry.';
export function mapText(map?: EvidenceMap) {
  if (!map) return "";
  return [
    "Claim review · AI interpretation of matched passages",
    map.omitted +
      " proposed links or claim groups omitted. Coverage may be incomplete.",
    ...map.entries.map((e) =>
      [
        e.claim.quote,
        ...e.links.map(
          (l) => l.role + " · file " + (l.file + 1) + " · " + l.quote,
        ),
        "Assumption · " + e.assumption,
        e.review
          ? [
              e.review.status + " · " + e.review.reason,
              "Defence · " + e.review.defense,
              "Test · " + e.review.test,
              "What holds up · " + e.review.survives,
            ].join("\n")
          : "No second reading available.",
      ].join("\n"),
    ),
  ].join("\n\n");
}
