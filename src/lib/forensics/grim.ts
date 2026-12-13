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
  reproCode: string;
}

export function checkGrimSingle(
  mean: number,
  n: number,
  decimals = 2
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

export function runGrimScan(text: string): GrimFinding[] {
  const findings: GrimFinding[] = [];
  const seen = new Set<string>();
  const patterns = [
    /\b(?:M|mean)\s*=\s*(\d+\.\d{2})\b[^.;\n]{0,40}\b(?:N|n)\s*=\s*(\d{1,2})\b/gi,
    /\b(?:N|n)\s*=\s*(\d{1,2})\b[^.;\n]{0,40}\b(?:M|mean)\s*=\s*(\d+\.\d{2})\b/gi,
  ];

  for (let pIdx = 0; pIdx < patterns.length; pIdx++) {
    for (const m of text.matchAll(patterns[pIdx])) {
      const meanStr = pIdx === 0 ? m[1] : m[2];
      const nStr = pIdx === 0 ? m[2] : m[1];
      const mean = parseFloat(meanStr);
      const n = parseInt(nStr, 10);
      if (n < 2 || n > 99) continue;
      const key = `${meanStr}:${n}`;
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
          reproCode: `const mean = ${mean}, n = ${n};\nconst low = Number((Math.floor(mean * n) / n).toFixed(2));\nconst high = Number((Math.ceil(mean * n) / n).toFixed(2));\nconst possible = Math.abs(Math.floor(mean * n) / n - mean) <= 0.005 || Math.abs(Math.ceil(mean * n) / n - mean) <= 0.005;\nreturn { mean, n, nearestPossible: [low, high], possible, discrepancyConfirmed: !possible };`,
        });
      }
    }
  }

  return findings;
}
