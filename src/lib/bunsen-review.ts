import { lint } from "../../vendor/bunsen/recovery.mjs";

type Lead = {
  title: string;
  detail: string;
  action: string;
  evidence: string;
  kind: "risk";
  rule: string;
  columns: number[];
  line: number;
};

export function investigateTables(text: string) {
  const lines = text.split(/\r\n?|\n/);
  const items: Lead[] = [];
  const seen = new Set<string>();
  if (
    text.length > 500000 ||
    lines.length > 15000 ||
    lines.some(
      (line) => line.length > 16000 || line.split(/[|\t]/, 301).length > 300,
    )
  )
    return { items, skipped: true };
  try {
    const { findings } = lint(text);
    for (const f of findings) {
      const evidence = lines[f.line]?.trim();
      if (
        !evidence ||
        evidence.length < 5 ||
        evidence.length > 1800 ||
        text.indexOf(evidence) !== text.lastIndexOf(evidence)
      )
        continue;
      if (f.rule === "percent" && !/[|\t]/.test(evidence)) continue;
      const key = f.rule + "-" + f.line;
      if (seen.has(key)) continue;
      seen.add(key);
      items.push({
        title: f.title,
        detail: f.detail,
        action: f.action,
        kind: "risk",
        rule: f.rule,
        columns: f.columns,
        line: f.line,
        evidence,
      });
      if (items.length === 3) break;
    }
    return { items, skipped: false };
  } catch {
    return { items: [], skipped: true };
  }
}
