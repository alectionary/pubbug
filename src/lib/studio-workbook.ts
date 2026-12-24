import type {SourceTable} from "./studio-tables";

export const figureDoi = "10.1038/s41467-024-49308-8";
export const workbookLink = "https://pmc-oa-opendata.s3.amazonaws.com/PMC11156665.1/41467_2024_49308_MOESM3_ESM.xlsx";
const heading = "Row\tC La-Cu HS (eV)\tD La-Cu HS (counts)\tE Cu HS (eV)\tF Cu HS (counts)";

const fixed = new Intl.NumberFormat("en-US",{maximumFractionDigits:8});
export function displayReading(value:number) {
  return fixed.format(value);
}

export function workbookText(rows: number[][]) {
  return [
    "Figure 1G · Feng et al. (2024) · Adapted as TSV under https://creativecommons.org/licenses/by/4.0/",
    workbookLink,
    heading,
    ...rows.map((row,i) => [i+2,...row].join("\t")),
  ].join("\n");
}

export function inspectWorkbook(paper: {doi: string; text: string}) {
  if (paper.doi.toLowerCase() !== figureDoi) return;
  const lines = paper.text.split("\n");
  if (lines[1] !== workbookLink || lines[2] !== heading || lines.length !== 504) return;
  const rows: [number,number,number,number][] = [];
  for (const [index,line] of lines.slice(3).entries()) {
    const cells = line.split("\t");
    if (cells.length !== 5 || !cells.every(cell => /^-?\d{1,12}(?:\.\d{1,10})?$/.test(cell))) return;
    const [,c,d,e,f] = cells.map(Number);
    if (cells[0] !== String(index + 2) || c === undefined || d === undefined || e === undefined || f === undefined) return;
    rows.push([c,d,e,f]);
  }
  const first = rows[0];
  if (!first) return;
  const energyGap = first[0] - first[2];
  const intensityGap = first[1] - first[3];
  const energyCount = rows.filter(([c,,e]) => Math.abs(c-e-energyGap) < 1e-6).length;
  const intensityCount = rows.filter(([,d,,f]) => Math.abs(d-f-intensityGap) < 1e-6).length;
  const summary = `In the loaded Figure 1G data, ${energyCount} of ${rows.length} rows have a C − E difference of ${displayReading(energyGap)} eV. In ${intensityCount} of ${rows.length} rows, D − F is ${displayReading(intensityGap)} counts. Differences are compared with the first row to within 0.000001 in each column’s units.`;
  const limitation = "These are row-by-row comparisons. Check the figure legend and methods for display shifts before interpreting the offsets.";
  const table: SourceTable = {
    labels: heading.split("\t").slice(1),
    rows: rows.map((row,i)=>({line:i+2,cells:row.map(displayReading)})),
    active:0,
    unit:"row",
  };
  return {rows,energyCount,intensityCount,energyGap,intensityGap,summary,limitation,table};
}

export type WorkbookComparison = NonNullable<ReturnType<typeof inspectWorkbook>>;
