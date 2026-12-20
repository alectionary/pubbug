import { runGrimScan, runGrimSummary } from "../forensics/grim";
import { checkNumbers } from "../forensics/numbers";
import { runStatCheckSummary } from "../forensics/statcheck";
import { calculate, methods, type Proof } from "../proof";
import { contextLimit, statisticProof } from "../studio-evidence";

export type CalculationMatch = {
  where?: string;
  label: string;
  quote: string;
  reason: string;
  advice: string;
};

export type CalculationReview = {
  matches: CalculationMatch[];
  inconclusive: number;
};

type Run = <T>(name: string, scan: () => T, fallback: T) => T;

export function reviewCalculations(text: string, run: Run = (_, scan) => scan()) {
  const matches: (CalculationMatch & { position: number })[] = [];
  const seen = new Set<string>();
  let inconclusive = 0;

  function record(quote: string, position: number, proof: Proof | undefined, advice: string) {
    const key = JSON.stringify(proof ?? quote);
    if (seen.has(key)) return;
    seen.add(key);
    if (!proof || position < 0 || contextLimit(text, position, quote.length, proof.method)) {
      inconclusive++;
      return;
    }
    const { method, inputs, reported } = proof;
    let replay;
    try {
      replay = calculate(proof);
    } catch {
      inconclusive++;
      return;
    }
    if (replay.mismatch || replay.inconclusive ||
      (method === "ciBound" && [Number(reported), ...inputs].some(value => value <= 0))) {
      inconclusive++;
      return;
    }
    const label = methods[method][0];
    const reason = method === "percent" ? Number(Number(replay.result).toPrecision(6)) + "% from the counts"
      : method === "product" ? "Multiplication gives " + replay.result
      : method === "ciBound" ? "Estimate fits the interval"
      : method === "frequency" ? "Fits a whole number of people"
      : method === "grim" ? "Possible with whole-number scores"
      : "Recalculated p ≈ " + Number(Number(replay.result).toPrecision(5));
    matches.push({ label, quote, reason, advice, position });
  }

  const numbers = run("numbers", () => checkNumbers(text), []);
  const numberChecks = numbers.filter(row => row.mismatch);
  for (const row of numbers) {
    if (!row.mismatch) record(row.excerpt, text.indexOf(row.excerpt), row.proof, row.assumption);
  }
  const statChecks = run("statcheck", () => runStatCheckSummary(text, (s, position) => {
    if (s.isError) return;
    const tail = s.testType === "F" || s.testType === "chi2" ? "an upper-tail" : "a two-sided";
    record(s.rawMatch, position, statisticProof(s), "Assumes " + tail + " test without adjustments.");
  }).findings, []);
  const grimChecks = run("grim", () => {
    const findings = runGrimScan(text);
    const flaggedMeans = new Set(findings.map(row => row.rawMatch));
    runGrimSummary(text, (quote, reported, n, position) => {
      if (!flaggedMeans.has(quote)) {
        record(quote, position, { method: "grim", inputs: [n], reported, operator: "=" },
          "Assumes one whole-number score per person.");
      }
    });
    return findings;
  }, []);
  const calculationReview: CalculationReview = {
    matches: matches.toSorted((a, b) => a.position - b.position).map(({ position: _, ...match }) => match),
    inconclusive,
  };
  return { numbers, numberChecks, statChecks, grimChecks, calculationReview };
}
