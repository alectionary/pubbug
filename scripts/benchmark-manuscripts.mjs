import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { require } from "./load-engine.mjs";
const { inspect } = require("@/app/notebook/check");
const { projectChecks } = require("@/lib/project-review");
const read = (file, hash) => {
  const raw = readFileSync(file);
  if (hash && createHash("sha256").update(raw).digest("hex") !== hash)
    throw Error("Input digest changed");
  return raw.toString("utf8");
};
function scan(text) {
  const sources = [{ name: "draft.txt", text }];
  const { flags, matches } = inspect([text], false);
  const items = flags
    .filter((f) => f.label !== "Wording")
    .map((f) => [f.label, f.quote]);
  for (const finding of projectChecks(sources, flags).findings) {
    if (finding.kind !== "risk") continue;
    if (finding.columns?.length && finding.evidence.includes("|")) {
      const row = text.split("\n")[finding.line];
      const cells = row.split(" | ");
      for (const col of finding.columns) {
        if (!cells[col]) continue;
        const prefix = cells.slice(0, col).join(" | ").length + (col ? 3 : 0);
        const offset =
          text.indexOf(finding.evidence) +
          prefix -
          (row.length - row.trimStart().length);
        items.push([finding.title, cells[col], offset]);
      }
    } else items.push([finding.title, finding.evidence]);
  }
  const spans = items.flatMap(([label, quote, cell]) => {
    if (cell !== undefined && text.slice(cell, cell + quote.length) === quote)
      return [{ label, start: cell, end: cell + quote.length }];
    const start = text.indexOf(quote);
    if (start < 0 || start !== text.lastIndexOf(quote)) return [];
    return [{ label, start, end: start + quote.length }];
  });
  return { spans, count: items.length, matched: matches.length };
}
function ranges(text, part) {
  const lines = text.split("\n");
  const starts = [];
  let offset = 0;
  for (const line of lines) {
    starts.push(offset);
    offset += line.length + 1;
  }
  if (part.changed)
    return part.changed.flatMap(([line, col]) => {
      const cells = lines[line].split(" | ");
      const start =
        starts[line] + cells.slice(0, col).join(" | ").length + (col ? 3 : 0);
      return cells[col] ? [{ start, end: start + cells[col].length }] : [];
    });
  const start = lines[part.line].indexOf(part.before);
  if (start < 0) return [];
  return [
    {
      start: starts[part.line] + start,
      end: starts[part.line] + start + part.before.length,
    },
  ];
}
const seen = new Set();
for (const root of process.argv.slice(2)) {
  const manifest = JSON.parse(read(join(root, "manifest.json")));
  const rows = [];
  for (const [id, meta] of Object.entries(manifest)) {
    if (!/^[a-f0-9]{15}$/.test(id) || seen.has(meta.source))
      throw Error("Duplicate or invalid input");
    seen.add(meta.source);
    const text = read(join(root, "input", id + ".txt"), meta.source);
    const result = scan(text);
    const key = JSON.parse(read(join(root, "keys", id + ".json"), meta.key));
    const leads = [];
    for (const part of [...key.pairs, ...key.quotes]) {
      if (
        !Object.hasOwn(meta.replay, part.token) ||
        !/^[a-f0-9]{15}$/.test(part.token)
      )
        throw Error("Missing control");
      const targets = ranges(text, part);
      const hits = result.spans.filter((f) =>
        targets.some((t) => t.start < f.end && f.start < t.end),
      );
      if (!hits.length) continue;
      const after = scan(
        read(join(root, "input", part.token + ".txt"), meta.replay[part.token]),
      );
      leads.push({
        labels: hits.map((f) => f.label),
        controlFlags: after.count,
      });
    }
    rows.push({ id, count: result.count, matched: result.matched, leads });
  }
  console.log(
    JSON.stringify({
      papers: rows.length,
      flagged: rows.filter((r) => r.count).length,
      unmatched: rows.filter((r) => !r.count && !r.matched).length,
      overlap: rows.filter((r) => r.leads.length),
    }),
  );
}
