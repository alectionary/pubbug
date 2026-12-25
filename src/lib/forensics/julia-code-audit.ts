import type { CodeAuditFinding } from "./code-audit";

const JULIA_EXT_RE = /\.jl$/i;

function stripJuliaCommentsPreserveLines(content: string): string[] {
  const out: string[] = [];
  let current = "";
  let blockDepth = 0;
  let inString = false;
  let escaped = false;

  for (let i = 0; i < content.length; i++) {
    const ch = content[i] ?? "";
    const next = content[i + 1] ?? "";

    if (ch === "\n") {
      out.push(current);
      current = "";
      inString = false;
      escaped = false;
      continue;
    }

    if (blockDepth > 0) {
      if (ch === "#" && next === "=") {
        blockDepth++;
        i++;
      } else if (ch === "=" && next === "#") {
        blockDepth--;
        i++;
      }
      continue;
    }

    if (inString) {
      current += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === "#" && next === "=") {
      blockDepth = 1;
      i++;
      continue;
    }
    if (ch === "#") {
      while (i + 1 < content.length && content[i + 1] !== "\n") {
        i++;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    }
    current += ch;
  }
  out.push(current);
  return out;
}

export function isJuliaFile(name: string, content: string): boolean {
  if (JULIA_EXT_RE.test(name)) return true;
  if (!name.includes(".")) {
    return /\b(?:using\s+(?:MLJ|StatsBase|DataFrames|Distributions|Random)|Random\.seed!\s*\()/.test(
      content,
    );
  }
  return false;
}

export function auditJuliaCodeFile(file: {
  name: string;
  content: string;
}): CodeAuditFinding[] {
  if (!isJuliaFile(file.name, file.content)) return [];
  const findings: CodeAuditFinding[] = [];
  const lines = stripJuliaCommentsPreserveLines(file.content);

  const splitLines: number[] = [];
  const fullScores = new Set<string>();
  const pSelectVars = new Set<string>();
  let hasSeed = false;
  let hasFunctionDef = false;
  let firstRngLine: { line: number; code: string } | null = null;
  let inSeedLoop = false;
  let seedLoopDepth = 0;

  for (let i = 0; i < lines.length; i++) {
    const code = (lines[i] ?? "").trim();
    if (!code) continue;
    if (
      /\b(?:partition|splitobs|StratifiedKFold|Holdout|CV)\s*\(/.test(code) ||
      /\btrain_test_split\s*\(/.test(code)
    ) {
      splitLines.push(i);
    }
    if (
      /\b(?:Random\.seed!|seed!|MersenneTwister|Xoshiro|StableRNG|TaskLocalRNG)\s*\(/.test(code)
    ) {
      hasSeed = true;
    }
    if (/^\s*(?:function\s+[a-zA-Z_]|module\s+[a-zA-Z_])/.test(code)) {
      hasFunctionDef = true;
    }
  }

  for (let i = 0; i < lines.length; i++) {
    const code = (lines[i] ?? "").trim();
    if (!code) continue;

    const upcomingSplit = splitLines.find((s) => s > i);
    if (upcomingSplit !== undefined) {
      if (
        /\b(?:fit\s*\(\s*(?:ZScoreTransform|UnitRangeTransform|PCA|MultivariateStats\.PCA)|standardize\s*\()/.test(
          code,
        ) &&
        !/\b(?:train|tr_idx|training)\b/i.test(code)
      ) {
        findings.push({
          id: `julia-presplit-${file.name}-${i + 1}`,
          file: file.name,
          line: i + 1,
          rule: "julia_presplit_preprocess",
          severity: "CRITICAL",
          title: "Julia preprocessing/PCA fit before train/test split (data leakage)",
          snippet: code.slice(0, 160),
          explanation: `Standardization or PCA transformation at line ${i + 1} is fit on the full dataset before splitting at line ${upcomingSplit + 1}, leaking test-fold distribution statistics into training features.`,
        });
      }
    }

    const assigned = code.match(/^([a-zA-Z]\w*)\s*=(?!=)/)?.[1];
    if (assigned) {
      fullScores.delete(assigned);
      pSelectVars.delete(assigned);
      if (/^\w+\s*=\s*\w+\s*\(\s*X\s*,\s*y\s*\)\s*$/.test(code)) {
        fullScores.add(assigned);
      }
    }
    const selMatch = code.match(
      /^([a-zA-Z]\w*)\s*=\s*(?:findall\s*\()?\s*(p|pval|pvals|p_val|p_values)\s*\.?<\s*0?\.\d+/i,
    );
    if (selMatch?.[1] && selMatch[2] && fullScores.has(selMatch[2])) {
      pSelectVars.add(selMatch[1]);
    }
    if (
      splitLines.length > 0 && pSelectVars.size > 0 &&
      /\b(?:machine|fit!|evaluate!|evaluate|lm|glm)\s*\(/.test(code)
    ) {
      for (const sv of pSelectVars) {
        if (new RegExp(`\\b${sv}\\b`).test(code)) {
          findings.push({
            id: `julia-double-dip-${file.name}-${i + 1}`,
            file: file.name,
            line: i + 1,
            rule: "julia_circular_feature_selection",
            severity: "CRITICAL",
            title: "Circular p-value feature selection passed to Julia model/CV (double-dipping)",
            snippet: code.slice(0, 160),
            explanation: `Feature mask/indices \`${sv}\` were selected using p-values computed from X and y without a row subset and passed into model fitting/evaluation at line ${i + 1}. Supervised feature selection must occur inside each training fold.`,
          });
          break;
        }
      }
    }

    if (/\bfor\s+\w*seed\w*\s+(?:in|=)\s+/i.test(code)) {
      inSeedLoop = true;
      seedLoopDepth = 1;
    } else if (inSeedLoop) {
      if (/\b(?:for|while|if|function|let|begin)\b/.test(code)) {
        seedLoopDepth++;
      }
      if (/\bRandom\.seed!\s*\(/.test(code)) {
        findings.push({
          id: `julia-seed-loop-${file.name}-${i + 1}`,
          file: file.name,
          line: i + 1,
          rule: "julia_seed_scan_loop",
          severity: "HIGH",
          title: "Julia `Random.seed!` called inside seed-scanning loop",
          snippet: code.slice(0, 160),
          explanation: `Calling \`Random.seed!\` inside a seed-iterating loop at line ${i + 1} can mask seed-hacking if only favorable seeds are retained; report aggregate distributions across all seeds.`,
        });
        inSeedLoop = false;
      }
      if (/^\s*end\b/.test(code)) {
        seedLoopDepth--;
        if (seedLoopDepth <= 0) inSeedLoop = false;
      }
    }

    if (
      !firstRngLine &&
      /\b(?:rand|randn|randexp|sample|shuffle|shuffle!)\s*\(/.test(code) &&
      !/^\s*(?:function|module|struct)\b/.test(code)
    ) {
      firstRngLine = { line: i + 1, code };
    }
  }

  if (!hasSeed && firstRngLine && !hasFunctionDef) {
    findings.push({
      id: `julia-unseeded-rng-${file.name}-${firstRngLine.line}`,
      file: file.name,
      line: firstRngLine.line,
      rule: "julia_unseeded_rng",
      severity: "MEDIUM",
      title: "Julia stochastic sampling without explicit RNG seed",
      snippet: firstRngLine.code.slice(0, 160),
      explanation: `Random sampling at line ${firstRngLine.line} has no \`Random.seed!(...)\` or explicit seeded RNG (\`Xoshiro\`, \`MersenneTwister\`, \`StableRNG\`), making simulation outputs non-reproducible across runs.`,
    });
  }

  return findings;
}
