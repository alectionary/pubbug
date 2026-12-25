import { generatePrngSequence } from "../forensics/supplement";

export const tolerance = 5e-9;
export const csvHash = "58a0b2b7b58396a4fbea3775ae009fd072dfd55fc7354b81381148c641820fd9";
export const extract = "/spectra.csv.gz";

export type Reading = {
  day: number;
  row: number;
  col: "C" | "D";
  first: number;
  reading: number;
  expected: number;
  control: number;
};

export function replay(csv: string) {
  const lines = csv.trimEnd().split("\n");
  if (lines.shift() !== "day,row,B,C,D" || lines.length !== 4 * 7469) throw new Error("Incomplete CSV");
  const draws = generatePrngSequence("numpy_randn", 42, 14937).map(x => x / 2);
  const misses: Reading[] = [];
  let shifted = 0;
  let total = 0;
  const sample: Reading[] = [];
  function compare(day:number, row:number, col:Reading["col"], first:number, reading:number, index:number) {
    const expected = draws[index];
    const control = draws[index + 1];
    if (expected === undefined || control === undefined) throw new Error("Missing draw");
    if (Math.abs(reading - first - control) <= tolerance) shifted++;
    const cell = {day, row, col, first, reading, expected, control};
    if (Math.abs(reading - first - expected) > tolerance) misses.push(cell);
    if (row === 3 && col === "C") sample.push(cell);
    total++;
  }
  lines.forEach((line,i) => {
    const [day,row,a,b,c] = line.split(",").map(value => value.trim() ? Number(value) : NaN);
    if (day !== 3 * Math.floor(i / 7469) || row !== 2 + i % 7469 || a===undefined || b===undefined || c===undefined || ![a,b,c].every(Number.isFinite)) {
      throw new Error("Invalid reading");
    }
    if (row > 2 && row < 7470) compare(day,row,"C",a,b,row - 3);
    compare(day,row,"D",a,c,7467 + row - 2);
  });
  return {total, shifted, misses, sample};
}

export async function verifyExtract(bytes: Uint8Array<ArrayBuffer>) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256",bytes));
  if (Array.from(digest,x=>x.toString(16).padStart(2,"0")).join("") !== csvHash) throw new Error("Unexpected extract");
  return replay(new TextDecoder().decode(bytes));
}
