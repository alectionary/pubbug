import { pFromChi2, pFromF, pFromT, pFromZ } from "./stat-table";

export type MomentMatrixStatus =
  | "positive_definite"
  | "boundary_rounding_indefinite"
  | "non_psd";

export interface SymmetricEigenResult {
  eigenvalues: number[];
  eigenvectors: number[][];
  determinant: number;
  logDeterminant: number;
  conditionNumber: number;
  iterations: number;
  converged: boolean;
}

export interface MomentMatrixDiagnostics {
  dimension: number;
  isSquare: boolean;
  isSymmetric: boolean;
  maxSymmetryError: number;
  diagonalValid: boolean;
  maxDiagonalError: number;
  boundsValid: boolean;
  maxAbsOffDiagonal: number;
  eigenvalues: number[];
  minEigenvalue: number;
  maxEigenvalue: number;
  determinant: number;
  conditionNumber: number;
  roundingHalfWidth: number;
  gershgorinRoundingTolerance: number;
  status: MomentMatrixStatus;
  issues: string[];
}

export interface RangeBound {
  min: number;
  max: number;
}

export interface OlsMomentInput {
  n: number;
  variables?: readonly string[] | undefined;
  correlations?: readonly (readonly number[])[] | undefined;
  covariances?: readonly (readonly number[])[] | undefined;
  sds?: readonly number[] | undefined;
  means?: readonly number[] | undefined;
  outcome: string | number;
  predictors: readonly (string | number)[];
  corrDecimals?: number | undefined;
  sdDecimals?: number | undefined;
  meanDecimals?: number | undefined;
  perturbationSamples?: number | undefined;
}

export interface OlsPredictorEstimate {
  predictor: string;
  index: number;
  beta: number;
  seBeta: number;
  t: number;
  p: number;
  vif: number;
  tolerance: number;
  b?: number | undefined;
  seB?: number | undefined;
  linearBetaRadius: number;
  roundingEnvelope: {
    beta: RangeBound;
    seBeta: RangeBound;
    t: RangeBound;
    b?: RangeBound | undefined;
    seB?: RangeBound | undefined;
  };
}

export interface OlsInterceptEstimate {
  b0: number;
  seB0: number;
  t: number;
  p: number;
  roundingEnvelope?: {
    b0: RangeBound;
    seB0: RangeBound;
  } | undefined;
}

export interface OlsMomentResult {
  ok: boolean;
  reason?: string | undefined;
  impossibleJointMatrix: boolean;
  n: number;
  k: number;
  dfModel: number;
  dfResidual: number;
  outcome: string;
  predictors: string[];
  r2: number;
  adjR2: number;
  fStatistic: number;
  fPValue: number;
  residualSd?: number | undefined;
  maxVif: number;
  illConditioned: boolean;
  rxxTouchesSingularity: boolean;
  corrDecimals: number;
  corrHalfWidth: number;
  sdDecimals?: number | undefined;
  sdHalfWidth?: number | undefined;
  perturbationEvaluated: number;
  perturbationFeasible: number;
  r2Envelope: RangeBound;
  adjR2Envelope: RangeBound;
  fEnvelope: RangeBound;
  coefficients: OlsPredictorEstimate[];
  intercept?: OlsInterceptEstimate | undefined;
  covBeta: number[][];
  covB?: number[][] | undefined;
  diagnostics: {
    inputMatrix: MomentMatrixDiagnostics;
    jointMatrix: MomentMatrixDiagnostics;
    predictorMatrix: MomentMatrixDiagnostics;
  };
}

export interface ReportedOlsCoefficient {
  predictor: string | number;
  beta?: number | undefined;
  b?: number | undefined;
  se?: number | undefined;
  t?: number | undefined;
  p?: number | undefined;
  reportedDecimals?: number | undefined;
}

export interface ReportedOlsTable {
  coefficients?: readonly ReportedOlsCoefficient[] | undefined;
  r2?: number | undefined;
  r2Decimals?: number | undefined;
  adjR2?: number | undefined;
  adjR2Decimals?: number | undefined;
  f?: number | undefined;
  fDecimals?: number | undefined;
}

export type MomentComparisonStatus =
  | "consistent"
  | "within_rounding_envelope"
  | "ill_conditioned_inconclusive"
  | "sign_reversal"
  | "contradicts_moments";

export interface ReportedMetricComparison {
  target: string;
  metric: "beta" | "b" | "se" | "t" | "p" | "r2" | "adjR2" | "f";
  reported: number;
  reestimated: number;
  envelope: RangeBound;
  reportedHalfWidth: number;
  status: MomentComparisonStatus;
  detail: string;
}

export interface ReportedOlsComparisonResult {
  ok: boolean;
  reason?: string | undefined;
  overallStatus: MomentComparisonStatus;
  illConditioned: boolean;
  estimation: OlsMomentResult;
  comparisons: ReportedMetricComparison[];
  contradictionCount: number;
  signReversalCount: number;
}

export interface MediationMomentInput {
  n: number;
  variables?: readonly string[] | undefined;
  correlations?: readonly (readonly number[])[] | undefined;
  covariances?: readonly (readonly number[])[] | undefined;
  sds?: readonly number[] | undefined;
  means?: readonly number[] | undefined;
  x: string | number;
  mediators: readonly (string | number)[];
  y: string | number;
  covariates?: readonly (string | number)[] | undefined;
  corrDecimals?: number | undefined;
  sdDecimals?: number | undefined;
  meanDecimals?: number | undefined;
  perturbationSamples?: number | undefined;
}

export interface MediationPathEstimate {
  beta: number;
  seBeta: number;
  t: number;
  p: number;
  b?: number | undefined;
  seB?: number | undefined;
  betaEnvelope: RangeBound;
  bEnvelope?: RangeBound | undefined;
}

export interface SpecificIndirectEffect {
  mediator: string;
  a: MediationPathEstimate;
  b: MediationPathEstimate;
  indirectBeta: number;
  sobelSeBeta: number;
  aroianSeBeta: number;
  sobelZBeta: number;
  sobelPBeta: number;
  aroianZBeta: number;
  aroianPBeta: number;
  indirectBetaEnvelope: RangeBound;
  indirectB?: number | undefined;
  sobelSeB?: number | undefined;
  aroianSeB?: number | undefined;
  sobelZB?: number | undefined;
  sobelPB?: number | undefined;
  aroianZB?: number | undefined;
  aroianPB?: number | undefined;
  indirectBEnvelope?: RangeBound | undefined;
}

export interface MediationMomentResult {
  ok: boolean;
  reason?: string | undefined;
  n: number;
  x: string;
  mediators: string[];
  y: string;
  covariates: string[];
  totalEffect: MediationPathEstimate;
  directEffect: MediationPathEstimate;
  specificIndirect: SpecificIndirectEffect[];
  totalIndirectBeta: number;
  totalIndirectSeBeta: number;
  totalIndirectZBeta: number;
  totalIndirectPBeta: number;
  totalIndirectBetaEnvelope: RangeBound;
  totalIndirectB?: number | undefined;
  totalIndirectSeB?: number | undefined;
  totalIndirectZB?: number | undefined;
  totalIndirectPB?: number | undefined;
  totalIndirectBEnvelope?: RangeBound | undefined;
  cMinusCPrimeBeta: number;
  decompositionDiscrepancyBeta: number;
  cMinusCPrimeB?: number | undefined;
  decompositionDiscrepancyB?: number | undefined;
  covABeta: number[][];
  covBBeta: number[][];
  covAB?: number[][] | undefined;
  covBB?: number[][] | undefined;
  illConditioned: boolean;
}

export interface ImpliedCovarianceInput {
  n: number;
  observed: readonly (readonly number[])[];
  implied?: readonly (readonly number[])[] | undefined;
  loadings?: readonly (readonly number[])[] | undefined;
  factorCorrelations?: readonly (readonly number[])[] | undefined;
  uniquenesses?: readonly number[] | undefined;
  isCorrelation?: boolean | undefined;
  sds?: readonly number[] | undefined;
  df?: number | undefined;
  corrDecimals?: number | undefined;
}

export interface ImpliedCovarianceResult {
  ok: boolean;
  reason?: string | undefined;
  dimension: number;
  n: number;
  df?: number | undefined;
  observedCovariance: number[][];
  impliedCovariance: number[][];
  residualMatrix: number[][];
  correlationResidualMatrix: number[][];
  srmr: number;
  srmrFull: number;
  srmrOffDiagonal: number;
  maxAbsResidual: number;
  maxAbsCorrelationResidual: number;
  largestCorrelationResidualPair: {
    row: number;
    col: number;
    observed: number;
    implied: number;
    residual: number;
  };
  fMl: number;
  chi2Nm1: number;
  chi2N: number;
  pValueNm1?: number | undefined;
  pValueN?: number | undefined;
  rmsea?: number | undefined;
  rmseaN?: number | undefined;
  observedDiagnostics: MomentMatrixDiagnostics;
  impliedDiagnostics: MomentMatrixDiagnostics;
}

function getCell(matrix: readonly (readonly number[])[], i: number, j: number): number {
  const row = matrix[i];
  if (row === undefined) return Number.NaN;
  const val = row[j];
  return val === undefined ? Number.NaN : val;
}

function setCell(matrix: number[][], i: number, j: number, value: number): void {
  const row = matrix[i];
  if (row !== undefined) row[j] = value;
}

function getVec(vec: readonly number[], i: number): number {
  const val = vec[i];
  return val === undefined ? Number.NaN : val;
}

function createZeroMatrix(rows: number, cols: number): number[][] {
  return Array.from({ length: rows }, () => Array.from({ length: cols }, () => 0));
}

function createIdentityMatrix(p: number): number[][] {
  const m = createZeroMatrix(p, p);
  for (let i = 0; i < p; i++) setCell(m, i, i, 1);
  return m;
}

function cloneMatrix(matrix: readonly (readonly number[])[]): number[][] {
  return matrix.map((row) => [...row]);
}

function inferDecimalPlaces(value: number): number {
  if (!Number.isFinite(value)) return 2;
  const abs = Math.abs(value);
  if (abs === 0) return 0;
  const str = Number(abs.toPrecision(12)).toString();
  if (str.includes("e") || str.includes("E")) return 12;
  const dot = str.indexOf(".");
  return dot === -1 ? 0 : str.length - dot - 1;
}

function inferMatrixDecimals(
  matrix: readonly (readonly number[])[],
  offDiagonalOnly: boolean,
): number {
  let maxDec = 0;
  const p = matrix.length;
  for (let i = 0; i < p; i++) {
    for (let j = 0; j < p; j++) {
      if (offDiagonalOnly && i === j) continue;
      const v = getCell(matrix, i, j);
      if (!Number.isFinite(v)) continue;
      const d = inferDecimalPlaces(v);
      if (d > maxDec) maxDec = d;
    }
  }
  if (maxDec >= 9) return Number.POSITIVE_INFINITY;
  return Math.max(2, maxDec);
}

function inferVectorDecimals(values: readonly number[]): number {
  let maxDec = 0;
  for (const v of values) {
    if (!Number.isFinite(v)) continue;
    const d = inferDecimalPlaces(v);
    if (d > maxDec) maxDec = d;
  }
  if (maxDec >= 9) return Number.POSITIVE_INFINITY;
  return Math.max(2, maxDec);
}

function halfWidthFromDecimals(decimals: number): number {
  if (!Number.isFinite(decimals) || decimals <= 0) {
    return decimals === Number.POSITIVE_INFINITY ? 0 : 0.5;
  }
  return 0.5 * 10 ** -decimals;
}

export function jacobiEigenSymmetric(
  matrix: readonly (readonly number[])[],
  maxSweeps = 120,
  tol = 1e-13,
): SymmetricEigenResult {
  const p = matrix.length;
  if (p === 0) {
    return {
      eigenvalues: [],
      eigenvectors: [],
      determinant: 1,
      logDeterminant: 0,
      conditionNumber: 1,
      iterations: 0,
      converged: true,
    };
  }
  const a = createZeroMatrix(p, p);
  let scale = 0;
  for (let i = 0; i < p; i++) {
    for (let j = 0; j < p; j++) {
      const sym = 0.5 * (getCell(matrix, i, j) + getCell(matrix, j, i));
      setCell(a, i, j, sym);
      if (Math.abs(sym) > scale) scale = Math.abs(sym);
    }
  }
  const v = createIdentityMatrix(p);
  const thresholdScale = Math.max(1, scale);
  let converged = false;
  let sweep = 0;
  for (sweep = 0; sweep < maxSweeps; sweep++) {
    let maxOff = 0;
    for (let i = 0; i < p - 1; i++) {
      for (let j = i + 1; j < p; j++) {
        const absVal = Math.abs(getCell(a, i, j));
        if (absVal > maxOff) maxOff = absVal;
      }
    }
    if (maxOff <= tol * thresholdScale) {
      converged = true;
      break;
    }
    for (let i = 0; i < p - 1; i++) {
      for (let j = i + 1; j < p; j++) {
        const aij = getCell(a, i, j);
        const aii = getCell(a, i, i);
        const ajj = getCell(a, j, j);
        if (Math.abs(aij) <= 1e-15 * Math.max(1, Math.abs(aii), Math.abs(ajj))) {
          continue;
        }
        const tau = (ajj - aii) / (2 * aij);
        const t =
          tau >= 0
            ? 1 / (tau + Math.hypot(1, tau))
            : -1 / (-tau + Math.hypot(1, tau));
        const c = 1 / Math.hypot(1, t);
        const s = t * c;
        setCell(a, i, i, aii - t * aij);
        setCell(a, j, j, ajj + t * aij);
        setCell(a, i, j, 0);
        setCell(a, j, i, 0);
        for (let k = 0; k < p; k++) {
          if (k === i || k === j) continue;
          const aki = getCell(a, k, i);
          const akj = getCell(a, k, j);
          const nki = c * aki - s * akj;
          const nkj = s * aki + c * akj;
          setCell(a, k, i, nki);
          setCell(a, i, k, nki);
          setCell(a, k, j, nkj);
          setCell(a, j, k, nkj);
        }
        for (let row = 0; row < p; row++) {
          const vi = getCell(v, row, i);
          const vj = getCell(v, row, j);
          setCell(v, row, i, c * vi - s * vj);
          setCell(v, row, j, s * vi + c * vj);
        }
      }
    }
  }

  const pairs = Array.from({ length: p }, (_, idx) => ({
    value: getCell(a, idx, idx),
    vector: Array.from({ length: p }, (_row, row) => getCell(v, row, idx)),
  })).toSorted((x, y) => x.value - y.value);

  const eigenvalues = pairs.map((item) => item.value);
  const eigenvectors = pairs.map((item) => item.vector);
  let determinant = 1;
  let logDeterminant = 0;
  let allPositive = true;
  for (const lam of eigenvalues) {
    determinant *= lam;
    if (lam > 0) {
      logDeterminant += Math.log(lam);
    } else {
      allPositive = false;
    }
  }
  const minEig = getVec(eigenvalues, 0);
  const maxEig = getVec(eigenvalues, p - 1);
  const conditionNumber =
    minEig > 0 ? maxEig / minEig : Number.POSITIVE_INFINITY;

  return {
    eigenvalues,
    eigenvectors,
    determinant,
    logDeterminant: allPositive ? logDeterminant : Number.NaN,
    conditionNumber,
    iterations: sweep,
    converged,
  };
}

export function choleskyDecompose(
  matrix: readonly (readonly number[])[],
): number[][] | null {
  const p = matrix.length;
  if (p === 0) return [];
  const lower = createZeroMatrix(p, p);
  for (let i = 0; i < p; i++) {
    for (let j = 0; j <= i; j++) {
      let sum = 0;
      for (let k = 0; k < j; k++) {
        sum += getCell(lower, i, k) * getCell(lower, j, k);
      }
      const val = getCell(matrix, i, j) - sum;
      if (i === j) {
        if (!Number.isFinite(val) || val <= 1e-14) return null;
        setCell(lower, i, j, Math.sqrt(val));
      } else {
        const diag = getCell(lower, j, j);
        if (!Number.isFinite(diag) || diag <= 0) return null;
        setCell(lower, i, j, val / diag);
      }
    }
  }
  return lower;
}

function solveFromCholesky(lower: readonly (readonly number[])[], rhs: readonly number[]): number[] {
  const p = lower.length;
  const y = Array.from({ length: p }, () => 0);
  for (let i = 0; i < p; i++) {
    let sum = getVec(rhs, i);
    for (let k = 0; k < i; k++) {
      sum -= getCell(lower, i, k) * getVec(y, k);
    }
    y[i] = sum / getCell(lower, i, i);
  }
  const x = Array.from({ length: p }, () => 0);
  for (let i = p - 1; i >= 0; i--) {
    let sum = getVec(y, i);
    for (let k = i + 1; k < p; k++) {
      sum -= getCell(lower, k, i) * getVec(x, k);
    }
    x[i] = sum / getCell(lower, i, i);
  }
  return x;
}

export function solveSymmetricPd(
  matrix: readonly (readonly number[])[],
  rhs: readonly number[],
): number[] | null {
  const p = matrix.length;
  if (p === 0 || rhs.length !== p) return null;
  const chol = choleskyDecompose(matrix);
  if (chol !== null) {
    const sol = solveFromCholesky(chol, rhs);
    if (sol.every(Number.isFinite)) return sol;
  }
  const eig = jacobiEigenSymmetric(matrix);
  const minEig = getVec(eig.eigenvalues, 0);
  const maxEig = getVec(eig.eigenvalues, p - 1);
  if (!(minEig > 1e-12 * Math.max(1, maxEig))) return null;
  const x = Array.from({ length: p }, () => 0);
  for (let k = 0; k < p; k++) {
    const lam = getVec(eig.eigenvalues, k);
    const vec = eig.eigenvectors[k];
    if (vec === undefined || !(lam > 0)) return null;
    let dot = 0;
    for (let i = 0; i < p; i++) dot += getVec(vec, i) * getVec(rhs, i);
    const coeff = dot / lam;
    for (let i = 0; i < p; i++) {
      x[i] = getVec(x, i) + coeff * getVec(vec, i);
    }
  }
  return x.every(Number.isFinite) ? x : null;
}

export function invertSymmetricPd(
  matrix: readonly (readonly number[])[],
): number[][] | null {
  const p = matrix.length;
  if (p === 0) return [];
  const chol = choleskyDecompose(matrix);
  if (chol !== null) {
    const inv = createZeroMatrix(p, p);
    for (let j = 0; j < p; j++) {
      const ej = Array.from({ length: p }, (_, i) => (i === j ? 1 : 0));
      const col = solveFromCholesky(chol, ej);
      if (!col.every(Number.isFinite)) return null;
      for (let i = 0; i < p; i++) setCell(inv, i, j, getVec(col, i));
    }
    return inv;
  }
  const eig = jacobiEigenSymmetric(matrix);
  const minEig = getVec(eig.eigenvalues, 0);
  const maxEig = getVec(eig.eigenvalues, p - 1);
  if (!(minEig > 1e-12 * Math.max(1, maxEig))) return null;
  const inv = createZeroMatrix(p, p);
  for (let k = 0; k < p; k++) {
    const lam = getVec(eig.eigenvalues, k);
    const vec = eig.eigenvectors[k];
    if (vec === undefined || !(lam > 0)) return null;
    for (let i = 0; i < p; i++) {
      const vi = getVec(vec, i);
      for (let j = 0; j < p; j++) {
        setCell(inv, i, j, getCell(inv, i, j) + (vi * getVec(vec, j)) / lam);
      }
    }
  }
  return inv;
}

export function diagnoseMomentMatrix(
  matrix: readonly (readonly number[])[],
  options?: { isCorrelation?: boolean | undefined; decimals?: number | undefined },
): MomentMatrixDiagnostics {
  const isCorrelation = options?.isCorrelation !== false;
  const decimals = options?.decimals ?? 2;
  const p = matrix.length;
  const roundingHalfWidth = halfWidthFromDecimals(decimals);
  const gershgorinRoundingTolerance =
    p > 0 ? (isCorrelation ? Math.max(0, p - 1) : p) * roundingHalfWidth : 0;
  const issues: string[] = [];

  let isSquare = p > 0;
  if (p === 0) issues.push("Matrix is empty.");
  for (let i = 0; i < p; i++) {
    const row = matrix[i];
    if (row === undefined || row.length !== p || !row.every(Number.isFinite)) {
      isSquare = false;
      issues.push(`Row ${i} does not have length ${p} of finite numbers.`);
      break;
    }
  }

  if (!isSquare) {
    return {
      dimension: p,
      isSquare: false,
      isSymmetric: false,
      maxSymmetryError: Number.NaN,
      diagonalValid: false,
      maxDiagonalError: Number.NaN,
      boundsValid: false,
      maxAbsOffDiagonal: Number.NaN,
      eigenvalues: [],
      minEigenvalue: Number.NaN,
      maxEigenvalue: Number.NaN,
      determinant: Number.NaN,
      conditionNumber: Number.POSITIVE_INFINITY,
      roundingHalfWidth,
      gershgorinRoundingTolerance,
      status: "non_psd",
      issues,
    };
  }

  let maxSymmetryError = 0;
  let maxDiagonalError = 0;
  let diagonalValid = true;
  let boundsValid = true;
  let maxAbsOffDiagonal = 0;

  for (let i = 0; i < p; i++) {
    const diag = getCell(matrix, i, i);
    if (isCorrelation) {
      const err = Math.abs(diag - 1);
      if (err > maxDiagonalError) maxDiagonalError = err;
      if (err > 1e-9) diagonalValid = false;
    } else if (!(diag > 0)) {
      diagonalValid = false;
      maxDiagonalError = Number.POSITIVE_INFINITY;
    }
    for (let j = i + 1; j < p; j++) {
      const aij = getCell(matrix, i, j);
      const aji = getCell(matrix, j, i);
      const symErr = Math.abs(aij - aji);
      if (symErr > maxSymmetryError) maxSymmetryError = symErr;
      const absOff = Math.max(Math.abs(aij), Math.abs(aji));
      if (absOff > maxAbsOffDiagonal) maxAbsOffDiagonal = absOff;
      if (isCorrelation) {
        if (absOff > 1 + 1e-9) boundsValid = false;
      } else {
        const di = getCell(matrix, i, i);
        const dj = getCell(matrix, j, j);
        if (di > 0 && dj > 0 && absOff > Math.sqrt(di * dj) + 1e-9) {
          boundsValid = false;
        }
      }
    }
  }

  const isSymmetric = maxSymmetryError <= 1e-9;
  if (!isSymmetric) {
    issues.push(`Matrix is asymmetric (max |A_ij - A_ji| = ${maxSymmetryError.toExponential(3)}).`);
  }
  if (!diagonalValid) {
    issues.push(
      isCorrelation
        ? `Correlation matrix diagonal deviates from 1 (max error = ${maxDiagonalError.toExponential(3)}).`
        : "Covariance matrix contains non-positive diagonal variance.",
    );
  }
  if (!boundsValid) {
    issues.push(
      isCorrelation
        ? `Off-diagonal correlation exceeds [-1, 1] (max |r| = ${maxAbsOffDiagonal.toFixed(6)}).`
        : "Covariance entry violates Cauchy-Schwarz bound |cov_ij| <= sqrt(var_i * var_j).",
    );
  }

  const eig = jacobiEigenSymmetric(matrix);
  const minEigenvalue = getVec(eig.eigenvalues, 0);
  const maxEigenvalue = getVec(eig.eigenvalues, p - 1);

  let status: MomentMatrixStatus;
  if (!isSymmetric || !diagonalValid || !boundsValid) {
    status = "non_psd";
  } else if (minEigenvalue > 1e-12) {
    status = "positive_definite";
  } else if (Math.abs(minEigenvalue) <= gershgorinRoundingTolerance + 1e-12) {
    status = "boundary_rounding_indefinite";
    issues.push(
      `Minimum eigenvalue (${minEigenvalue.toExponential(3)}) is non-positive but within Gershgorin rounding tolerance (${gershgorinRoundingTolerance.toExponential(3)}).`,
    );
  } else {
    status = "non_psd";
    issues.push(
      `Matrix is strictly non-PSD: minimum eigenvalue (${minEigenvalue.toExponential(3)}) exceeds rounding tolerance (${gershgorinRoundingTolerance.toExponential(3)}).`,
    );
  }

  return {
    dimension: p,
    isSquare: true,
    isSymmetric,
    maxSymmetryError,
    diagonalValid,
    maxDiagonalError,
    boundsValid,
    maxAbsOffDiagonal,
    eigenvalues: eig.eigenvalues,
    minEigenvalue,
    maxEigenvalue,
    determinant: eig.determinant,
    conditionNumber: eig.conditionNumber,
    roundingHalfWidth,
    gershgorinRoundingTolerance,
    status,
    issues,
  };
}

function extractSubmatrix(
  matrix: readonly (readonly number[])[],
  indices: readonly number[],
): number[][] {
  return indices.map((ri) => indices.map((ci) => getCell(matrix, ri, ci)));
}

function resolveVariableIndex(
  ref: string | number,
  variables: readonly string[],
): number {
  if (typeof ref === "number") {
    return Number.isInteger(ref) && ref >= 0 && ref < variables.length ? ref : -1;
  }
  return variables.indexOf(ref);
}

interface NormalizedMoments {
  ok: boolean;
  reason?: string | undefined;
  p: number;
  variables: string[];
  correlations: number[][];
  sds?: number[] | undefined;
  means?: number[] | undefined;
  corrDecimals: number;
  sdDecimals?: number | undefined;
  meanDecimals?: number | undefined;
  inputDiagnostics: MomentMatrixDiagnostics;
}

function normalizeMoments(input: {
  variables?: readonly string[] | undefined;
  correlations?: readonly (readonly number[])[] | undefined;
  covariances?: readonly (readonly number[])[] | undefined;
  sds?: readonly number[] | undefined;
  means?: readonly number[] | undefined;
  corrDecimals?: number | undefined;
  sdDecimals?: number | undefined;
  meanDecimals?: number | undefined;
}): NormalizedMoments {
  const hasCorr = input.correlations !== undefined;
  const hasCov = input.covariances !== undefined;
  if (!hasCorr && !hasCov) {
    const emptyDiag = diagnoseMomentMatrix([]);
    return {
      ok: false,
      reason: "Provide either a correlation matrix or a covariance matrix.",
      p: 0,
      variables: [],
      correlations: [],
      corrDecimals: 2,
      inputDiagnostics: emptyDiag,
    };
  }
  const source = hasCov ? (input.covariances ?? []) : (input.correlations ?? []);
  const p = source.length;
  const corrDecimals =
    input.corrDecimals ?? inferMatrixDecimals(source, !hasCov);
  const inputDiagnostics = diagnoseMomentMatrix(source, {
    isCorrelation: !hasCov,
    decimals: corrDecimals,
  });
  const variables =
    input.variables && input.variables.length === p
      ? [...input.variables]
      : Array.from({ length: p }, (_, i) => `V${i + 1}`);

  if (!inputDiagnostics.isSquare || !inputDiagnostics.isSymmetric || !inputDiagnostics.diagonalValid) {
    return {
      ok: false,
      reason: inputDiagnostics.issues.join(" "),
      p,
      variables,
      correlations: [],
      corrDecimals,
      inputDiagnostics,
    };
  }

  let correlations: number[][];
  let sds: number[] | undefined;
  let sdDecimals: number | undefined;

  if (hasCov) {
    sds = Array.from({ length: p }, (_, i) => Math.sqrt(getCell(source, i, i)));
    correlations = createZeroMatrix(p, p);
    for (let i = 0; i < p; i++) {
      setCell(correlations, i, i, 1);
      const si = getVec(sds, i);
      for (let j = i + 1; j < p; j++) {
        const sj = getVec(sds, j);
        const r = getCell(source, i, j) / (si * sj);
        setCell(correlations, i, j, r);
        setCell(correlations, j, i, r);
      }
    }
    sdDecimals = input.sdDecimals ?? corrDecimals;
  } else {
    correlations = cloneMatrix(source);
    if (input.sds !== undefined) {
      if (input.sds.length !== p || !input.sds.every((s) => Number.isFinite(s) && s > 0)) {
        return {
          ok: false,
          reason: "SD vector must match matrix dimension with strictly positive finite values.",
          p,
          variables,
          correlations,
          corrDecimals,
          inputDiagnostics,
        };
      }
      sds = [...input.sds];
      sdDecimals = input.sdDecimals ?? inferVectorDecimals(sds);
    }
  }

  let means: number[] | undefined;
  let meanDecimals: number | undefined;
  if (input.means !== undefined) {
    if (input.means.length !== p || !input.means.every(Number.isFinite)) {
      return {
        ok: false,
        reason: "Mean vector must match matrix dimension with finite values.",
        p,
        variables,
        correlations,
        sds,
        corrDecimals,
        sdDecimals,
        inputDiagnostics,
      };
    }
    means = [...input.means];
    meanDecimals = input.meanDecimals ?? inferVectorDecimals(means);
  }

  return {
    ok: true,
    p,
    variables,
    correlations,
    sds,
    means,
    corrDecimals,
    sdDecimals,
    meanDecimals,
    inputDiagnostics,
  };
}

interface CoreOlsSolution {
  beta: number[];
  seBeta: number[];
  t: number[];
  p: number[];
  vif: number[];
  r2: number;
  adjR2: number;
  fStatistic: number;
  fPValue: number;
  rxxInv: number[][];
  covBeta: number[][];
  b?: number[] | undefined;
  seB?: number[] | undefined;
  covB?: number[][] | undefined;
  residualSd?: number | undefined;
  b0?: number | undefined;
  seB0?: number | undefined;
  t0?: number | undefined;
  p0?: number | undefined;
}

function solveCoreOls(
  jointCorr: readonly (readonly number[])[],
  n: number,
  sds?: readonly number[],
  means?: readonly number[],
): CoreOlsSolution | null {
  const m = jointCorr.length;
  const k = m - 1;
  if (k < 1 || n <= k + 1) return null;
  const rxx = createZeroMatrix(k, k);
  const rxy = Array.from({ length: k }, () => 0);
  for (let i = 0; i < k; i++) {
    rxy[i] = getCell(jointCorr, i, k);
    for (let j = 0; j < k; j++) {
      setCell(rxx, i, j, getCell(jointCorr, i, j));
    }
  }
  const rxxInv = invertSymmetricPd(rxx);
  if (rxxInv === null) return null;

  const beta = Array.from({ length: k }, (_, i) => {
    let sum = 0;
    for (let j = 0; j < k; j++) sum += getCell(rxxInv, i, j) * getVec(rxy, j);
    return sum;
  });

  let rawR2 = 0;
  for (let i = 0; i < k; i++) rawR2 += getVec(rxy, i) * getVec(beta, i);
  if (!Number.isFinite(rawR2) || rawR2 < -1e-11 || rawR2 >= 1 - 1e-14) {
    return null;
  }
  const r2 = Math.max(0, rawR2);
  const dfResidual = n - k - 1;
  const adjR2 = 1 - ((1 - r2) * (n - 1)) / dfResidual;
  const fStatistic = (r2 / k) / ((1 - r2) / dfResidual);
  const fPValue = pFromF(fStatistic, k, dfResidual);

  const scaleVar = (1 - r2) / dfResidual;
  const covBeta = createZeroMatrix(k, k);
  const vif = Array.from({ length: k }, () => 0);
  const seBeta = Array.from({ length: k }, () => 0);
  const t = Array.from({ length: k }, () => 0);
  const p = Array.from({ length: k }, () => 0);

  for (let i = 0; i < k; i++) {
    const vii = getCell(rxxInv, i, i);
    if (!(vii > 0)) return null;
    vif[i] = vii;
    const se = Math.sqrt(scaleVar * vii);
    seBeta[i] = se;
    const ti = se > 0 ? getVec(beta, i) / se : Number.NaN;
    t[i] = ti;
    p[i] = pFromT(ti, dfResidual);
    for (let j = 0; j < k; j++) {
      setCell(covBeta, i, j, scaleVar * getCell(rxxInv, i, j));
    }
  }

  let b: number[] | undefined;
  let seB: number[] | undefined;
  let covB: number[][] | undefined;
  let residualSd: number | undefined;
  let b0: number | undefined;
  let seB0: number | undefined;
  let t0: number | undefined;
  let p0: number | undefined;

  if (sds !== undefined && sds.length === m) {
    const sdY = getVec(sds, k);
    b = Array.from({ length: k }, (_, i) => (getVec(beta, i) * sdY) / getVec(sds, i));
    seB = Array.from({ length: k }, (_, i) => (getVec(seBeta, i) * sdY) / getVec(sds, i));
    covB = createZeroMatrix(k, k);
    for (let i = 0; i < k; i++) {
      const si = getVec(sds, i);
      for (let j = 0; j < k; j++) {
        const sj = getVec(sds, j);
        setCell(covB, i, j, (getCell(covBeta, i, j) * sdY * sdY) / (si * sj));
      }
    }
    residualSd = sdY * Math.sqrt(((1 - r2) * (n - 1)) / dfResidual);

    if (means !== undefined && means.length === m) {
      let linearSum = 0;
      const standardizedMeans = Array.from({ length: k }, (_, i) => {
        const mi = getVec(means, i);
        linearSum += getVec(b ?? [], i) * mi;
        return mi / getVec(sds, i);
      });
      b0 = getVec(means, k) - linearSum;
      let quadForm = 0;
      for (let i = 0; i < k; i++) {
        const zi = getVec(standardizedMeans, i);
        for (let j = 0; j < k; j++) {
          quadForm += zi * getCell(rxxInv, i, j) * getVec(standardizedMeans, j);
        }
      }
      seB0 = residualSd * Math.sqrt(1 / n + quadForm / (n - 1));
      t0 = seB0 > 0 ? b0 / seB0 : Number.NaN;
      p0 = pFromT(t0, dfResidual);
    }
  }

  return {
    beta,
    seBeta,
    t,
    p,
    vif,
    r2,
    adjR2,
    fStatistic,
    fPValue,
    rxxInv,
    covBeta,
    b,
    seB,
    covB,
    residualSd,
    b0,
    seB0,
    t0,
    p0,
  };
}

function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clampCorr(value: number): number {
  return Math.max(-0.999999, Math.min(0.999999, value));
}

function applySymmetricDelta(
  base: readonly (readonly number[])[],
  deltas: readonly (readonly number[])[],
  scale: number,
): number[][] {
  const m = base.length;
  const out = createZeroMatrix(m, m);
  for (let i = 0; i < m; i++) {
    setCell(out, i, i, 1);
    for (let j = i + 1; j < m; j++) {
      const v = clampCorr(getCell(base, i, j) + scale * getCell(deltas, i, j));
      setCell(out, i, j, v);
      setCell(out, j, i, v);
    }
  }
  return out;
}

function expandRange(bound: RangeBound, value: number): void {
  if (!Number.isFinite(value)) return;
  if (value < bound.min) bound.min = value;
  if (value > bound.max) bound.max = value;
}

function findLargestFeasibleScaledPerturbation(
  base: readonly (readonly number[])[],
  deltas: readonly (readonly number[])[],
  n: number,
  sds?: readonly number[],
  means?: readonly number[],
): CoreOlsSolution | null {
  const full = solveCoreOls(applySymmetricDelta(base, deltas, 1), n, sds, means);
  if (full !== null) return full;
  let lo = 0;
  let hi = 1;
  let best: CoreOlsSolution | null = null;
  for (let iter = 0; iter < 8; iter++) {
    const mid = 0.5 * (lo + hi);
    const candidate = solveCoreOls(applySymmetricDelta(base, deltas, mid), n, sds, means);
    if (candidate !== null) {
      best = candidate;
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return best;
}

export function reestimateOlsFromMoments(input: OlsMomentInput): OlsMomentResult {
  const norm = normalizeMoments(input);
  const emptyDiag = diagnoseMomentMatrix([]);
  const emptyRange: RangeBound = { min: Number.NaN, max: Number.NaN };
  const fail = (reason: string, impossibleJointMatrix = false, extra?: {
    jointDiag?: MomentMatrixDiagnostics | undefined;
    predDiag?: MomentMatrixDiagnostics | undefined;
    outcomeName?: string | undefined;
    predNames?: string[] | undefined;
  }): OlsMomentResult => ({
    ok: false,
    reason,
    impossibleJointMatrix,
    n: input.n,
    k: input.predictors.length,
    dfModel: input.predictors.length,
    dfResidual: input.n - input.predictors.length - 1,
    outcome: extra?.outcomeName ?? String(input.outcome),
    predictors: extra?.predNames ?? input.predictors.map(String),
    r2: Number.NaN,
    adjR2: Number.NaN,
    fStatistic: Number.NaN,
    fPValue: Number.NaN,
    maxVif: Number.NaN,
    illConditioned: false,
    rxxTouchesSingularity: false,
    corrDecimals: norm.corrDecimals,
    corrHalfWidth: halfWidthFromDecimals(norm.corrDecimals),
    sdDecimals: norm.sdDecimals,
    sdHalfWidth:
      norm.sdDecimals !== undefined ? halfWidthFromDecimals(norm.sdDecimals) : undefined,
    perturbationEvaluated: 0,
    perturbationFeasible: 0,
    r2Envelope: { ...emptyRange },
    adjR2Envelope: { ...emptyRange },
    fEnvelope: { ...emptyRange },
    coefficients: [],
    covBeta: [],
    diagnostics: {
      inputMatrix: norm.inputDiagnostics,
      jointMatrix: extra?.jointDiag ?? emptyDiag,
      predictorMatrix: extra?.predDiag ?? emptyDiag,
    },
  });

  if (!norm.ok) {
    return fail(norm.reason ?? "Invalid moment matrix.", norm.inputDiagnostics.status === "non_psd");
  }
  const k = input.predictors.length;
  if (k < 1) return fail("At least one predictor is required.");
  if (!Number.isFinite(input.n) || input.n <= k + 1) {
    return fail(`Sample size n (${input.n}) must exceed k + 1 (${k + 1}).`);
  }

  const outcomeIdx = resolveVariableIndex(input.outcome, norm.variables);
  if (outcomeIdx < 0) return fail(`Outcome variable "${String(input.outcome)}" was not found.`);

  const predIndices: number[] = [];
  const seen = new Set<number>([outcomeIdx]);
  for (const pred of input.predictors) {
    const idx = resolveVariableIndex(pred, norm.variables);
    if (idx < 0) return fail(`Predictor variable "${String(pred)}" was not found.`);
    if (seen.has(idx)) {
      return fail(`Duplicate or outcome-overlapping predictor "${String(pred)}".`);
    }
    seen.add(idx);
    predIndices.push(idx);
  }

  const outcomeName = norm.variables[outcomeIdx] ?? String(input.outcome);
  const predNames = predIndices.map((idx) => norm.variables[idx] ?? `V${idx + 1}`);
  const jointIndices = [...predIndices, outcomeIdx];
  const jointCorr = extractSubmatrix(norm.correlations, jointIndices);
  const predCorr = extractSubmatrix(norm.correlations, predIndices);
  const jointDiag = diagnoseMomentMatrix(jointCorr, {
    isCorrelation: true,
    decimals: norm.corrDecimals,
  });
  const predDiag = diagnoseMomentMatrix(predCorr, {
    isCorrelation: true,
    decimals: norm.corrDecimals,
  });

  const jointSds =
    norm.sds !== undefined ? jointIndices.map((idx) => getVec(norm.sds ?? [], idx)) : undefined;
  const jointMeans =
    norm.means !== undefined ? jointIndices.map((idx) => getVec(norm.means ?? [], idx)) : undefined;

  const core = solveCoreOls(jointCorr, input.n, jointSds, jointMeans);
  if (core === null) {
    const reason =
      predDiag.status !== "positive_definite"
        ? `Predictor correlation matrix is ${predDiag.status} (min eigenvalue = ${predDiag.minEigenvalue.toExponential(3)}).`
        : `Joint (X, y) correlation matrix implies impossible R^2 outside [0, 1) (min eigenvalue = ${jointDiag.minEigenvalue.toExponential(3)}).`;
    return fail(reason, true, { jointDiag, predDiag, outcomeName, predNames });
  }

  const corrHalfWidth = halfWidthFromDecimals(norm.corrDecimals);
  const sdHalfWidth =
    norm.sdDecimals !== undefined ? halfWidthFromDecimals(norm.sdDecimals) : 0;
  const meanHalfWidth =
    norm.meanDecimals !== undefined ? halfWidthFromDecimals(norm.meanDecimals) : 0;

  const linearBetaRadii = Array.from({ length: k }, (_, j) => {
    let sens = 0;
    for (let a = 0; a < k; a++) {
      sens += Math.abs(getCell(core.rxxInv, j, a));
    }
    for (let a = 0; a < k - 1; a++) {
      for (let b = a + 1; b < k; b++) {
        const deriv =
          getCell(core.rxxInv, j, a) * getVec(core.beta, b) +
          getCell(core.rxxInv, j, b) * getVec(core.beta, a);
        sens += Math.abs(deriv);
      }
    }
    return sens * corrHalfWidth;
  });

  let linearR2Sens = 0;
  for (let a = 0; a < k; a++) {
    linearR2Sens += 2 * Math.abs(getVec(core.beta, a));
  }
  for (let a = 0; a < k - 1; a++) {
    for (let b = a + 1; b < k; b++) {
      linearR2Sens += 2 * Math.abs(getVec(core.beta, a) * getVec(core.beta, b));
    }
  }
  const linearR2Radius = linearR2Sens * corrHalfWidth;

  const betaRanges: RangeBound[] = core.beta.map((val, j) => {
    const rad = getVec(linearBetaRadii, j);
    return { min: val - rad, max: val + rad };
  });
  const seBetaRanges: RangeBound[] = core.seBeta.map((val) => ({ min: val, max: val }));
  const tRanges: RangeBound[] = core.t.map((val, j) => {
    const rad = getVec(linearBetaRadii, j);
    const se = getVec(core.seBeta, j);
    const tRad = se > 0 ? rad / se : 0;
    return { min: val - tRad, max: val + tRad };
  });
  const bRanges: RangeBound[] | undefined =
    core.b !== undefined && jointSds !== undefined
      ? core.b.map((val, j) => {
          const sdY = getVec(jointSds, k);
          const sdX = getVec(jointSds, j);
          const radBeta = getVec(linearBetaRadii, j);
          const absBeta = Math.abs(getVec(core.beta, j));
          const radB =
            (radBeta * sdY) / sdX +
            (absBeta / sdX + (absBeta * sdY) / (sdX * sdX)) * sdHalfWidth;
          return { min: val - radB, max: val + radB };
        })
      : undefined;
  const seBRanges: RangeBound[] | undefined =
    core.seB !== undefined
      ? core.seB.map((val) => ({ min: val, max: val }))
      : undefined;
  const b0Range: RangeBound | undefined =
    core.b0 !== undefined ? { min: core.b0, max: core.b0 } : undefined;
  const seB0Range: RangeBound | undefined =
    core.seB0 !== undefined ? { min: core.seB0, max: core.seB0 } : undefined;

  const r2Envelope: RangeBound = {
    min: Math.max(0, core.r2 - linearR2Radius),
    max: Math.min(0.999999999999, core.r2 + linearR2Radius),
  };
  const dfResidual = input.n - k - 1;
  const adjFromR2 = (r2Val: number) => 1 - ((1 - r2Val) * (input.n - 1)) / dfResidual;
  const fFromR2 = (r2Val: number) => (r2Val / k) / ((1 - r2Val) / dfResidual);
  const adjR2Envelope: RangeBound = {
    min: adjFromR2(r2Envelope.min),
    max: adjFromR2(r2Envelope.max),
  };
  const fEnvelope: RangeBound = {
    min: fFromR2(r2Envelope.min),
    max: fFromR2(r2Envelope.max),
  };

  let perturbationEvaluated = 0;
  let perturbationFeasible = 0;

  const recordSolution = (sol: CoreOlsSolution) => {
    perturbationFeasible += 1;
    expandRange(r2Envelope, sol.r2);
    expandRange(adjR2Envelope, sol.adjR2);
    expandRange(fEnvelope, sol.fStatistic);
    for (let j = 0; j < k; j++) {
      const br = betaRanges[j];
      const sr = seBetaRanges[j];
      const tr = tRanges[j];
      if (br) expandRange(br, getVec(sol.beta, j));
      if (sr) expandRange(sr, getVec(sol.seBeta, j));
      if (tr) expandRange(tr, getVec(sol.t, j));
      if (bRanges !== undefined && sol.b !== undefined) {
        const ur = bRanges[j];
        if (ur) expandRange(ur, getVec(sol.b, j));
      }
      if (seBRanges !== undefined && sol.seB !== undefined) {
        const usr = seBRanges[j];
        if (usr) expandRange(usr, getVec(sol.seB, j));
      }
    }
    if (b0Range !== undefined && sol.b0 !== undefined) expandRange(b0Range, sol.b0);
    if (seB0Range !== undefined && sol.seB0 !== undefined) expandRange(seB0Range, sol.seB0);
  };

  const m = k + 1;
  const hasPerturbation = corrHalfWidth > 0 || sdHalfWidth > 0 || meanHalfWidth > 0;
  if (hasPerturbation) {
    const pairList: Array<[number, number]> = [];
    for (let a = 0; a < m - 1; a++) {
      for (let b = a + 1; b < m; b++) {
        pairList.push([a, b]);
      }
    }

    if (corrHalfWidth > 0 && pairList.length <= 6) {
      const cornerCount = 1 << pairList.length;
      for (let mask = 0; mask < cornerCount; mask++) {
        perturbationEvaluated += 1;
        const deltas = createZeroMatrix(m, m);
        for (let bit = 0; bit < pairList.length; bit++) {
          const pair = pairList[bit];
          if (pair === undefined) continue;
          const sign = (mask & (1 << bit)) === 0 ? -1 : 1;
          setCell(deltas, pair[0], pair[1], sign * corrHalfWidth);
          setCell(deltas, pair[1], pair[0], sign * corrHalfWidth);
        }
        const sol = findLargestFeasibleScaledPerturbation(
          jointCorr,
          deltas,
          input.n,
          jointSds,
          jointMeans,
        );
        if (sol !== null) recordSolution(sol);
      }
    } else if (corrHalfWidth > 0) {
      for (let j = 0; j < k; j++) {
        for (const dir of [-1, 1]) {
          perturbationEvaluated += 1;
          const deltas = createZeroMatrix(m, m);
          for (let a = 0; a < k; a++) {
            const dxy = getCell(core.rxxInv, j, a);
            const sgn = dxy >= 0 ? dir : -dir;
            setCell(deltas, a, k, sgn * corrHalfWidth);
            setCell(deltas, k, a, sgn * corrHalfWidth);
          }
          for (let a = 0; a < k - 1; a++) {
            for (let b = a + 1; b < k; b++) {
              const dxx = -(
                getCell(core.rxxInv, j, a) * getVec(core.beta, b) +
                getCell(core.rxxInv, j, b) * getVec(core.beta, a)
              );
              const sgn = dxx >= 0 ? dir : -dir;
              setCell(deltas, a, b, sgn * corrHalfWidth);
              setCell(deltas, b, a, sgn * corrHalfWidth);
            }
          }
          const sol = findLargestFeasibleScaledPerturbation(
            jointCorr,
            deltas,
            input.n,
            jointSds,
            jointMeans,
          );
          if (sol !== null) recordSolution(sol);
        }
      }

      for (const dir of [-1, 1]) {
        perturbationEvaluated += 1;
        const deltas = createZeroMatrix(m, m);
        for (let a = 0; a < k; a++) {
          const sgn = getVec(core.beta, a) >= 0 ? dir : -dir;
          setCell(deltas, a, k, sgn * corrHalfWidth);
          setCell(deltas, k, a, sgn * corrHalfWidth);
        }
        for (let a = 0; a < k - 1; a++) {
          for (let b = a + 1; b < k; b++) {
            const prod = -getVec(core.beta, a) * getVec(core.beta, b);
            const sgn = prod >= 0 ? dir : -dir;
            setCell(deltas, a, b, sgn * corrHalfWidth);
            setCell(deltas, b, a, sgn * corrHalfWidth);
          }
        }
        const sol = findLargestFeasibleScaledPerturbation(
          jointCorr,
          deltas,
          input.n,
          jointSds,
          jointMeans,
        );
        if (sol !== null) recordSolution(sol);
      }
    }

    const samples = Math.max(0, Math.floor(input.perturbationSamples ?? 128));
    const rng = createMulberry32(0x517cc1b7 ^ (k * 2654435761) ^ Math.floor(input.n));
    for (let s = 0; s < samples; s++) {
      perturbationEvaluated += 1;
      const perturbedCorr = createIdentityMatrix(m);
      for (let i = 0; i < m - 1; i++) {
        for (let j = i + 1; j < m; j++) {
          const delta = corrHalfWidth > 0 ? (2 * rng() - 1) * corrHalfWidth : 0;
          const v = clampCorr(getCell(jointCorr, i, j) + delta);
          setCell(perturbedCorr, i, j, v);
          setCell(perturbedCorr, j, i, v);
        }
      }
      const perturbedSds =
        jointSds !== undefined
          ? jointSds.map((sd) =>
              Math.max(1e-9, sd + (sdHalfWidth > 0 ? (2 * rng() - 1) * sdHalfWidth : 0)),
            )
          : undefined;
      const perturbedMeans =
        jointMeans !== undefined
          ? jointMeans.map(
              (mn) => mn + (meanHalfWidth > 0 ? (2 * rng() - 1) * meanHalfWidth : 0),
            )
          : undefined;
      const sol = solveCoreOls(perturbedCorr, input.n, perturbedSds, perturbedMeans);
      if (sol !== null) recordSolution(sol);
    }

    if (jointSds !== undefined && sdHalfWidth > 0 && bRanges !== undefined && seBRanges !== undefined) {
      const sdY = getVec(jointSds, k);
      for (let j = 0; j < k; j++) {
        const sdX = getVec(jointSds, j);
        const betaRange = betaRanges[j];
        const seBetaRange = seBetaRanges[j];
        const bRange = bRanges[j];
        const seBRange = seBRanges[j];
        if (!betaRange || !seBetaRange || !bRange || !seBRange) continue;
        for (const dy of [-sdHalfWidth, sdHalfWidth]) {
          for (const dx of [-sdHalfWidth, sdHalfWidth]) {
            const sy = Math.max(1e-9, sdY + dy);
            const sx = Math.max(1e-9, sdX + dx);
            const ratio = sy / sx;
            expandRange(bRange, betaRange.min * ratio);
            expandRange(bRange, betaRange.max * ratio);
            expandRange(seBRange, seBetaRange.min * ratio);
            expandRange(seBRange, seBetaRange.max * ratio);
          }
        }
      }
    }
  }

  let maxVif = 0;
  for (const v of core.vif) {
    if (v > maxVif) maxVif = v;
  }
  const rxxTouchesSingularity =
    (corrHalfWidth > 0 && predDiag.minEigenvalue <= k * corrHalfWidth) ||
    predDiag.minEigenvalue <= 1e-10;
  const illConditioned = maxVif >= 10 || rxxTouchesSingularity;

  const coefficients: OlsPredictorEstimate[] = predIndices.map((origIdx, j) => {
    const betaEnv = betaRanges[j] ?? { min: getVec(core.beta, j), max: getVec(core.beta, j) };
    const seBetaEnv = seBetaRanges[j] ?? {
      min: getVec(core.seBeta, j),
      max: getVec(core.seBeta, j),
    };
    const tEnv = tRanges[j] ?? { min: getVec(core.t, j), max: getVec(core.t, j) };
    const bEnv = bRanges?.[j];
    const seBEnv = seBRanges?.[j];
    return {
      predictor: predNames[j] ?? `V${origIdx + 1}`,
      index: origIdx,
      beta: getVec(core.beta, j),
      seBeta: getVec(core.seBeta, j),
      t: getVec(core.t, j),
      p: getVec(core.p, j),
      vif: getVec(core.vif, j),
      tolerance: 1 / getVec(core.vif, j),
      b: core.b !== undefined ? getVec(core.b, j) : undefined,
      seB: core.seB !== undefined ? getVec(core.seB, j) : undefined,
      linearBetaRadius: getVec(linearBetaRadii, j),
      roundingEnvelope: {
        beta: betaEnv,
        seBeta: seBetaEnv,
        t: tEnv,
        b: bEnv,
        seB: seBEnv,
      },
    };
  });

  const intercept: OlsInterceptEstimate | undefined =
    core.b0 !== undefined &&
    core.seB0 !== undefined &&
    core.t0 !== undefined &&
    core.p0 !== undefined
      ? {
          b0: core.b0,
          seB0: core.seB0,
          t: core.t0,
          p: core.p0,
          roundingEnvelope:
            b0Range !== undefined && seB0Range !== undefined
              ? { b0: b0Range, seB0: seB0Range }
              : undefined,
        }
      : undefined;

  return {
    ok: true,
    impossibleJointMatrix: false,
    n: input.n,
    k,
    dfModel: k,
    dfResidual,
    outcome: outcomeName,
    predictors: predNames,
    r2: core.r2,
    adjR2: core.adjR2,
    fStatistic: core.fStatistic,
    fPValue: core.fPValue,
    residualSd: core.residualSd,
    maxVif,
    illConditioned,
    rxxTouchesSingularity,
    corrDecimals: norm.corrDecimals,
    corrHalfWidth,
    sdDecimals: norm.sdDecimals,
    sdHalfWidth: norm.sdDecimals !== undefined ? sdHalfWidth : undefined,
    perturbationEvaluated,
    perturbationFeasible,
    r2Envelope,
    adjR2Envelope,
    fEnvelope,
    coefficients,
    intercept,
    covBeta: core.covBeta,
    covB: core.covB,
    diagnostics: {
      inputMatrix: norm.inputDiagnostics,
      jointMatrix: jointDiag,
      predictorMatrix: predDiag,
    },
  };
}

function classifyScalarComparison(args: {
  reported: number;
  reestimated: number;
  envelope: RangeBound;
  reportedHalfWidth: number;
  signed: boolean;
  rxxTouchesSingularity: boolean;
  predictorMetric: boolean;
}): MomentComparisonStatus {
  const {
    reported,
    reestimated,
    envelope,
    reportedHalfWidth,
    signed,
    rxxTouchesSingularity,
    predictorMetric,
  } = args;
  const eps = 1e-9;
  if (Math.abs(reported - reestimated) <= reportedHalfWidth + eps) {
    return "consistent";
  }
  if (predictorMetric && rxxTouchesSingularity) {
    return "ill_conditioned_inconclusive";
  }
  const lo = envelope.min - reportedHalfWidth - eps;
  const hi = envelope.max + reportedHalfWidth + eps;
  if (reported >= lo && reported <= hi) {
    return "within_rounding_envelope";
  }
  if (signed) {
    const envStrictlyPositive = envelope.min > eps;
    const envStrictlyNegative = envelope.max < -eps;
    const oppositeSign =
      (envStrictlyPositive && reported < -reportedHalfWidth - eps) ||
      (envStrictlyNegative && reported > reportedHalfWidth + eps);
    if (oppositeSign) {
      return "sign_reversal";
    }
  }
  return "contradicts_moments";
}

function worstStatus(statuses: readonly MomentComparisonStatus[]): MomentComparisonStatus {
  const rank: Record<MomentComparisonStatus, number> = {
    consistent: 0,
    within_rounding_envelope: 1,
    ill_conditioned_inconclusive: 2,
    contradicts_moments: 3,
    sign_reversal: 4,
  };
  let best: MomentComparisonStatus = "consistent";
  for (const s of statuses) {
    if (rank[s] > rank[best]) best = s;
  }
  return best;
}

export function compareReportedOlsToMoments(
  momentInput: OlsMomentInput,
  reported: ReportedOlsTable,
): ReportedOlsComparisonResult {
  const estimation = reestimateOlsFromMoments(momentInput);
  if (!estimation.ok) {
    return {
      ok: false,
      reason: estimation.reason,
      overallStatus: "contradicts_moments",
      illConditioned: estimation.illConditioned,
      estimation,
      comparisons: [],
      contradictionCount: 1,
      signReversalCount: 0,
    };
  }

  const comparisons: ReportedMetricComparison[] = [];

  if (reported.r2 !== undefined) {
    const dec = reported.r2Decimals ?? Math.max(2, inferDecimalPlaces(reported.r2));
    const repHalf = halfWidthFromDecimals(dec);
    const status = classifyScalarComparison({
      reported: reported.r2,
      reestimated: estimation.r2,
      envelope: estimation.r2Envelope,
      reportedHalfWidth: repHalf,
      signed: false,
      rxxTouchesSingularity: estimation.rxxTouchesSingularity,
      predictorMetric: false,
    });
    comparisons.push({
      target: "model",
      metric: "r2",
      reported: reported.r2,
      reestimated: estimation.r2,
      envelope: estimation.r2Envelope,
      reportedHalfWidth: repHalf,
      status,
      detail: `Reported R² = ${reported.r2} vs re-estimated ${estimation.r2.toFixed(4)} (envelope [${estimation.r2Envelope.min.toFixed(4)}, ${estimation.r2Envelope.max.toFixed(4)}]).`,
    });
  }

  if (reported.adjR2 !== undefined) {
    const dec = reported.adjR2Decimals ?? Math.max(2, inferDecimalPlaces(reported.adjR2));
    const repHalf = halfWidthFromDecimals(dec);
    const status = classifyScalarComparison({
      reported: reported.adjR2,
      reestimated: estimation.adjR2,
      envelope: estimation.adjR2Envelope,
      reportedHalfWidth: repHalf,
      signed: false,
      rxxTouchesSingularity: estimation.rxxTouchesSingularity,
      predictorMetric: false,
    });
    comparisons.push({
      target: "model",
      metric: "adjR2",
      reported: reported.adjR2,
      reestimated: estimation.adjR2,
      envelope: estimation.adjR2Envelope,
      reportedHalfWidth: repHalf,
      status,
      detail: `Reported adjusted R² = ${reported.adjR2} vs re-estimated ${estimation.adjR2.toFixed(4)} (envelope [${estimation.adjR2Envelope.min.toFixed(4)}, ${estimation.adjR2Envelope.max.toFixed(4)}]).`,
    });
  }

  if (reported.f !== undefined) {
    const dec = reported.fDecimals ?? Math.max(2, inferDecimalPlaces(reported.f));
    const repHalf = halfWidthFromDecimals(dec);
    const status = classifyScalarComparison({
      reported: reported.f,
      reestimated: estimation.fStatistic,
      envelope: estimation.fEnvelope,
      reportedHalfWidth: repHalf,
      signed: false,
      rxxTouchesSingularity: estimation.rxxTouchesSingularity,
      predictorMetric: false,
    });
    comparisons.push({
      target: "model",
      metric: "f",
      reported: reported.f,
      reestimated: estimation.fStatistic,
      envelope: estimation.fEnvelope,
      reportedHalfWidth: repHalf,
      status,
      detail: `Reported F = ${reported.f} vs re-estimated ${estimation.fStatistic.toFixed(4)} (envelope [${estimation.fEnvelope.min.toFixed(4)}, ${estimation.fEnvelope.max.toFixed(4)}]).`,
    });
  }

  for (const row of reported.coefficients ?? []) {
    const match = estimation.coefficients.find((c) =>
      typeof row.predictor === "number"
        ? c.index === row.predictor
        : c.predictor === row.predictor,
    );
    if (match === undefined) continue;

    if (row.beta !== undefined) {
      const dec = row.reportedDecimals ?? Math.max(2, inferDecimalPlaces(row.beta));
      const repHalf = halfWidthFromDecimals(dec);
      const status = classifyScalarComparison({
        reported: row.beta,
        reestimated: match.beta,
        envelope: match.roundingEnvelope.beta,
        reportedHalfWidth: repHalf,
        signed: true,
        rxxTouchesSingularity: estimation.rxxTouchesSingularity,
        predictorMetric: true,
      });
      comparisons.push({
        target: match.predictor,
        metric: "beta",
        reported: row.beta,
        reestimated: match.beta,
        envelope: match.roundingEnvelope.beta,
        reportedHalfWidth: repHalf,
        status,
        detail: `${match.predictor} standardized β: reported ${row.beta} vs ${match.beta.toFixed(4)} (envelope [${match.roundingEnvelope.beta.min.toFixed(4)}, ${match.roundingEnvelope.beta.max.toFixed(4)}]).`,
      });
    }

    if (row.b !== undefined && match.b !== undefined && match.roundingEnvelope.b !== undefined) {
      const dec = row.reportedDecimals ?? Math.max(2, inferDecimalPlaces(row.b));
      const repHalf = halfWidthFromDecimals(dec);
      const status = classifyScalarComparison({
        reported: row.b,
        reestimated: match.b,
        envelope: match.roundingEnvelope.b,
        reportedHalfWidth: repHalf,
        signed: true,
        rxxTouchesSingularity: estimation.rxxTouchesSingularity,
        predictorMetric: true,
      });
      comparisons.push({
        target: match.predictor,
        metric: "b",
        reported: row.b,
        reestimated: match.b,
        envelope: match.roundingEnvelope.b,
        reportedHalfWidth: repHalf,
        status,
        detail: `${match.predictor} unstandardized b: reported ${row.b} vs ${match.b.toFixed(4)} (envelope [${match.roundingEnvelope.b.min.toFixed(4)}, ${match.roundingEnvelope.b.max.toFixed(4)}]).`,
      });
    }

    if (row.se !== undefined) {
      const useUnstd =
        row.b !== undefined &&
        match.seB !== undefined &&
        match.roundingEnvelope.seB !== undefined;
      const reestSe = useUnstd ? (match.seB ?? match.seBeta) : match.seBeta;
      const seEnv = useUnstd
        ? (match.roundingEnvelope.seB ?? match.roundingEnvelope.seBeta)
        : match.roundingEnvelope.seBeta;
      const dec = row.reportedDecimals ?? Math.max(2, inferDecimalPlaces(row.se));
      const repHalf = halfWidthFromDecimals(dec);
      const status = classifyScalarComparison({
        reported: row.se,
        reestimated: reestSe,
        envelope: seEnv,
        reportedHalfWidth: repHalf,
        signed: false,
        rxxTouchesSingularity: estimation.rxxTouchesSingularity,
        predictorMetric: true,
      });
      comparisons.push({
        target: match.predictor,
        metric: "se",
        reported: row.se,
        reestimated: reestSe,
        envelope: seEnv,
        reportedHalfWidth: repHalf,
        status,
        detail: `${match.predictor} SE: reported ${row.se} vs ${reestSe.toFixed(4)} (envelope [${seEnv.min.toFixed(4)}, ${seEnv.max.toFixed(4)}]).`,
      });
    }

    if (row.t !== undefined) {
      const dec = row.reportedDecimals ?? Math.max(2, inferDecimalPlaces(row.t));
      const repHalf = halfWidthFromDecimals(dec);
      const status = classifyScalarComparison({
        reported: row.t,
        reestimated: match.t,
        envelope: match.roundingEnvelope.t,
        reportedHalfWidth: repHalf,
        signed: true,
        rxxTouchesSingularity: estimation.rxxTouchesSingularity,
        predictorMetric: true,
      });
      comparisons.push({
        target: match.predictor,
        metric: "t",
        reported: row.t,
        reestimated: match.t,
        envelope: match.roundingEnvelope.t,
        reportedHalfWidth: repHalf,
        status,
        detail: `${match.predictor} t: reported ${row.t} vs ${match.t.toFixed(4)} (envelope [${match.roundingEnvelope.t.min.toFixed(4)}, ${match.roundingEnvelope.t.max.toFixed(4)}]).`,
      });
    }

    if (row.p !== undefined) {
      const dec = row.reportedDecimals ?? Math.max(3, inferDecimalPlaces(row.p));
      const repHalf = halfWidthFromDecimals(dec);
      const tLo = match.roundingEnvelope.t.min;
      const tHi = match.roundingEnvelope.t.max;
      const crossesZero = tLo <= 0 && tHi >= 0;
      const maxAbsT = Math.max(Math.abs(tLo), Math.abs(tHi));
      const minAbsT = crossesZero ? 0 : Math.min(Math.abs(tLo), Math.abs(tHi));
      const pEnv: RangeBound = {
        min: pFromT(maxAbsT, estimation.dfResidual),
        max: pFromT(minAbsT, estimation.dfResidual),
      };
      const status = classifyScalarComparison({
        reported: row.p,
        reestimated: match.p,
        envelope: pEnv,
        reportedHalfWidth: repHalf,
        signed: false,
        rxxTouchesSingularity: estimation.rxxTouchesSingularity,
        predictorMetric: true,
      });
      comparisons.push({
        target: match.predictor,
        metric: "p",
        reported: row.p,
        reestimated: match.p,
        envelope: pEnv,
        reportedHalfWidth: repHalf,
        status,
        detail: `${match.predictor} p: reported ${row.p} vs ${match.p.toFixed(4)} (envelope [${pEnv.min.toFixed(4)}, ${pEnv.max.toFixed(4)}]).`,
      });
    }
  }

  const contradictionCount = comparisons.filter(
    (c) => c.status === "contradicts_moments" || c.status === "sign_reversal",
  ).length;
  const signReversalCount = comparisons.filter((c) => c.status === "sign_reversal").length;

  return {
    ok: true,
    overallStatus: worstStatus(comparisons.map((c) => c.status)),
    illConditioned: estimation.illConditioned,
    estimation,
    comparisons,
    contradictionCount,
    signReversalCount,
  };
}

function quadraticForm(vec: readonly number[], mat: readonly (readonly number[])[]): number {
  let total = 0;
  for (let i = 0; i < vec.length; i++) {
    const vi = getVec(vec, i);
    for (let j = 0; j < vec.length; j++) {
      total += vi * getCell(mat, i, j) * getVec(vec, j);
    }
  }
  return total;
}

interface CoreMediationSnapshot {
  cBeta: number;
  cPrimeBeta: number;
  aBeta: number[];
  bBeta: number[];
  indirectBeta: number[];
  totalIndirectBeta: number;
  cB?: number | undefined;
  cPrimeB?: number | undefined;
  aB?: number[] | undefined;
  bB?: number[] | undefined;
  indirectB?: number[] | undefined;
  totalIndirectB?: number | undefined;
}

function solveMediationSnapshot(
  jointCorr: readonly (readonly number[])[],
  n: number,
  mCount: number,
  covCount: number,
  jointSds?: readonly number[],
): CoreMediationSnapshot | null {
  const zIndices = [0, ...Array.from({ length: covCount }, (_, idx) => 1 + mCount + 1 + idx)];
  const yIndex = 1 + mCount;

  const totalOrder = [...zIndices, yIndex];
  const totalCorr = extractSubmatrix(jointCorr, totalOrder);
  const totalSds =
    jointSds !== undefined ? totalOrder.map((i) => getVec(jointSds, i)) : undefined;
  const totalSol = solveCoreOls(totalCorr, n, totalSds);
  if (totalSol === null) return null;

  const aBeta: number[] = [];
  const aB: number[] | undefined = jointSds !== undefined ? [] : undefined;
  for (let m = 0; m < mCount; m++) {
    const medIdx = 1 + m;
    const medOrder = [...zIndices, medIdx];
    const medCorr = extractSubmatrix(jointCorr, medOrder);
    const medSds =
      jointSds !== undefined ? medOrder.map((i) => getVec(jointSds, i)) : undefined;
    const medSol = solveCoreOls(medCorr, n, medSds);
    if (medSol === null) return null;
    aBeta.push(getVec(medSol.beta, 0));
    if (aB !== undefined && medSol.b !== undefined) aB.push(getVec(medSol.b, 0));
  }

  const directPreds = [
    0,
    ...Array.from({ length: mCount }, (_, idx) => 1 + idx),
    ...Array.from({ length: covCount }, (_, idx) => 1 + mCount + 1 + idx),
  ];
  const directOrder = [...directPreds, yIndex];
  const directCorr = extractSubmatrix(jointCorr, directOrder);
  const directSds =
    jointSds !== undefined ? directOrder.map((i) => getVec(jointSds, i)) : undefined;
  const directSol = solveCoreOls(directCorr, n, directSds);
  if (directSol === null) return null;

  const bBeta = Array.from({ length: mCount }, (_, m) => getVec(directSol.beta, 1 + m));
  const indirectBeta = aBeta.map((am, m) => am * getVec(bBeta, m));
  const totalIndirectBeta = indirectBeta.reduce((acc, v) => acc + v, 0);

  let bB: number[] | undefined;
  let indirectB: number[] | undefined;
  let totalIndirectB: number | undefined;
  if (aB !== undefined && directSol.b !== undefined) {
    bB = Array.from({ length: mCount }, (_, m) => getVec(directSol.b ?? [], 1 + m));
    indirectB = aB.map((am, m) => am * getVec(bB ?? [], m));
    totalIndirectB = indirectB.reduce((acc, v) => acc + v, 0);
  }

  return {
    cBeta: getVec(totalSol.beta, 0),
    cPrimeBeta: getVec(directSol.beta, 0),
    aBeta,
    bBeta,
    indirectBeta,
    totalIndirectBeta,
    cB: totalSol.b !== undefined ? getVec(totalSol.b, 0) : undefined,
    cPrimeB: directSol.b !== undefined ? getVec(directSol.b, 0) : undefined,
    aB,
    bB,
    indirectB,
    totalIndirectB,
  };
}

export function reestimateMediationFromMoments(
  input: MediationMomentInput,
): MediationMomentResult {
  const norm = normalizeMoments(input);
  const emptyPath: MediationPathEstimate = {
    beta: Number.NaN,
    seBeta: Number.NaN,
    t: Number.NaN,
    p: Number.NaN,
    betaEnvelope: { min: Number.NaN, max: Number.NaN },
  };
  const fail = (reason: string): MediationMomentResult => ({
    ok: false,
    reason,
    n: input.n,
    x: String(input.x),
    mediators: input.mediators.map(String),
    y: String(input.y),
    covariates: (input.covariates ?? []).map(String),
    totalEffect: emptyPath,
    directEffect: emptyPath,
    specificIndirect: [],
    totalIndirectBeta: Number.NaN,
    totalIndirectSeBeta: Number.NaN,
    totalIndirectZBeta: Number.NaN,
    totalIndirectPBeta: Number.NaN,
    totalIndirectBetaEnvelope: { min: Number.NaN, max: Number.NaN },
    cMinusCPrimeBeta: Number.NaN,
    decompositionDiscrepancyBeta: Number.NaN,
    covABeta: [],
    covBBeta: [],
    illConditioned: false,
  });

  if (!norm.ok) return fail(norm.reason ?? "Invalid moment matrix.");
  if (input.mediators.length < 1) return fail("At least one mediator is required.");

  const xIdx = resolveVariableIndex(input.x, norm.variables);
  const yIdx = resolveVariableIndex(input.y, norm.variables);
  if (xIdx < 0) return fail(`Predictor X "${String(input.x)}" not found.`);
  if (yIdx < 0) return fail(`Outcome Y "${String(input.y)}" not found.`);
  if (xIdx === yIdx) return fail("X and Y must be distinct variables.");

  const used = new Set<number>([xIdx, yIdx]);
  const medIndices: number[] = [];
  for (const med of input.mediators) {
    const idx = resolveVariableIndex(med, norm.variables);
    if (idx < 0) return fail(`Mediator "${String(med)}" not found.`);
    if (used.has(idx)) return fail(`Duplicate or overlapping mediator "${String(med)}".`);
    used.add(idx);
    medIndices.push(idx);
  }
  const covIndices: number[] = [];
  for (const cov of input.covariates ?? []) {
    const idx = resolveVariableIndex(cov, norm.variables);
    if (idx < 0) return fail(`Covariate "${String(cov)}" not found.`);
    if (used.has(idx)) return fail(`Duplicate or overlapping covariate "${String(cov)}".`);
    used.add(idx);
    covIndices.push(idx);
  }

  const mCount = medIndices.length;
  const covCount = covIndices.length;
  const totalParams = 1 + mCount + covCount;
  if (!Number.isFinite(input.n) || input.n <= totalParams + 1) {
    return fail(`Sample size n (${input.n}) must exceed ${totalParams + 1}.`);
  }

  const xName = norm.variables[xIdx] ?? String(input.x);
  const yName = norm.variables[yIdx] ?? String(input.y);
  const medNames = medIndices.map((idx) => norm.variables[idx] ?? `V${idx + 1}`);
  const covNames = covIndices.map((idx) => norm.variables[idx] ?? `V${idx + 1}`);

  const totalModel = reestimateOlsFromMoments({
    n: input.n,
    variables: norm.variables,
    correlations: norm.correlations,
    sds: norm.sds,
    means: norm.means,
    outcome: yIdx,
    predictors: [xIdx, ...covIndices],
    corrDecimals: norm.corrDecimals,
    sdDecimals: norm.sdDecimals,
    meanDecimals: norm.meanDecimals,
    perturbationSamples: input.perturbationSamples,
  });
  if (!totalModel.ok) return fail(`Total effect model failed: ${totalModel.reason ?? "unknown"}`);

  const mediatorModels: OlsMomentResult[] = [];
  for (let m = 0; m < mCount; m++) {
    const medIdx = getVec(medIndices, m);
    const medModel = reestimateOlsFromMoments({
      n: input.n,
      variables: norm.variables,
      correlations: norm.correlations,
      sds: norm.sds,
      means: norm.means,
      outcome: medIdx,
      predictors: [xIdx, ...covIndices],
      corrDecimals: norm.corrDecimals,
      sdDecimals: norm.sdDecimals,
      meanDecimals: norm.meanDecimals,
      perturbationSamples: input.perturbationSamples,
    });
    if (!medModel.ok) {
      return fail(`Mediator model for ${medNames[m] ?? "M"} failed: ${medModel.reason ?? "unknown"}`);
    }
    mediatorModels.push(medModel);
  }

  const directModel = reestimateOlsFromMoments({
    n: input.n,
    variables: norm.variables,
    correlations: norm.correlations,
    sds: norm.sds,
    means: norm.means,
    outcome: yIdx,
    predictors: [xIdx, ...medIndices, ...covIndices],
    corrDecimals: norm.corrDecimals,
    sdDecimals: norm.sdDecimals,
    meanDecimals: norm.meanDecimals,
    perturbationSamples: input.perturbationSamples,
  });
  if (!directModel.ok) {
    return fail(`Direct effect model failed: ${directModel.reason ?? "unknown"}`);
  }

  const totalCoef = totalModel.coefficients[0];
  const directCoef = directModel.coefficients[0];
  if (totalCoef === undefined || directCoef === undefined) {
    return fail("Failed to extract X path coefficients.");
  }

  const zIndices = [xIdx, ...covIndices];
  const rzz = extractSubmatrix(norm.correlations, zIndices);
  const rzzInv = invertSymmetricPd(rzz);
  if (rzzInv === null) return fail("Design matrix (X, covariates) is singular.");
  const rzzInvXX = getCell(rzzInv, 0, 0);
  const dfMed = input.n - zIndices.length - 1;

  const covABeta = createZeroMatrix(mCount, mCount);
  for (let i = 0; i < mCount; i++) {
    const mi = getVec(medIndices, i);
    for (let j = 0; j < mCount; j++) {
      const mj = getVec(medIndices, j);
      let proj = 0;
      for (let u = 0; u < zIndices.length; u++) {
        const zu = getVec(zIndices, u);
        for (let v = 0; v < zIndices.length; v++) {
          const zv = getVec(zIndices, v);
          proj +=
            getCell(norm.correlations, mi, zu) *
            getCell(rzzInv, u, v) *
            getCell(norm.correlations, zv, mj);
        }
      }
      const partialCorrResid = getCell(norm.correlations, mi, mj) - proj;
      setCell(covABeta, i, j, (partialCorrResid / dfMed) * rzzInvXX);
    }
  }

  const covBBeta = createZeroMatrix(mCount, mCount);
  for (let i = 0; i < mCount; i++) {
    for (let j = 0; j < mCount; j++) {
      setCell(covBBeta, i, j, getCell(directModel.covBeta, 1 + i, 1 + j));
    }
  }

  let covAB: number[][] | undefined;
  let covBB: number[][] | undefined;
  if (norm.sds !== undefined && directModel.covB !== undefined) {
    const sdX = getVec(norm.sds, xIdx);
    covAB = createZeroMatrix(mCount, mCount);
    covBB = createZeroMatrix(mCount, mCount);
    for (let i = 0; i < mCount; i++) {
      const sdMi = getVec(norm.sds, getVec(medIndices, i));
      for (let j = 0; j < mCount; j++) {
        const sdMj = getVec(norm.sds, getVec(medIndices, j));
        setCell(covAB, i, j, (getCell(covABeta, i, j) * sdMi * sdMj) / (sdX * sdX));
        setCell(covBB, i, j, getCell(directModel.covB, 1 + i, 1 + j));
      }
    }
  }

  const jointOrder = [xIdx, ...medIndices, yIdx, ...covIndices];
  const jointCorr = extractSubmatrix(norm.correlations, jointOrder);
  const jointSds =
    norm.sds !== undefined ? jointOrder.map((i) => getVec(norm.sds ?? [], i)) : undefined;

  const baseSnap = solveMediationSnapshot(jointCorr, input.n, mCount, covCount, jointSds);
  if (baseSnap === null) return fail("Joint mediation correlation matrix is not positive definite.");

  const indirectBetaEnvelopes: RangeBound[] = baseSnap.indirectBeta.map((v) => ({ min: v, max: v }));
  const totalIndirectBetaEnvelope: RangeBound = {
    min: baseSnap.totalIndirectBeta,
    max: baseSnap.totalIndirectBeta,
  };
  const indirectBEnvelopes: RangeBound[] | undefined =
    baseSnap.indirectB !== undefined
      ? baseSnap.indirectB.map((v) => ({ min: v, max: v }))
      : undefined;
  const totalIndirectBEnvelope: RangeBound | undefined =
    baseSnap.totalIndirectB !== undefined
      ? { min: baseSnap.totalIndirectB, max: baseSnap.totalIndirectB }
      : undefined;

  const corrHalfWidth = halfWidthFromDecimals(norm.corrDecimals);
  const sdHalfWidth =
    norm.sdDecimals !== undefined ? halfWidthFromDecimals(norm.sdDecimals) : 0;

  if (corrHalfWidth > 0 || sdHalfWidth > 0) {
    const dim = jointCorr.length;
    const pairs: Array<[number, number]> = [];
    for (let i = 0; i < dim - 1; i++) {
      for (let j = i + 1; j < dim; j++) pairs.push([i, j]);
    }
    const recordSnap = (snap: CoreMediationSnapshot) => {
      expandRange(totalIndirectBetaEnvelope, snap.totalIndirectBeta);
      for (let m = 0; m < mCount; m++) {
        const env = indirectBetaEnvelopes[m];
        if (env) expandRange(env, getVec(snap.indirectBeta, m));
      }
      if (totalIndirectBEnvelope !== undefined && snap.totalIndirectB !== undefined) {
        expandRange(totalIndirectBEnvelope, snap.totalIndirectB);
      }
      if (indirectBEnvelopes !== undefined && snap.indirectB !== undefined) {
        for (let m = 0; m < mCount; m++) {
          const env = indirectBEnvelopes[m];
          if (env) expandRange(env, getVec(snap.indirectB, m));
        }
      }
    };

    if (corrHalfWidth > 0 && pairs.length <= 6) {
      const totalCorners = 1 << pairs.length;
      for (let mask = 0; mask < totalCorners; mask++) {
        const pert = createIdentityMatrix(dim);
        for (let bit = 0; bit < pairs.length; bit++) {
          const pair = pairs[bit];
          if (pair === undefined) continue;
          const sgn = (mask & (1 << bit)) === 0 ? -1 : 1;
          const val = clampCorr(getCell(jointCorr, pair[0], pair[1]) + sgn * corrHalfWidth);
          setCell(pert, pair[0], pair[1], val);
          setCell(pert, pair[1], pair[0], val);
        }
        const snap = solveMediationSnapshot(pert, input.n, mCount, covCount, jointSds);
        if (snap !== null) recordSnap(snap);
      }
    }

    const samples = Math.max(0, Math.floor(input.perturbationSamples ?? 128));
    const rng = createMulberry32(0x9e3779b9 ^ (mCount * 374761393) ^ Math.floor(input.n));
    for (let s = 0; s < samples; s++) {
      const pert = createIdentityMatrix(dim);
      for (let i = 0; i < dim - 1; i++) {
        for (let j = i + 1; j < dim; j++) {
          const d = corrHalfWidth > 0 ? (2 * rng() - 1) * corrHalfWidth : 0;
          const val = clampCorr(getCell(jointCorr, i, j) + d);
          setCell(pert, i, j, val);
          setCell(pert, j, i, val);
        }
      }
      const pSds =
        jointSds !== undefined
          ? jointSds.map((sd) =>
              Math.max(1e-9, sd + (sdHalfWidth > 0 ? (2 * rng() - 1) * sdHalfWidth : 0)),
            )
          : undefined;
      const snap = solveMediationSnapshot(pert, input.n, mCount, covCount, pSds);
      if (snap !== null) recordSnap(snap);
    }
  }

  const aVecBeta: number[] = [];
  const bVecBeta: number[] = [];
  const aVecB: number[] = [];
  const bVecB: number[] = [];
  const specificIndirect: SpecificIndirectEffect[] = [];

  for (let m = 0; m < mCount; m++) {
    const aCoef = mediatorModels[m]?.coefficients[0];
    const bCoef = directModel.coefficients[1 + m];
    if (aCoef === undefined || bCoef === undefined) {
      return fail("Failed to extract mediator path estimates.");
    }
    aVecBeta.push(aCoef.beta);
    bVecBeta.push(bCoef.beta);

    const abBeta = aCoef.beta * bCoef.beta;
    const sobelVarBeta =
      aCoef.beta * aCoef.beta * bCoef.seBeta * bCoef.seBeta +
      bCoef.beta * bCoef.beta * aCoef.seBeta * aCoef.seBeta;
    const aroianVarBeta = sobelVarBeta + aCoef.seBeta * aCoef.seBeta * bCoef.seBeta * bCoef.seBeta;
    const sobelSeBeta = Math.sqrt(Math.max(0, sobelVarBeta));
    const aroianSeBeta = Math.sqrt(Math.max(0, aroianVarBeta));
    const sobelZBeta = sobelSeBeta > 0 ? abBeta / sobelSeBeta : Number.NaN;
    const aroianZBeta = aroianSeBeta > 0 ? abBeta / aroianSeBeta : Number.NaN;

    let indirectB: number | undefined;
    let sobelSeB: number | undefined;
    let aroianSeB: number | undefined;
    let sobelZB: number | undefined;
    let sobelPB: number | undefined;
    let aroianZB: number | undefined;
    let aroianPB: number | undefined;

    if (
      aCoef.b !== undefined &&
      aCoef.seB !== undefined &&
      bCoef.b !== undefined &&
      bCoef.seB !== undefined
    ) {
      aVecB.push(aCoef.b);
      bVecB.push(bCoef.b);
      indirectB = aCoef.b * bCoef.b;
      const sobelVarB =
        aCoef.b * aCoef.b * bCoef.seB * bCoef.seB +
        bCoef.b * bCoef.b * aCoef.seB * aCoef.seB;
      const aroianVarB = sobelVarB + aCoef.seB * aCoef.seB * bCoef.seB * bCoef.seB;
      sobelSeB = Math.sqrt(Math.max(0, sobelVarB));
      aroianSeB = Math.sqrt(Math.max(0, aroianVarB));
      sobelZB = sobelSeB > 0 ? indirectB / sobelSeB : Number.NaN;
      sobelPB = pFromZ(sobelZB);
      aroianZB = aroianSeB > 0 ? indirectB / aroianSeB : Number.NaN;
      aroianPB = pFromZ(aroianZB);
    }

    specificIndirect.push({
      mediator: medNames[m] ?? `M${m + 1}`,
      a: {
        beta: aCoef.beta,
        seBeta: aCoef.seBeta,
        t: aCoef.t,
        p: aCoef.p,
        b: aCoef.b,
        seB: aCoef.seB,
        betaEnvelope: aCoef.roundingEnvelope.beta,
        bEnvelope: aCoef.roundingEnvelope.b,
      },
      b: {
        beta: bCoef.beta,
        seBeta: bCoef.seBeta,
        t: bCoef.t,
        p: bCoef.p,
        b: bCoef.b,
        seB: bCoef.seB,
        betaEnvelope: bCoef.roundingEnvelope.beta,
        bEnvelope: bCoef.roundingEnvelope.b,
      },
      indirectBeta: abBeta,
      sobelSeBeta,
      aroianSeBeta,
      sobelZBeta,
      sobelPBeta: pFromZ(sobelZBeta),
      aroianZBeta,
      aroianPBeta: pFromZ(aroianZBeta),
      indirectBetaEnvelope: indirectBetaEnvelopes[m] ?? { min: abBeta, max: abBeta },
      indirectB,
      sobelSeB,
      aroianSeB,
      sobelZB,
      sobelPB,
      aroianZB,
      aroianPB,
      indirectBEnvelope: indirectBEnvelopes?.[m],
    });
  }

  const totalIndirectBeta = specificIndirect.reduce((acc, item) => acc + item.indirectBeta, 0);
  const totalIndirectVarBeta =
    quadraticForm(bVecBeta, covABeta) + quadraticForm(aVecBeta, covBBeta);
  const totalIndirectSeBeta = Math.sqrt(Math.max(0, totalIndirectVarBeta));
  const totalIndirectZBeta =
    totalIndirectSeBeta > 0 ? totalIndirectBeta / totalIndirectSeBeta : Number.NaN;

  let totalIndirectB: number | undefined;
  let totalIndirectSeB: number | undefined;
  let totalIndirectZB: number | undefined;
  let totalIndirectPB: number | undefined;
  let cMinusCPrimeB: number | undefined;
  let decompositionDiscrepancyB: number | undefined;

  if (
    covAB !== undefined &&
    covBB !== undefined &&
    aVecB.length === mCount &&
    bVecB.length === mCount &&
    totalCoef.b !== undefined &&
    directCoef.b !== undefined
  ) {
    totalIndirectB = specificIndirect.reduce((acc, item) => acc + (item.indirectB ?? 0), 0);
    const totalVarB = quadraticForm(bVecB, covAB) + quadraticForm(aVecB, covBB);
    totalIndirectSeB = Math.sqrt(Math.max(0, totalVarB));
    totalIndirectZB = totalIndirectSeB > 0 ? totalIndirectB / totalIndirectSeB : Number.NaN;
    totalIndirectPB = pFromZ(totalIndirectZB);
    cMinusCPrimeB = totalCoef.b - directCoef.b;
    decompositionDiscrepancyB = Math.abs(cMinusCPrimeB - totalIndirectB);
  }

  const cMinusCPrimeBeta = totalCoef.beta - directCoef.beta;
  const decompositionDiscrepancyBeta = Math.abs(cMinusCPrimeBeta - totalIndirectBeta);

  return {
    ok: true,
    n: input.n,
    x: xName,
    mediators: medNames,
    y: yName,
    covariates: covNames,
    totalEffect: {
      beta: totalCoef.beta,
      seBeta: totalCoef.seBeta,
      t: totalCoef.t,
      p: totalCoef.p,
      b: totalCoef.b,
      seB: totalCoef.seB,
      betaEnvelope: totalCoef.roundingEnvelope.beta,
      bEnvelope: totalCoef.roundingEnvelope.b,
    },
    directEffect: {
      beta: directCoef.beta,
      seBeta: directCoef.seBeta,
      t: directCoef.t,
      p: directCoef.p,
      b: directCoef.b,
      seB: directCoef.seB,
      betaEnvelope: directCoef.roundingEnvelope.beta,
      bEnvelope: directCoef.roundingEnvelope.b,
    },
    specificIndirect,
    totalIndirectBeta,
    totalIndirectSeBeta,
    totalIndirectZBeta,
    totalIndirectPBeta: pFromZ(totalIndirectZBeta),
    totalIndirectBetaEnvelope,
    totalIndirectB,
    totalIndirectSeB,
    totalIndirectZB,
    totalIndirectPB,
    totalIndirectBEnvelope,
    cMinusCPrimeBeta,
    decompositionDiscrepancyBeta,
    cMinusCPrimeB,
    decompositionDiscrepancyB,
    covABeta,
    covBBeta,
    covAB,
    covBB,
    illConditioned:
      totalModel.illConditioned ||
      directModel.illConditioned ||
      mediatorModels.some((model) => model.illConditioned),
  };
}

function scaleCorrelationToCovariance(
  corr: readonly (readonly number[])[],
  sds: readonly number[],
): number[][] {
  const p = corr.length;
  const out = createZeroMatrix(p, p);
  for (let i = 0; i < p; i++) {
    const si = getVec(sds, i);
    for (let j = 0; j < p; j++) {
      setCell(out, i, j, getCell(corr, i, j) * si * getVec(sds, j));
    }
  }
  return out;
}

function covarianceToCorrelation(cov: readonly (readonly number[])[]): number[][] {
  const p = cov.length;
  const out = createZeroMatrix(p, p);
  const sds = Array.from({ length: p }, (_, i) => Math.sqrt(Math.max(0, getCell(cov, i, i))));
  for (let i = 0; i < p; i++) {
    setCell(out, i, i, 1);
    const si = getVec(sds, i);
    for (let j = i + 1; j < p; j++) {
      const sj = getVec(sds, j);
      const r = si > 0 && sj > 0 ? getCell(cov, i, j) / (si * sj) : Number.NaN;
      setCell(out, i, j, r);
      setCell(out, j, i, r);
    }
  }
  return out;
}

function buildCfaImpliedCovariance(
  loadings: readonly (readonly number[])[],
  factorCorrelations?: readonly (readonly number[])[],
  uniquenesses?: readonly number[],
  observedDiag?: readonly number[],
): number[][] | null {
  const p = loadings.length;
  if (p === 0) return null;
  const firstRow = loadings[0];
  if (firstRow === undefined || firstRow.length === 0) return null;
  const m = firstRow.length;
  for (let i = 0; i < p; i++) {
    const row = loadings[i];
    if (row === undefined || row.length !== m || !row.every(Number.isFinite)) return null;
  }
  const phi =
    factorCorrelations !== undefined
      ? cloneMatrix(factorCorrelations)
      : createIdentityMatrix(m);
  if (phi.length !== m || !phi.every((row) => row.length === m && row.every(Number.isFinite))) {
    return null;
  }

  const lambdaPhi = createZeroMatrix(p, m);
  for (let i = 0; i < p; i++) {
    for (let k = 0; k < m; k++) {
      let sum = 0;
      for (let l = 0; l < m; l++) {
        sum += getCell(loadings, i, l) * getCell(phi, l, k);
      }
      setCell(lambdaPhi, i, k, sum);
    }
  }

  const sigma = createZeroMatrix(p, p);
  for (let i = 0; i < p; i++) {
    for (let j = 0; j < p; j++) {
      let sum = 0;
      for (let k = 0; k < m; k++) {
        sum += getCell(lambdaPhi, i, k) * getCell(loadings, j, k);
      }
      setCell(sigma, i, j, sum);
    }
  }

  if (uniquenesses !== undefined) {
    if (uniquenesses.length !== p || !uniquenesses.every(Number.isFinite)) return null;
    for (let i = 0; i < p; i++) {
      setCell(sigma, i, i, getCell(sigma, i, i) + getVec(uniquenesses, i));
    }
  } else {
    for (let i = 0; i < p; i++) {
      const targetVar = observedDiag !== undefined ? getVec(observedDiag, i) : 1;
      const communality = getCell(sigma, i, i);
      setCell(sigma, i, i, communality + (targetVar - communality));
    }
  }
  return sigma;
}

export function evaluateImpliedCovarianceFit(
  input: ImpliedCovarianceInput,
): ImpliedCovarianceResult {
  const p = input.observed.length;
  const emptyDiag = diagnoseMomentMatrix([]);
  const fail = (
    reason: string,
    obsDiag: MomentMatrixDiagnostics = emptyDiag,
    impDiag: MomentMatrixDiagnostics = emptyDiag,
  ): ImpliedCovarianceResult => ({
    ok: false,
    reason,
    dimension: p,
    n: input.n,
    df: input.df,
    observedCovariance: [],
    impliedCovariance: [],
    residualMatrix: [],
    correlationResidualMatrix: [],
    srmr: Number.NaN,
    srmrFull: Number.NaN,
    srmrOffDiagonal: Number.NaN,
    maxAbsResidual: Number.NaN,
    maxAbsCorrelationResidual: Number.NaN,
    largestCorrelationResidualPair: {
      row: -1,
      col: -1,
      observed: Number.NaN,
      implied: Number.NaN,
      residual: Number.NaN,
    },
    fMl: Number.NaN,
    chi2Nm1: Number.NaN,
    chi2N: Number.NaN,
    observedDiagnostics: obsDiag,
    impliedDiagnostics: impDiag,
  });

  if (p < 2) return fail("Observed matrix must have dimension at least 2.");
  if (!Number.isFinite(input.n) || input.n <= 2) {
    return fail(`Sample size n (${input.n}) must exceed 2.`);
  }

  const isCorrInput = input.isCorrelation !== false && input.sds === undefined
    ? true
    : input.isCorrelation === true;
  const hasSds = input.sds !== undefined;
  if (
    hasSds &&
    (input.sds?.length !== p || !(input.sds?.every((s) => Number.isFinite(s) && s > 0) ?? false))
  ) {
    return fail("SD vector must match observed matrix dimension with strictly positive values.");
  }

  const observedCovariance =
    hasSds && input.isCorrelation !== false
      ? scaleCorrelationToCovariance(input.observed, input.sds ?? [])
      : cloneMatrix(input.observed);

  const decimals = input.corrDecimals ?? inferMatrixDecimals(input.observed, isCorrInput);
  const obsDiag = diagnoseMomentMatrix(observedCovariance, {
    isCorrelation: !hasSds && input.isCorrelation !== false,
    decimals,
  });
  if (obsDiag.status !== "positive_definite") {
    return fail(
      `Observed moment matrix is ${obsDiag.status}: ${obsDiag.issues.join(" ")}`,
      obsDiag,
    );
  }

  let impliedCovariance: number[][] | null = null;
  if (input.implied !== undefined) {
    if (input.implied.length !== p) {
      return fail("Implied matrix dimension must match observed matrix dimension.", obsDiag);
    }
    const impliedUnitDiag = input.implied.every(
      (row, idx) => Math.abs(getVec(row, idx) - 1) <= 1e-9,
    );
    impliedCovariance =
      hasSds && input.isCorrelation === true && impliedUnitDiag
        ? scaleCorrelationToCovariance(input.implied, input.sds ?? [])
        : cloneMatrix(input.implied);
  } else if (input.loadings !== undefined) {
    const obsDiagVals = Array.from({ length: p }, (_, i) => getCell(observedCovariance, i, i));
    impliedCovariance = buildCfaImpliedCovariance(
      input.loadings,
      input.factorCorrelations,
      input.uniquenesses,
      obsDiagVals,
    );
  } else {
    return fail("Provide either an implied matrix or CFA loadings.", obsDiag);
  }

  if (impliedCovariance === null || impliedCovariance.length !== p) {
    return fail("Could not construct a valid implied covariance matrix.", obsDiag);
  }

  const impDiag = diagnoseMomentMatrix(impliedCovariance, {
    isCorrelation: false,
    decimals,
  });
  if (impDiag.status !== "positive_definite") {
    return fail(
      `Implied covariance matrix is ${impDiag.status}: ${impDiag.issues.join(" ")}`,
      obsDiag,
      impDiag,
    );
  }

  const obsCorr = covarianceToCorrelation(observedCovariance);
  const impCorr = covarianceToCorrelation(impliedCovariance);
  const residualMatrix = createZeroMatrix(p, p);
  const correlationResidualMatrix = createZeroMatrix(p, p);

  let sumSqFull = 0;
  let countFull = 0;
  let sumSqOffDiag = 0;
  let countOffDiag = 0;
  let maxAbsResidual = 0;
  let maxAbsCorrelationResidual = 0;
  let worstPair = { row: 0, col: 1, observed: 0, implied: 0, residual: 0 };

  for (let i = 0; i < p; i++) {
    const sii = getCell(observedCovariance, i, i);
    for (let j = 0; j < p; j++) {
      const res = getCell(observedCovariance, i, j) - getCell(impliedCovariance, i, j);
      const corrRes = getCell(obsCorr, i, j) - getCell(impCorr, i, j);
      setCell(residualMatrix, i, j, res);
      setCell(correlationResidualMatrix, i, j, corrRes);
      if (Math.abs(res) > maxAbsResidual) maxAbsResidual = Math.abs(res);
      if (j <= i) {
        const sjj = getCell(observedCovariance, j, j);
        const stdRes = res / Math.sqrt(sii * sjj);
        sumSqFull += stdRes * stdRes;
        countFull += 1;
      }
      if (j < i) {
        sumSqOffDiag += corrRes * corrRes;
        countOffDiag += 1;
        if (Math.abs(corrRes) >= maxAbsCorrelationResidual) {
          maxAbsCorrelationResidual = Math.abs(corrRes);
          worstPair = {
            row: i,
            col: j,
            observed: getCell(obsCorr, i, j),
            implied: getCell(impCorr, i, j),
            residual: corrRes,
          };
        }
      }
    }
  }

  const srmrFull = countFull > 0 ? Math.sqrt(sumSqFull / countFull) : 0;
  const srmrOffDiagonal = countOffDiag > 0 ? Math.sqrt(sumSqOffDiag / countOffDiag) : 0;

  const sigmaInv = invertSymmetricPd(impliedCovariance);
  if (sigmaInv === null) {
    return fail("Implied covariance matrix could not be inverted.", obsDiag, impDiag);
  }
  const obsEig = jacobiEigenSymmetric(observedCovariance);
  const impEig = jacobiEigenSymmetric(impliedCovariance);

  let traceTerm = 0;
  for (let i = 0; i < p; i++) {
    for (let j = 0; j < p; j++) {
      traceTerm += getCell(observedCovariance, i, j) * getCell(sigmaInv, j, i);
    }
  }

  const rawFMl = impEig.logDeterminant - obsEig.logDeterminant + traceTerm - p;
  const fMl = rawFMl < 0 && rawFMl > -1e-11 ? 0 : Math.max(0, rawFMl);
  const chi2Nm1 = (input.n - 1) * fMl;
  const chi2N = input.n * fMl;

  let pValueNm1: number | undefined;
  let pValueN: number | undefined;
  let rmsea: number | undefined;
  let rmseaN: number | undefined;
  if (input.df !== undefined && Number.isFinite(input.df) && input.df > 0) {
    pValueNm1 = pFromChi2(chi2Nm1, input.df);
    pValueN = pFromChi2(chi2N, input.df);
    rmsea = Math.sqrt(Math.max(0, (chi2Nm1 - input.df) / (input.df * (input.n - 1))));
    rmseaN = Math.sqrt(Math.max(0, (chi2N - input.df) / (input.df * input.n)));
  }

  return {
    ok: true,
    dimension: p,
    n: input.n,
    df: input.df,
    observedCovariance,
    impliedCovariance,
    residualMatrix,
    correlationResidualMatrix,
    srmr: srmrFull,
    srmrFull,
    srmrOffDiagonal,
    maxAbsResidual,
    maxAbsCorrelationResidual,
    largestCorrelationResidualPair: worstPair,
    fMl,
    chi2Nm1,
    chi2N,
    pValueNm1,
    pValueN,
    rmsea,
    rmseaN,
    observedDiagnostics: obsDiag,
    impliedDiagnostics: impDiag,
  };
}
