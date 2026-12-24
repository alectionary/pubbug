import { counts } from "../../../public/standard/0.2/counts.mjs";
import { calculate } from "../proof";

export const sampleResult = "3 of 8 (75.0%) responded.";

export const percentagePattern = /(?<![\w.,/+−–-])((?:\d,\d{3},\d{3}|\d{1,3},\d{3}|\d{1,7}))\s*(?:\/|\b(?:out\s+)?of\b)\s*((?:\d,\d{3},\d{3}|\d{1,3},\d{3}|\d{1,7}))\s*\(\s*(\d{1,3}(?:\.\d{1,6})?)\s*%\s*\)/gi;

export function checkPercentage(text: string, prefix = "") {
  if (!text.trim()) return { message: "Enter a result like 3 of 8 (75.0%)." };
  if (text.length > 2000) return { message: "Use a shorter passage, up to 2,000 characters." };
  const matches = [...text.matchAll(percentagePattern)];
  const match = matches[0];
  if (!match) return { message: "Use whole counts and a percentage in parentheses, like 3 of 8 (75.0%)." };
  if (matches.length > 1) return { message: "Check one result at a time, or open the private draft checker for the full passage." };
  const count = Number(match[1]?.replaceAll(",",""));
  const total = Number(match[2]?.replaceAll(",",""));
  const reported = match[3] ?? "";
  if (!total) return { message: "The total must be greater than zero." };
  if (count > total) return { message: "The count can’t be greater than the total." };
  if (Number(reported) > 100) return { message: "The reported percentage must be between 0 and 100." };
  const reading = counts(prefix + text).find(item => item.position === prefix.length + match.index);
  if (reading?.status === "context") return { message: "This looks like a bound or approximation. Use exact counts to check the percentage." };
  if (reading?.truncated) return { message: "Dropping extra digits gives the reported percentage. Check how the authors rounded it." };
  const result = calculate({method:"percent", operator:"=", inputs:[count,total], reported});
  const places = Math.max(1, reported.split(".")[1]?.length ?? 0);
  const value = 100 * count / total;
  const rounded = value.toFixed(places);
  const suggestion = (Number(rounded) === 0 && value > 0) || (Number(rounded) === 100 && value < 100)
    ? value.toFixed(6)
    : rounded;
  const start = match.index + match[0].lastIndexOf(reported);
  return {
    message: result.mismatch ? "Check the percentage" : "The percentage matches",
    calculation: {
      mismatch: result.mismatch,
      formula: result.formula,
      reported,
      suggestion,
      display: Number(result.result) === value ? "= " + result.result : "≈ " + result.result,
      corrected: text.slice(0, start) + suggestion + text.slice(start + reported.length),
    },
  };
}
