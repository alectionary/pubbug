/**
 * Clean-Room Bounded Discrete-Scale Sample Feasibility (CLOSURE) Core
 *
 * Specification & Provenance: `docs/clean-room/closure-wasm-spec.md`
 * Spec ID: `PUBBUG-SPEC-CLOSURE-WASM-001` (`REQ-CL-01` through `REQ-CL-09`)
 * License: MIT (PubBug original implementation)
 *
 * Browser- and Node-safe core module (zero `node:*` imports, zero external deps):
 * - Hosts the standard `WebAssembly.instantiate` WASM runtime binding when
 *   `closure.wasm` bytes are provided.
 * - Provides an exact clean-room pure-TypeScript fallback implementing the
 *   identical `REQ-CL-01`..`REQ-CL-08` math (with `BigInt` exact rational
 *   rounding) when `closure.wasm` is not compiled on the current host.
 */

export const CLOSURE_ABI_VERSION = 1;

export const STATUS_FEASIBLE = 1;
export const STATUS_IMPOSSIBLE = 0;
export const STATUS_BUDGET_EXCEEDED = -1;
export const STATUS_INVALID_INPUT = -2;

export type ClosureStatus =
  | typeof STATUS_FEASIBLE
  | typeof STATUS_IMPOSSIBLE
  | typeof STATUS_BUDGET_EXCEEDED
  | typeof STATUS_INVALID_INPUT;

export const ROUNDING_HALF_AWAY_FROM_ZERO = 0;
export const ROUNDING_HALF_TO_EVEN = 1;
export const ROUNDING_BOTH = 2;

export type ClosureRoundingMode =
  | typeof ROUNDING_HALF_AWAY_FROM_ZERO
  | typeof ROUNDING_HALF_TO_EVEN
  | typeof ROUNDING_BOTH;

export const SD_SAMPLE = 0;
export const SD_POPULATION = 1;
export const SD_BOTH = 2;

export type ClosureSdMode =
  | typeof SD_SAMPLE
  | typeof SD_POPULATION
  | typeof SD_BOTH;

export const DEFAULT_MAX_NODES = 500_000;
export const MAX_SCALE_WIDTH = 64;
export const MAX_SAMPLE_SIZE = 10_000;
export const MAX_DECIMALS = 6;
const ANALYZE_HEADER_LEN = 4;

export interface ClosureWasmExports {
  memory: WebAssembly.Memory;
  closure_abi_version(): number;
  closure_scratch_ptr(): number;
  closure_scratch_cap(): number;
  check_feasible(
    mean: number,
    sd: number,
    n: number,
    scaleMin: number,
    scaleMax: number,
    meanDecimals: number,
    sdDecimals: number,
    roundingMode: number,
    sdMode: number,
    maxNodes: number,
  ): number;
  analyze_bounds(
    mean: number,
    sd: number,
    n: number,
    scaleMin: number,
    scaleMax: number,
    meanDecimals: number,
    sdDecimals: number,
    roundingMode: number,
    sdMode: number,
    maxNodes: number,
    outPtr: number,
    outLen: number,
  ): number;
}

export interface ClosureQuery {
  mean: number;
  sd: number;
  n: number;
  scaleMin: number;
  scaleMax: number;
  meanDecimals: number;
  sdDecimals: number;
  roundingMode?: ClosureRoundingMode;
  sdMode?: ClosureSdMode;
  maxNodes?: number;
}

export interface ClosureBoundsResult {
  status: ClosureStatus;
  countFound: number;
  canBeUnimodal: boolean;
  nodesVisited: number;
  minCounts: number[];
  maxCounts: number[];
  backend: "wasm" | "ts-fallback";
}

export interface FourWayClosureResult {
  allImpossible: boolean;
  anyFeasible: boolean;
  anyBudgetExceeded: boolean;
  anyInvalid: boolean;
  statuses: {
    halfUpSample: ClosureStatus;
    halfEvenSample: ClosureStatus;
    halfUpPopulation: ClosureStatus;
    halfEvenPopulation: ClosureStatus;
  };
  backend: "wasm" | "ts-fallback";
}

let activeWasm: ClosureWasmExports | null = null;

/**
 * Instantiate the compiled `closure.wasm` binary via standard `WebAssembly.instantiate`
 * (`REQ-CL-09`, zero external dependencies).
 */
export async function instantiateClosureWasmBytes(
  wasmBytes: BufferSource,
): Promise<ClosureWasmExports> {
  const { instance } = await WebAssembly.instantiate(wasmBytes, {});
  const raw = instance.exports as Partial<ClosureWasmExports>;
  if (
    !(raw.memory instanceof WebAssembly.Memory) ||
    typeof raw.closure_abi_version !== "function" ||
    typeof raw.closure_scratch_ptr !== "function" ||
    typeof raw.closure_scratch_cap !== "function" ||
    typeof raw.check_feasible !== "function" ||
    typeof raw.analyze_bounds !== "function"
  ) {
    throw new Error("closure.wasm is missing required C-ABI exports.");
  }
  const version = raw.closure_abi_version();
  if (version !== CLOSURE_ABI_VERSION) {
    throw new Error(
      `Unsupported closure.wasm ABI version ${version} (expected ${CLOSURE_ABI_VERSION}).`,
    );
  }
  const exportsObj = raw as ClosureWasmExports;
  activeWasm = exportsObj;
  return exportsObj;
}

export function getLoadedClosureWasm(): ClosureWasmExports | null {
  return activeWasm;
}

export function clearLoadedClosureWasm(): void {
  activeWasm = null;
}

export function getClosureEngineBackend(): "wasm" | "ts-fallback" {
  return activeWasm ? "wasm" : "ts-fallback";
}

function toClosureStatus(code: number): ClosureStatus {
  if (
    code === STATUS_FEASIBLE ||
    code === STATUS_IMPOSSIBLE ||
    code === STATUS_BUDGET_EXCEEDED ||
    code === STATUS_INVALID_INPUT
  ) {
    return code;
  }
  return STATUS_INVALID_INPUT;
}

// ============================================================================
// Pure-TypeScript Exact Clean-Room Implementation (REQ-CL-01..REQ-CL-08)
// Mirrors wasm/closure/src/lib.rs bit-for-bit using standard BigInt arithmetic.
// ============================================================================

type RoundingSingle = 0 | 1;
type SdSingle = 0 | 1;

function pow10Big(d: number): bigint {
  let p = 1n;
  for (let i = 0; i < d; i++) p *= 10n;
  return p;
}

function divFloorPos(a: bigint, b: bigint): bigint {
  const q = a / b;
  const r = a % b;
  return r < 0n ? q - 1n : q;
}

function divCeilPos(a: bigint, b: bigint): bigint {
  const q = a / b;
  const r = a % b;
  return r > 0n ? q + 1n : q;
}

/** Exact rational rounding of `num / den` (`den > 0`) to nearest integer (`REQ-CL-01`). */
export function roundRationalExact(
  num: bigint,
  den: bigint,
  mode: RoundingSingle,
): bigint {
  const neg = num < 0n;
  const absNum = neg ? -num : num;
  const q = absNum / den;
  const r = absNum % den;
  const twoR = r * 2n;
  let mag: bigint;
  if (twoR < den) {
    mag = q;
  } else if (twoR > den) {
    mag = q + 1n;
  } else if (mode === ROUNDING_HALF_AWAY_FROM_ZERO) {
    mag = q + 1n;
  } else {
    mag = q % 2n === 0n ? q : q + 1n;
  }
  return neg ? -mag : mag;
}

/**
 * Check whether at least one integer sum `L in [N*scaleMin, N*scaleMax]`
 * rounds to `mean` at `meanDecimals` under either rounding convention (`REQ-CL-01`).
 */
export function passesGrimBounded(
  mean: number,
  meanDecimals: number,
  n: number,
  scaleMin: number,
  scaleMax: number,
): boolean {
  if (
    !Number.isFinite(mean) ||
    !Number.isInteger(n) ||
    n < 2 ||
    !Number.isInteger(meanDecimals) ||
    meanDecimals < 0 ||
    meanDecimals > MAX_DECIMALS ||
    !Number.isInteger(scaleMin) ||
    !Number.isInteger(scaleMax) ||
    scaleMin >= scaleMax
  ) {
    return false;
  }
  const pM = pow10Big(meanDecimals);
  const mScaled = BigInt(Math.round(mean * Number(pM)));
  const nBig = BigInt(n);
  const lLo = divCeilPos(nBig * (2n * mScaled - 1n), 2n * pM);
  const lHi = divFloorPos(nBig * (2n * mScaled + 1n), 2n * pM);
  const lMin = lLo > nBig * BigInt(scaleMin) ? lLo : nBig * BigInt(scaleMin);
  const lMax = lHi < nBig * BigInt(scaleMax) ? lHi : nBig * BigInt(scaleMax);
  for (let l = lMin; l <= lMax; l++) {
    if (
      roundRationalExact(l * pM, nBig, 0) === mScaled ||
      roundRationalExact(l * pM, nBig, 1) === mScaled
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Check whether reported `SD` is within the continuous Bhatia-Davis bound
 * on `[scaleMin, scaleMax]`, allowing ±0.5 ULP rounding on both `mean` and `sd` (`REQ-CL-06`).
 */
export function passesBhatiaDavisBound(
  mean: number,
  meanDecimals: number,
  sd: number,
  sdDecimals: number,
  n: number,
  scaleMin: number,
  scaleMax: number,
): boolean {
  if (
    !Number.isFinite(mean) ||
    !Number.isFinite(sd) ||
    sd < 0 ||
    !Number.isInteger(n) ||
    n < 2 ||
    scaleMin >= scaleMax
  ) {
    return false;
  }
  const epsM = 0.5 * 10 ** -meanDecimals;
  const epsS = 0.5 * 10 ** -sdDecimals;
  const mLo = Math.max(scaleMin, mean - epsM);
  const mHi = Math.min(scaleMax, mean + epsM);
  if (mLo > mHi + 1e-12) return false;
  const mid = (scaleMin + scaleMax) / 2;
  const muOpt = Math.min(mHi, Math.max(mLo, mid));
  const maxPopVar = Math.max(0, (scaleMax - muOpt) * (muOpt - scaleMin));
  const maxSampleSd = Math.sqrt((maxPopVar * n) / (n - 1));
  const sdLo = Math.max(0, sd - epsS);
  return sdLo <= maxSampleSd + 1e-9;
}

function shiftedQInterval(
  n: bigint,
  lPrime: bigint,
  sScaled: bigint,
  pS: bigint,
  rm: RoundingSingle,
  sm: SdSingle,
): [number, number] | null {
  const dVar = sm === SD_SAMPLE ? n - 1n : n;
  const b = n * dVar;
  const fourP2 = 4n * pS * pS;
  const denom = fourP2 * n;
  const l2 = lPrime * lPrime;
  const fourP2L2 = fourP2 * l2;

  const strictLo = rm === ROUNDING_HALF_TO_EVEN && sScaled % 2n !== 0n;
  const strictHi =
    rm === ROUNDING_HALF_AWAY_FROM_ZERO ||
    (rm === ROUNDING_HALF_TO_EVEN && sScaled % 2n !== 0n);

  const minFromVar = divCeilPos(l2, n);
  let qLo: bigint;
  if (sScaled === 0n) {
    qLo = minFromVar;
  } else {
    const loTerm = 2n * sScaled - 1n;
    const num = b * loTerm * loTerm + fourP2L2;
    const rawLo = strictLo ? divFloorPos(num, denom) + 1n : divCeilPos(num, denom);
    qLo = rawLo > minFromVar ? rawLo : minFromVar;
  }

  const hiTerm = 2n * sScaled + 1n;
  const hiNum = b * hiTerm * hiTerm + fourP2L2;
  const qHi = strictHi
    ? divCeilPos(hiNum, denom) - 1n
    : divFloorPos(hiNum, denom);

  if (qLo > qHi) return null;
  const maxSafe = BigInt(Number.MAX_SAFE_INTEGER);
  if (qLo > maxSafe) return null;
  const hiClamped = qHi > maxSafe ? maxSafe : qHi;
  const loNum = Number(qLo);
  const hiNumSafe = Number(hiClamped);
  return loNum <= hiNumSafe ? [loNum, hiNumSafe] : null;
}

function minSumSq(r: number, remL: number): number {
  const q = Math.floor(remL / r);
  const m = remL - r * q;
  return r * q * q + m * (2 * q + 1);
}

function maxSumSq(r: number, remL: number, a: number, b: number): number {
  const delta = remL - r * a;
  const w = b - a;
  const nB = Math.floor(delta / w);
  const rem = delta - nB * w;
  if (rem === 0) {
    const nA = r - nB;
    return nA * a * a + nB * b * b;
  }
  const nA = r - nB - 1;
  const t = a + rem;
  return nA * a * a + t * t + nB * b * b;
}

function isUnimodal(counts: Int32Array, width: number): boolean {
  let descending = false;
  for (let i = 1; i < width; i++) {
    const prev = counts[i - 1] ?? 0;
    const curr = counts[i] ?? 0;
    if (curr < prev) {
      descending = true;
    } else if (curr > prev && descending) {
      return false;
    }
  }
  return true;
}

function mergeIntervals(raw: Array<[number, number]>): Array<[number, number]> {
  if (raw.length <= 1) return raw;
  const sorted = raw.toSorted((x, y) => x[0] - y[0]);
  const out: Array<[number, number]> = [];
  for (const cur of sorted) {
    const last = out[out.length - 1];
    if (!last || cur[0] > last[1] + 1) {
      out.push([cur[0], cur[1]]);
    } else if (cur[1] > last[1]) {
      last[1] = cur[1];
    }
  }
  return out;
}

function runClosurePure(
  query: ClosureQuery,
  earlyExit: boolean,
): ClosureBoundsResult {
  const invalid: ClosureBoundsResult = {
    status: STATUS_INVALID_INPUT,
    countFound: 0,
    canBeUnimodal: false,
    nodesVisited: 0,
    minCounts: [],
    maxCounts: [],
    backend: "ts-fallback",
  };

  const { mean, sd, n, scaleMin, scaleMax, meanDecimals, sdDecimals } = query;
  const roundingMode = query.roundingMode ?? ROUNDING_BOTH;
  const sdMode = query.sdMode ?? SD_BOTH;
  const maxNodes =
    query.maxNodes && query.maxNodes > 0 ? Math.floor(query.maxNodes) : DEFAULT_MAX_NODES;

  if (
    !Number.isFinite(mean) ||
    !Number.isFinite(sd) ||
    sd < 0 ||
    !Number.isInteger(n) ||
    n < 2 ||
    n > MAX_SAMPLE_SIZE ||
    !Number.isInteger(scaleMin) ||
    !Number.isInteger(scaleMax) ||
    scaleMin >= scaleMax ||
    !Number.isInteger(meanDecimals) ||
    meanDecimals < 0 ||
    meanDecimals > MAX_DECIMALS ||
    !Number.isInteger(sdDecimals) ||
    sdDecimals < 0 ||
    sdDecimals > MAX_DECIMALS ||
    (roundingMode !== 0 && roundingMode !== 1 && roundingMode !== 2) ||
    (sdMode !== 0 && sdMode !== 1 && sdMode !== 2)
  ) {
    return invalid;
  }

  const width = scaleMax - scaleMin + 1;
  if (width < 2 || width > MAX_SCALE_WIDTH) {
    return invalid;
  }

  const pM = pow10Big(meanDecimals);
  const pS = pow10Big(sdDecimals);
  const mScaledNum = Math.round(mean * Number(pM));
  const sScaledNum = Math.round(sd * Number(pS));
  if (
    !Number.isFinite(mScaledNum) ||
    !Number.isFinite(sScaledNum) ||
    Math.abs(mScaledNum) > 1e15 ||
    sScaledNum < 0 ||
    sScaledNum > 1e15
  ) {
    return invalid;
  }

  const mScaled = BigInt(mScaledNum);
  const sScaled = BigInt(sScaledNum);
  const nBig = BigInt(n);
  const vMinBig = BigInt(scaleMin);
  const vMaxBig = BigInt(scaleMax);

  const lLoBound = divCeilPos(nBig * (2n * mScaled - 1n), 2n * pM);
  const lHiBound = divFloorPos(nBig * (2n * mScaled + 1n), 2n * pM);
  const lMin = lLoBound > nBig * vMinBig ? lLoBound : nBig * vMinBig;
  const lMax = lHiBound < nBig * vMaxBig ? lHiBound : nBig * vMaxBig;

  const rms: RoundingSingle[] =
    roundingMode === ROUNDING_HALF_AWAY_FROM_ZERO
      ? [0]
      : roundingMode === ROUNDING_HALF_TO_EVEN
        ? [1]
        : [0, 1];
  const sms: SdSingle[] =
    sdMode === SD_SAMPLE ? [0] : sdMode === SD_POPULATION ? [1] : [0, 1];

  let nodesVisited = 0;
  let budgetExceeded = false;
  let foundAny = false;
  let countFound = 0;
  let canBeUnimodal = false;
  const counts = new Int32Array(width);
  const minC = new Int32Array(width).fill(0x7fffffff);
  const maxC = new Int32Array(width);

  function recordSingle(): void {
    foundAny = true;
    countFound += 1;
    if (!earlyExit) {
      for (let i = 0; i < width; i++) {
        const c = counts[i] ?? 0;
        if (c < (minC[i] ?? 0x7fffffff)) minC[i] = c;
        if (c > (maxC[i] ?? 0)) maxC[i] = c;
      }
      if (!canBeUnimodal && isUnimodal(counts, width)) {
        canBeUnimodal = true;
      }
    }
  }

  function recordTripleRange(
    a: number,
    r: number,
    d: number,
    c2Lo: number,
    c2Hi: number,
  ): void {
    foundAny = true;
    countFound += c2Hi - c2Lo + 1;
    if (earlyExit) return;

    for (let i = 0; i < width; i++) {
      if (i < a || i > a + 2) {
        const c = counts[i] ?? 0;
        if (c < (minC[i] ?? 0x7fffffff)) minC[i] = c;
        if (c > (maxC[i] ?? 0)) maxC[i] = c;
      }
    }

    const c0Min = r - d + c2Lo;
    const c0Max = r - d + c2Hi;
    const c1Min = d - 2 * c2Hi;
    const c1Max = d - 2 * c2Lo;

    if (c0Min < (minC[a] ?? 0x7fffffff)) minC[a] = c0Min;
    if (c0Max > (maxC[a] ?? 0)) maxC[a] = c0Max;
    if (c1Min < (minC[a + 1] ?? 0x7fffffff)) minC[a + 1] = c1Min;
    if (c1Max > (maxC[a + 1] ?? 0)) maxC[a + 1] = c1Max;
    if (c2Lo < (minC[a + 2] ?? 0x7fffffff)) minC[a + 2] = c2Lo;
    if (c2Hi > (maxC[a + 2] ?? 0)) maxC[a + 2] = c2Hi;

    if (!canBeUnimodal) {
      for (let c2 = c2Lo; c2 <= c2Hi; c2++) {
        counts[a] = r - d + c2;
        counts[a + 1] = d - 2 * c2;
        counts[a + 2] = c2;
        if (isUnimodal(counts, width)) {
          canBeUnimodal = true;
          break;
        }
      }
      counts[a] = 0;
      counts[a + 1] = 0;
      counts[a + 2] = 0;
    }
  }

  function dfs(
    a: number,
    b: number,
    r: number,
    remL: number,
    qMin: number,
    qMax: number,
  ): void {
    if (budgetExceeded || (earlyExit && foundAny)) return;
    if (nodesVisited >= maxNodes) {
      budgetExceeded = true;
      return;
    }
    nodesVisited += 1;

    if (qMin > qMax) return;

    if (r === 0) {
      if (remL === 0 && qMin <= 0 && 0 <= qMax) {
        for (let i = a; i <= b; i++) counts[i] = 0;
        recordSingle();
      }
      return;
    }

    if (remL < r * a || remL > r * b) return;

    if (a === b) {
      const q = r * a * a;
      if (remL === r * a && q >= qMin && q <= qMax) {
        counts[a] = r;
        recordSingle();
        counts[a] = 0;
      }
      return;
    }

    if (b === a + 1) {
      const c1 = remL - r * a;
      const c0 = r - c1;
      const q = c0 * a * a + c1 * (a + 1) * (a + 1);
      if (q >= qMin && q <= qMax) {
        counts[a] = c0;
        counts[a + 1] = c1;
        recordSingle();
        counts[a] = 0;
        counts[a + 1] = 0;
      }
      return;
    }

    if (b === a + 2) {
      const d = remL - r * a;
      let c2Lo = Math.max(0, d - r);
      let c2Hi = Math.floor(d / 2);
      const qBase = r * a * a + (2 * a + 1) * d;
      const loFromQ = Math.ceil((qMin - qBase) / 2);
      const hiFromQ = Math.floor((qMax - qBase) / 2);
      if (loFromQ > c2Lo) c2Lo = loFromQ;
      if (hiFromQ < c2Hi) c2Hi = hiFromQ;
      if (c2Lo <= c2Hi) {
        recordTripleRange(a, r, d, c2Lo, c2Hi);
      }
      return;
    }

    if (minSumSq(r, remL) > qMax) return;
    if (maxSumSq(r, remL, a, b) < qMin) return;

    const w = b - a;
    const caMin = Math.max(0, r * (a + 1) - remL);
    const caMax = Math.min(r, Math.floor((r * b - remL) / w));
    const cbMin = Math.max(0, remL - r * (b - 1));
    const cbMax = Math.min(r, Math.floor((remL - r * a) / w));
    if (caMin > caMax || cbMin > cbMax) return;

    if (caMax - caMin <= cbMax - cbMin) {
      const aSq = a * a;
      for (let c = caMin; c <= caMax; c++) {
        counts[a] = c;
        const contrib = c * aSq;
        dfs(a + 1, b, r - c, remL - c * a, qMin - contrib, qMax - contrib);
        if (budgetExceeded || (earlyExit && foundAny)) {
          counts[a] = 0;
          return;
        }
      }
      counts[a] = 0;
    } else {
      const bSq = b * b;
      for (let c = cbMin; c <= cbMax; c++) {
        counts[b] = c;
        const contrib = c * bSq;
        dfs(a, b - 1, r - c, remL - c * b, qMin - contrib, qMax - contrib);
        if (budgetExceeded || (earlyExit && foundAny)) {
          counts[b] = 0;
          return;
        }
      }
      counts[b] = 0;
    }
  }

  for (let l = lMin; l <= lMax; l++) {
    const lPrimeBig = l - nBig * vMinBig;
    const lPrime = Number(lPrimeBig);
    const rawIntervals: Array<[number, number]> = [];
    for (const rm of rms) {
      if (roundRationalExact(l * pM, nBig, rm) === mScaled) {
        for (const sm of sms) {
          const iv = shiftedQInterval(nBig, lPrimeBig, sScaled, pS, rm, sm);
          if (iv) rawIntervals.push(iv);
        }
      }
    }
    if (rawIntervals.length > 0) {
      for (const [qMin, qMax] of mergeIntervals(rawIntervals)) {
        dfs(0, width - 1, n, lPrime, qMin, qMax);
        if (budgetExceeded || (earlyExit && foundAny)) break;
      }
    }
    if (budgetExceeded || (earlyExit && foundAny)) break;
  }

  const status: ClosureStatus = foundAny
    ? budgetExceeded && !earlyExit
      ? STATUS_BUDGET_EXCEEDED
      : STATUS_FEASIBLE
    : budgetExceeded
      ? STATUS_BUDGET_EXCEEDED
      : STATUS_IMPOSSIBLE;

  return {
    status,
    countFound,
    canBeUnimodal,
    nodesVisited,
    minCounts: foundAny
      ? Array.from(minC)
      : Array.from({ length: width }, () => 0),
    maxCounts: foundAny
      ? Array.from(maxC)
      : Array.from({ length: width }, () => 0),
    backend: "ts-fallback",
  };
}

/**
 * Early-exit CLOSURE feasibility check (`REQ-CL-08`).
 * Uses the compiled Rust->WASM module when instantiated; falls back transparently
 * to the mathematically identical clean-room pure-TS solver otherwise.
 */
export function checkClosureFeasible(query: ClosureQuery): ClosureStatus {
  const roundingMode = query.roundingMode ?? ROUNDING_BOTH;
  const sdMode = query.sdMode ?? SD_BOTH;
  const maxNodes =
    query.maxNodes && query.maxNodes > 0
      ? Math.floor(query.maxNodes)
      : DEFAULT_MAX_NODES;

  if (activeWasm) {
    const code = activeWasm.check_feasible(
      query.mean,
      query.sd,
      query.n,
      query.scaleMin,
      query.scaleMax,
      query.meanDecimals,
      query.sdDecimals,
      roundingMode,
      sdMode,
      maxNodes,
    );
    return toClosureStatus(code);
  }
  return runClosurePure(query, true).status;
}

/**
 * Bounded enumeration CLOSURE bounds analysis (`REQ-CL-08`).
 */
export function analyzeClosureBounds(query: ClosureQuery): ClosureBoundsResult {
  const roundingMode = query.roundingMode ?? ROUNDING_BOTH;
  const sdMode = query.sdMode ?? SD_BOTH;
  const maxNodes =
    query.maxNodes && query.maxNodes > 0
      ? Math.floor(query.maxNodes)
      : DEFAULT_MAX_NODES;

  if (activeWasm) {
    const width = query.scaleMax - query.scaleMin + 1;
    const ptr = activeWasm.closure_scratch_ptr();
    const cap = activeWasm.closure_scratch_cap();
    const code = activeWasm.analyze_bounds(
      query.mean,
      query.sd,
      query.n,
      query.scaleMin,
      query.scaleMax,
      query.meanDecimals,
      query.sdDecimals,
      roundingMode,
      sdMode,
      maxNodes,
      ptr,
      cap,
    );
    const status = toClosureStatus(code);
    if (status === STATUS_INVALID_INPUT || width < 2 || width > MAX_SCALE_WIDTH) {
      return {
        status: STATUS_INVALID_INPUT,
        countFound: 0,
        canBeUnimodal: false,
        nodesVisited: 0,
        minCounts: [],
        maxCounts: [],
        backend: "wasm",
      };
    }
    const view = new Int32Array(
      activeWasm.memory.buffer,
      ptr,
      ANALYZE_HEADER_LEN + 2 * width,
    );
    const minCounts: number[] = [];
    const maxCounts: number[] = [];
    for (let i = 0; i < width; i++) {
      minCounts.push(view[ANALYZE_HEADER_LEN + i] ?? 0);
      maxCounts.push(view[ANALYZE_HEADER_LEN + width + i] ?? 0);
    }
    return {
      status,
      countFound: view[1] ?? 0,
      canBeUnimodal: (view[2] ?? 0) === 1,
      nodesVisited: view[3] ?? 0,
      minCounts,
      maxCounts,
      backend: "wasm",
    };
  }

  return runClosurePure(query, false);
}

/**
 * Exhaustive 4-way check required by `REQ-CL-10` item 5:
 * Tests `{HalfAwayFromZero, HalfToEven} x {Sample SD (N-1), Population SD (N)}`.
 * `allImpossible` is `true` ONLY when all 4 combinations return `STATUS_IMPOSSIBLE` (0) within budget.
 */
export function checkClosureFourWay(
  query: Omit<ClosureQuery, "roundingMode" | "sdMode">,
): FourWayClosureResult {
  const halfUpSample = checkClosureFeasible({
    ...query,
    roundingMode: ROUNDING_HALF_AWAY_FROM_ZERO,
    sdMode: SD_SAMPLE,
  });
  const halfEvenSample = checkClosureFeasible({
    ...query,
    roundingMode: ROUNDING_HALF_TO_EVEN,
    sdMode: SD_SAMPLE,
  });
  const halfUpPopulation = checkClosureFeasible({
    ...query,
    roundingMode: ROUNDING_HALF_AWAY_FROM_ZERO,
    sdMode: SD_POPULATION,
  });
  const halfEvenPopulation = checkClosureFeasible({
    ...query,
    roundingMode: ROUNDING_HALF_TO_EVEN,
    sdMode: SD_POPULATION,
  });

  const all = [
    halfUpSample,
    halfEvenSample,
    halfUpPopulation,
    halfEvenPopulation,
  ];
  return {
    allImpossible: all.every((s) => s === STATUS_IMPOSSIBLE),
    anyFeasible: all.some((s) => s === STATUS_FEASIBLE),
    anyBudgetExceeded: all.some((s) => s === STATUS_BUDGET_EXCEEDED),
    anyInvalid: all.some((s) => s === STATUS_INVALID_INPUT),
    statuses: {
      halfUpSample,
      halfEvenSample,
      halfUpPopulation,
      halfEvenPopulation,
    },
    backend: getClosureEngineBackend(),
  };
}
