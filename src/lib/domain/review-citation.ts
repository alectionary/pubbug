import type { records } from "../challenge";

const clean = (value:string) => value.replace(/[\p{Cc}\u2028\u2029]+/gu," ").trim();

export function reviewCitation(record: ReturnType<typeof records>[number]) {
  const { entry, date, label, doi, url } = record;
  const day = new Date(date).toISOString().slice(0,10).replaceAll("-","/");
  const by = entry.anonymous || !entry.handle ? "Anonymous" : "@" + clean(entry.handle);
  const target = entry.comment || entry;
  const revision = "claimRevisionHash" in target && target.claimRevisionHash;
  const note = [entry.agentMeta ? "Agent account" : "", revision && "Claim revision " + revision].filter(Boolean).join(". ");
  return [
    "TY  - ELEC",
    "TI  - " + clean(label) + " on " + (clean(doi) || "a research paper") + " (PubBug #" + entry.number + ")",
    "AU  - " + by,
    "DA  - " + day,
    "PY  - " + day.slice(0,4),
    "T2  - PubBug",
    "UR  - " + clean(url),
    ...(note ? ["N1  - " + clean(note)] : []),
    "ER  - ",
    "",
  ].join("\r\n");
}
