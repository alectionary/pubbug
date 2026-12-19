import type { Proof } from "./proof";

const roles = {
  count: /^(?:count|numerator|events|responders|successes)$/i,
  total: /^(?:total|denominator|group size|sample size|total n|n total)$/i,
  percent: /^(?:%|percent|percentage|pct\.?|percent(?:age)?\s*\(%\))$/i,
};
const integer = /^(?:\d{1,12}|\d{1,3}(?:,\d{3}){1,3})$/;
const percent = /^(\d{1,3}(?:\.\d{1,9})?)\s*(%)?$/;
const separators = ["\t","|",",",";"];
const adjusted = /\b(?:weighted|adjusted|estimated|modelled|standardized|standardised|imputed|approximate)\b/i;

function fields(line: string, separator: string) {
  const clean = separator === "|" ? line.replace(/^\||\|$/g,"") : line;
  return clean.split(separator).map(cell => cell.trim().replace(/^"([^"]*)"$/,"$1"));
}

function columns(line: string) {
  const separator = separators.find(value => line.includes(value));
  if (!separator) return;
  const cells = fields(line,separator);
  if (cells.length < 3 || adjusted.test(line)) return;
  function one(role: keyof typeof roles) {
    const indices = cells.flatMap((cell,i) => roles[role].test(cell) ? [i] : []);
    return indices.length === 1 ? indices[0] : undefined;
  }
  const count = one("count");
  const total = one("total");
  const percentage = one("percent");
  if (count === undefined || total === undefined || percentage === undefined) return;
  return {count,total,percentage,separator,width:cells.length,labels:cells,rows:[] as SourceRow[]};
}

type SourceRow = {line:number; cells:string[]; above?:string};
export type SourceTable = {labels:string[]; rows:SourceRow[]; active:number; unit:"line" | "row"};
type TableReading = {excerpt: string; position: number; line: number; proof: Proof; limit: string; table: SourceTable};

export function tablePercentages(text: string) {
  const results: TableReading[] = [];
  if (!/[\t|,;]/.test(text)) return results;
  let header: ReturnType<typeof columns>;
  let previousLine = "";
  let qualified = false;
  let offset = 0;
  let lineNo = 0;
  for (const raw of text.split("\n")) {
    lineNo++;
    const line = raw.trim();
    const prior = previousLine;
    previousLine = line;
    const position = offset + raw.indexOf(line);
    offset += raw.length + 1;
    if (line.length > 400 || !line) {
      header = undefined;
      continue;
    }
    const next = columns(line);
    if (next) {
      header = next;
      qualified = prior.length <= 200 && adjusted.test(prior);
      continue;
    }
    if (!header) continue;
    const cells = fields(line,header.separator);
    if (cells.length !== header.width || cells.some(cell => Object.values(roles).some(role => role.test(cell)))) {
      header = undefined;
      continue;
    }
    if (header.separator === "|" && cells.every(cell => /^:?-{2,}:?$/.test(cell))) continue;
    header.rows.push({line:lineNo, cells});
    const numerator = cells[header.count] ?? "";
    const denominator = cells[header.total] ?? "";
    const match = percent.exec(cells[header.percentage] ?? "");
    const reported = match?.[1];
    if (!integer.test(numerator) || !integer.test(denominator) || !reported) continue;
    const count = Number(numerator.replaceAll(",",""));
    const total = Number(denominator.replaceAll(",",""));
    if (!total || count > total || Number(reported) > 100) continue;
    const proof: Proof = {method:"percent", operator:"=", inputs:[count,total],reported};
    const limit = !match[2] && Number(reported) > 0 && Number(reported) <= 1
      ? "Confirm whether this column gives proportions or percentages."
      : qualified || adjusted.test(line) ? "This row may use weighting or adjustment." : "";
    const table: SourceTable = {labels:header.labels, rows:header.rows, active:header.rows.length-1, unit:"line"};
    results.push({excerpt:line,position,line:lineNo,proof,limit,table});
  }
  return results;
}

const f1Column = /^f[- ]?1(?:[- ]?score)?$/i;
const probability = /^(0?\.\d{1,9}|1\.0{1,9})(?:\s*±\s*(0?\.\d{1,9}|1\.0{1,9}))?$/;
const differentSummary = /\b(?:median|quartiles?|percentiles?|different (?:averaging )?weights|unequal weights|macro|micro|weighted)\b|^(?:SD|SE|variance|standard (?:deviations?|errors?))\b/i;

function metricHeader(raw:string) {
  if (!/\bf[- ]?1/i.test(raw)) return;
  const separator = separators.find(value=>raw.includes(value));
  if (!separator) return;
  const labels = fields(raw.trim(),separator);
  const position = (pattern:RegExp) => {
    const matches = labels.flatMap((label,index)=>pattern.test(label) ? [index] : []);
    return matches.length === 1 ? matches[0] : undefined;
  };
  const precision = position(/^precision$/i);
  const recall = position(/^recall$/i);
  const f1 = position(f1Column);
  if (precision === undefined || recall === undefined || f1 === undefined) return;
  return {labels,separator,precision,recall,f1};
}

export function tableF1(text:string) {
  const results: TableReading[] = [];
  if (!/\bf[- ]?1/i.test(text)) return results;
  const lines = text.split("\n");
  let offset = 0;
  let header: ReturnType<typeof metricHeader>;
  let labels: string[] = [];
  let extra = 0;
  let rows: SourceRow[] = [];
  let qualified = false;
  for (const [index, raw] of lines.entries()) {
    const excerpt = raw.trim();
    const position = offset + raw.indexOf(excerpt);
    offset += raw.length + 1;
    if (!excerpt || raw.length > 400) {
      header = undefined;
      continue;
    }
    const next = metricHeader(raw);
    if (next) {
      header = next;
      labels = header.labels;
      rows = [];
      extra = 0;
      qualified = differentSummary.test(lines[index-1]?.trim() ?? "") || differentSummary.test(excerpt);
      continue;
    }
    if (!header) continue;
    const {separator,precision,recall,f1} = header;
    const cells = fields(separator === "\t" ? raw.trimEnd() : excerpt,separator);
    if (separator === "|" && cells.every(cell => /^:?-{2,}:?$/.test(cell))) continue;
    const unlabelled = separator === "\t" && Math.min(precision,recall,f1) === 0;
    if (!rows.length && unlabelled && cells.length > labels.length) {
      const prefix = cells.slice(0,cells.length-labels.length);
      if (prefix.length > 2 || !prefix.every(cell=>/^[A-Za-z][\w .()/-]*$/.test(cell))) {
        header = undefined;
        continue;
      }
      extra = prefix.length;
      labels = [...(extra === 2 ? ["Group","Label"] : ["Label"]), ...labels];
    }
    if (cells.length < labels.length && extra && labels.at(-1)?.toLowerCase() === "auc" && cells.length === labels.length-1) cells.push("");
    if (cells.length !== labels.length || (extra && cells.slice(0,extra).some(cell=>cell && !/^[A-Za-z][\w .()/-]*$/.test(cell)))) {
      header = undefined;
      continue;
    }
    const previous = rows.at(-1);
    const line = index+1;
    const above = extra === 2 && !cells[0] && cells[1] ? previous?.cells[0] : undefined;
    rows.push({line,cells,...(above ? {above} : {})});
    if (extra && (!cells[extra-1] || !cells[0] && !above)) continue;
    const p = probability.exec(cells[precision+extra] ?? "");
    const r = probability.exec(cells[recall+extra] ?? "");
    const score = probability.exec(cells[f1+extra] ?? "");
    if (!p?.[1] || !r?.[1] || !score?.[1]) continue;
    const places = p[1].split(".")[1]?.length;
    if (!places || places !== r[1].split(".")[1]?.length) continue;
    if (Boolean(p[2]) !== Boolean(r[2]) || Boolean(p[2]) !== Boolean(score[2])) continue;
    const proof: Proof = {method:"f1Bound",operator:"=",inputs:[Number(p[1]),Number(r[1]),places],reported:score[1]};
    const limit = qualified || differentSummary.test(excerpt)
      ? "Confirm that all three columns use means with the same weights."
      : !Number(p[1]) || !Number(r[1]) ? "Check how undefined precision or recall was handled." : "";
    results.push({position,line,excerpt,proof,limit,table:{labels,rows,active:rows.length-1,unit:"line"}});
  }
  return results;
}
