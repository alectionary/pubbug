export interface GrimFinding {
  id: string;
  rawMatch: string;
  mean: number;
  n: number;
  decimals: number;
  nearestPossibleLow: number;
  nearestPossibleHigh: number;
  severity: "HIGH" | "MEDIUM";
  explanation: string;
}

export function checkGrimSingle(
  mean: number,
  n: number,
  decimals = 2,
): { possible: boolean; low: number; high: number } {
  if (!Number.isInteger(n) || n <= 0 || n >= Math.pow(10, decimals)) {
    return { possible: true, low: mean, high: mean };
  }
  const scaled = mean * n;
  const floorInt = Math.floor(scaled);
  const ceilInt = Math.ceil(scaled);
  const factor = Math.pow(10, decimals);
  const low = Math.round((floorInt / n) * factor) / factor;
  const high = Math.round((ceilInt / n) * factor) / factor;
  const tol = 0.5 / factor + 1e-9;
  const matchesFloor = Math.abs(floorInt / n - mean) <= tol;
  const matchesCeil = Math.abs(ceilInt / n - mean) <= tol;
  return {
    possible: matchesFloor || matchesCeil,
    low,
    high,
  };
}

export function runGrimSummary(
  text: string,
  visit?: (rawMatch: string, mean: string, n: number, position: number) => void,
): {
  checked: number;
  consistent: number;
  findings: GrimFinding[];
} {
  const findings: GrimFinding[] = [];
  const seen = new Set<string>();
  const value = String.raw`\b(?:M|mean)\s*=\s*(\d+\.\d{2})\b(?!\s*[%％])`;
  const sample = String.raw`\bn\s*=\s*(\d{1,2})\b(?![.,]\d|[ \u2009\u00a0\u202f'’]\d{3}|\s*[-–−/]\s*\d)`;
  const gap = String.raw`(?:(?!\b(?:M|mean|N)\s*=)[^.;\n]){0,40}`;
  const pair = new RegExp(`${value}${gap}${sample}|${sample}${gap}${value}`, "gi");
  for (const m of text.matchAll(pair)) {
    const meanStr = m[1] ?? m[4];
    const nStr = m[2] ?? m[3];
    if (!meanStr || !nStr) continue;
    const mean = parseFloat(meanStr);
    const n = parseInt(nStr, 10);
    if (n < 2 || n > 99) continue;
    const key = `${meanStr}:${n}`;
    visit?.(m[0], meanStr, n, m.index);
    if (seen.has(key)) continue;
    seen.add(key);
    const result = checkGrimSingle(mean, n, 2);
    if (!result.possible) {
      findings.push({
        id: `grim-${findings.length + 1}`,
        rawMatch: m[0].trim(),
        mean,
        n,
        decimals: 2,
        nearestPossibleLow: result.low,
        nearestPossibleHigh: result.high,
        severity: "HIGH",
        explanation: `For an integer scale with N = ${n}, mean M = ${meanStr} is mathematically impossible (closest possible integer-sum means are ${result.low.toFixed(2)} and ${result.high.toFixed(2)}).`,
      });
    }
  }

  return {
    checked: seen.size,
    consistent: Math.max(0, seen.size - findings.length),
    findings,
  };
}

export function runGrimScan(text: string): GrimFinding[] {
  return runGrimSummary(text).findings;
}
