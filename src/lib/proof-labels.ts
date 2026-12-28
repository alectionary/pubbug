import { calculate, type Proof, type ProofResult } from "./proof";
import type { StatisticReading } from "./forensics/statcheck";

const probabilityTests = new Set(["t", "F", "chi2", "r", "z"]);

function roundBoundUp(value: string, places: number) {
  const [whole, fraction = ""] = value.split(".");
  if (fraction.length <= places) return value;
  const last =
    Number(whole + fraction.slice(0, places)) +
    Number(/[1-9]/.test(fraction.slice(places)));
  return String(last / 10 ** places);
}

export function statisticProof(s: StatisticReading): Proof | undefined {
  const decimal = s.rawMatch.match(/\bp\s*(?:[<>]=?|=|≤|≥)\s*(0?\.\d+)$/i)?.[1];
  if (s.reportedPlaces < 0 || s.reportedPlaces > 9) return;
  const reported = decimal ?? s.reportedP.toFixed(s.reportedPlaces);
  const inputs = [s.statistic];
  if (s.testType !== "z") inputs.push(s.df1);
  if (s.testType === "F" && s.df2 !== undefined) inputs.push(s.df2);
  return { method: s.testType, inputs, operator: s.reportedOperator, reported };
}

export function calculationLabels(
  proof: Proof,
  result: ProofResult = calculate(proof),
) {
  const { method, operator, reported } = proof;
  const percent =
    method === "percent" ||
    method === "frequency" ||
    (["accuracyRange", "ppv", "npv"].includes(method) &&
      Math.max(
        ...proof.inputs.slice(0, method === "accuracyRange" ? 2 : 3),
        Number(reported),
      ) > 1);
  const p = probabilityTests.has(method) || method === "fisher2x2";
  const printed =
    (p ? "p " : "") +
    (operator !== "=" || p ? operator + " " : "") +
    reported +
    (percent ? "%" : "");
  const places = reported.split(".")[1]?.length ?? 0;
  const exact = Number(result.result) === Number(reported);
  const computed =
    method === "f1Bound" && result.result.startsWith("≤ ")
      ? "≤ " + roundBoundUp(result.result.slice(2), Math.max(4, places + 2))
      : method === "percent" && exact
        ? Number(result.result).toFixed(places) + "%"
        : p
          ? "p ≈ " + result.result
          : percent && !result.result.includes("%")
            ? result.result.replace(/\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi, "$&%")
            : result.result;
  return { reported: printed, computed, formula: result.formula };
}
