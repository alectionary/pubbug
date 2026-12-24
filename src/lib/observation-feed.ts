import { z } from "zod";
import type { Observation, ObservedPaper } from "./paper-observations";

const hash = z.string().regex(/^[a-f0-9]{64}$/);
const numeric = z.string().regex(/^-?(?:\d{1,10}(?:\.\d{1,8})?|\.\d{1,8})$/);
const rowSchema = z.object({
  rule: z.enum(["mean_square", "coefficient", "outside", "fraction"]),
  nums: z.tuple([numeric, numeric, numeric]),
  anchor: z.string().regex(/^[a-zA-Z0-9_.:-]{1,90}$/),
  table: z.string().regex(/^Table \d{1,3}[a-z]?$/),
  page: z.int().positive(),
  row: z.int().positive(),
  cols: z.array(z.int().nonnegative()).min(1).max(3),
  subject: z.string().min(1).max(75),
});
const schema = z.object({
  pmcid: z.string().regex(/^PMC\d{5,10}$/),
  pmid: z.string().regex(/^\d{5,9}$/),
  doi: z.string().regex(/^10\.\d{4,9}\/[-._;()/:a-z0-9]+$/).max(180),
  year: z.int().min(1900).max(2100),
  title: z.string().min(5).max(650),
  journal: z.string().min(2).max(200),
  date: z.iso.date(),
  xmlHash: hash,
  pdfHash: hash,
  rows: z.array(rowSchema).min(1).max(100),
});

function unit(x: string) {
  return 10 ** -(x.split(".")[1]?.length ?? 0);
}

function observation(row: z.infer<typeof rowSchema>, paper: z.infer<typeof schema>): Observation | null {
  const { table, subject, anchor, page, nums, rule } = row;
  const [a,b,c] = nums;
  const x = Number(a), y = Number(b), third = Number(c);
  const evidence = { anchor, page, pdfHash: paper.pdfHash, date: paper.date,
    location: table + " · " + subject + " · Row " + row.row + ", col. " + ((row.cols.at(-1) ?? 0)+1) };
  if (rule === "outside") {
    if (x <= 0 || y <= 0 || third <= y || (x >= y && x <= third) || row.cols.length !== 1) return null;
    const below = x < y;
    return { ...evidence, reported: a,
      text: `The estimate of ${a} falls ${below ? "below" : "above"} its reported 95% confidence interval (${b}–${c}).`,
      calculation: below ? `${a} < ${b}` : `${a} > ${c}` };
  }
  if (y <= 0) return null;
  if (rule === "fraction") {
    if (row.cols.length !== 1 || !Number.isInteger(x) || !Number.isInteger(y) || x < 0 || x > y || third < 0 || third > 100 || Math.abs(100*x/y-third) <= 1) return null;
    const value = (100*x/y).toFixed(2);
    return { ...evidence, reported: c, text: `The table lists ${a} of ${b} as ${c}%. That fraction gives ${value}%.`,
      calculation: `100 × ${a} ÷ ${b} ≈ ${value}%` };
  }
  const ms = rule === "mean_square";
  if (new Set(row.cols).size !== 3 || (ms && (!Number.isInteger(y) || x <= 0 || third <= 0))) return null;
  const spread = ms ? 0 : unit(b);
  if (y <= spread || Math.abs(x-y*third) <= unit(a) + y*unit(c) + spread*(Math.abs(third)+unit(c))) return null;
  const value = Number((x/y).toPrecision(5)).toString();
  if (Number(value) === third) return null;
  return { ...evidence, reported: c,
    text: ms ? `The reported mean square is ${c}. Dividing the sum of squares (${a}) by the degrees of freedom (${b}) gives ${value}.`
      : `The table reports t = ${c}. Dividing the coefficient (${a}) by its standard error (${b}) gives ${value}.`,
    calculation: `${a} ÷ ${b} ≈ ${value}` };
}

export function mergeFeed(curated: ObservedPaper[], input: unknown): ObservedPaper[] {
  const combined = [...curated];
  const known = new Set(curated.flatMap(p => [p.doi.toLowerCase(), p.pmid, p.pmcid]));
  if (!Array.isArray(input)) return combined;
  for (const raw of input) {
    const parsed = schema.safeParse(raw);
    if (!parsed.success) continue;
    const paper = parsed.data;
    const { doi, pmid, pmcid, journal, title, year } = paper;
    const ids = [doi, pmid, pmcid];
    if (ids.some(id => known.has(id))) continue;
    const notes = paper.rows.map(r => observation(r, paper)).filter(n => n !== null);
    if (!notes.length || new Set(notes.map(n => n.location)).size !== notes.length) continue;
    combined.push({ doi, pmid, pmcid, journal, title, year, notes });
    ids.forEach(id => known.add(id));
  }
  return combined;
}
