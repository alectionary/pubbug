/**
 * Pure-TypeScript genomics assay, barcode, and sequencing-accession QC engine.
 *
 * Ports deterministic validation logic from three MIT-licensed Pachter Lab tools:
 * - pachterlab/qcbc (commit 5f7f04215ae19e2b82330bbc3d81fd250942bc4b; MIT, "Copyright (c) 2022 Sina Booeshaghi"):
 *   ambiguous shared subsequences, homopolymer runs, base/positional entropy, pairwise Hamming distance,
 *   and Hamming-bound barcode-space feasibility.
 * - pachterlab/seqspec (commit 0771046233fdf93542253c28ecda75054b730080; MIT, "Copyright (c) 2022 Sina Booeshaghi"):
 *   assay schema & 15 structural `seqspec check` validations including read-length bounds and overlapping read regions.
 * - pachterlab/ffq (commit 4bed3242129fec509f6a81bb2729366ef28255ef; MIT, "Copyright (c) 2020 Sina Booeshaghi, Joseph Min"):
 *   INSDC/GEO/ENCODE/BioSample accession validation, range expansion, file-URL classification,
 *   canonical metadata endpoint construction, and manuscript data-availability anomaly screening.
 */

import type { AdvancedFinding } from "./advanced";
import type { CodeAuditFinding } from "./code-audit";

export type GenomicsSeverity = "error" | "warning" | "info";
export type GenomicsPeerSource = "qcbc" | "seqspec" | "ffq";

export interface GenomicsDiagnostic {
  source: GenomicsPeerSource;
  severity: GenomicsSeverity;
  checkType: string;
  target: string;
  message: string;
  details?: Record<string, string | number | boolean>;
}

export interface BarcodeEntry {
  sequence: string;
  name: string;
  line: number;
}

export interface AmbiguousSubsequenceHit {
  kmer: string;
  barcodes: string[];
  reverseComplement: boolean;
}

export interface BarcodeContentRow {
  name: string;
  sequence: string;
  length: number;
  counts: { A: number; T: number; C: number; G: number; other: number };
  frequencies: { A: number; T: number; C: number; G: number };
  gcFraction: number;
  normalizedEntropy: number;
}

export interface PositionalContentRow {
  position: number;
  total: number;
  counts: { A: number; T: number; C: number; G: number; other: number };
  frequencies: { A: number; T: number; C: number; G: number };
  normalizedEntropy: number;
}

export interface HomopolymerRow {
  name: string;
  sequence: string;
  maxRunLength: number;
  runsByLength: Record<number, number>;
}

export interface PairwiseDistanceSummary {
  evaluatedCount: number;
  truncated: boolean;
  equalLength: boolean;
  minDistance: number | null;
  minRcDistance: number | null;
  zeroDistancePairs: Array<[string, string]>;
  unitDistancePairs: Array<[string, string]>;
  distanceHistogram: Record<number, number>;
}

export interface BarcodeVolumeSummary {
  minBarcodeLength: number;
  barcodeCount: number;
  totalSpace: number;
  hammingBound: number | null;
  minHammingDistance: number | null;
  utilizationFraction: number;
  exceedsHammingBound: boolean;
}

export interface BarcodeAuditOptions {
  subseqLength?: number;
  includeReverseComplement?: boolean;
  homopolymerWarnLength?: number;
  homopolymerErrorLength?: number;
  maxPairwiseCount?: number;
  claimedMinHammingDistance?: number;
  minPositionalEntropy?: number;
}

export interface BarcodeAuditReport {
  entries: BarcodeEntry[];
  minLength: number;
  maxLength: number;
  subseqLength: number;
  ambiguousSubsequences: AmbiguousSubsequenceHit[];
  content: BarcodeContentRow[];
  positionalContent: PositionalContentRow[];
  homopolymers: HomopolymerRow[];
  pairwiseDistance: PairwiseDistanceSummary;
  volume: BarcodeVolumeSummary;
  diagnostics: GenomicsDiagnostic[];
}

const DNA_COMPLEMENT: Record<string, string> = {
  A: "T",
  T: "A",
  C: "G",
  G: "C",
  R: "Y",
  Y: "R",
  S: "S",
  W: "W",
  K: "M",
  M: "K",
  B: "V",
  V: "B",
  D: "H",
  H: "D",
  N: "N",
  X: "X",
};

const STRICT_ACGT_RE = /^[ACGT]+$/;
const ACGTN_RE = /^[ACGTN]+$/;
const HEADER_TOKENS = new Set([
  "barcode",
  "barcodes",
  "seq",
  "sequence",
  "sequences",
  "oligo",
  "guide",
  "sgrna",
  "id",
  "name",
  "feature",
  "feature_id",
  "target",
]);

export function reverseComplementDna(seq: string): string {
  const upper = seq.toUpperCase();
  let out = "";
  for (let i = upper.length - 1; i >= 0; i -= 1) {
    const ch = upper[i] ?? "";
    out += DNA_COMPLEMENT[ch] ?? ch;
  }
  return out;
}

export function hammingDistance(a: string, b: string): number {
  if (a.length !== b.length) return -1;
  let dist = 0;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) dist += 1;
  }
  return dist;
}

export function parseBarcodeList(text: string): BarcodeEntry[] {
  const entries: BarcodeEntry[] = [];
  const lines = text.split(/\r?\n/);
  for (let idx = 0; idx < lines.length; idx += 1) {
    const raw = (lines[idx] ?? "").trim();
    if (!raw || raw.startsWith("#")) continue;
    const cols = raw.includes("\t")
      ? raw.split("\t").map((c) => c.trim())
      : raw.includes(",")
        ? raw.split(",").map((c) => c.trim())
        : raw.split(/\s+/);
    const first = cols[0] ?? "";
    const second = cols[1] ?? "";
    if (!first) continue;

    if (
      entries.length === 0 &&
      HEADER_TOKENS.has(first.toLowerCase()) &&
      (!second || HEADER_TOKENS.has(second.toLowerCase()))
    ) {
      continue;
    }

    if (cols.length >= 2 && second) {
      const firstUpper = first.toUpperCase();
      const secondUpper = second.toUpperCase();
      const firstLooksDna = ACGTN_RE.test(firstUpper);
      const secondLooksDna = ACGTN_RE.test(secondUpper);
      if (!firstLooksDna && secondLooksDna) {
        entries.push({ sequence: secondUpper, name: first, line: idx + 1 });
      } else {
        entries.push({ sequence: firstUpper, name: second, line: idx + 1 });
      }
    } else {
      entries.push({
        sequence: first.toUpperCase(),
        name: `bc_${entries.length}`,
        line: idx + 1,
      });
    }
  }
  return entries;
}

function normalizedShannonEntropy4(a: number, t: number, c: number, g: number): number {
  const total = a + t + c + g;
  if (total <= 0) return 0;
  const counts = [a, t, c, g];
  let h = 0;
  for (const n of counts) {
    if (n > 0) {
      const p = n / total;
      h -= p * Math.log2(p);
    }
  }
  return h / 2;
}

export function qcbcOptimalSubseqLength(minLen: number): number {
  if (minLen <= 0) return 0;
  if (minLen <= 2) return minLen;
  return minLen % 2 === 1 ? minLen : minLen - 1;
}

export function qcbcAmbiguousSubsequences(
  entries: BarcodeEntry[],
  options?: { subseqLength?: number; includeReverseComplement?: boolean },
): { subseqLength: number; hits: AmbiguousSubsequenceHit[] } {
  const validLengths = entries.map((e) => e.sequence.length).filter((n) => n > 0);
  if (validLengths.length === 0) return { subseqLength: 0, hits: [] };

  const minLen = Math.min(...validLengths);
  const optimalL = qcbcOptimalSubseqLength(minLen);
  let k = options?.subseqLength ?? optimalL;
  if (k < 2 || k > optimalL) {
    k = optimalL;
  }
  if (k < 1) return { subseqLength: 0, hits: [] };

  const includeRc = options?.includeReverseComplement ?? false;
  const ecMap = new Map<string, Set<string>>();

  const addKmers = (seq: string, label: string): void => {
    if (seq.length < k) return;
    for (let i = 0; i <= seq.length - k; i += 1) {
      const kmer = seq.slice(i, i + k);
      let bucket = ecMap.get(kmer);
      if (!bucket) {
        bucket = new Set<string>();
        ecMap.set(kmer, bucket);
      }
      bucket.add(label);
    }
  };

  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    if (!entry) continue;
    const tag = `${entry.name}#${i}`;
    addKmers(entry.sequence, tag);
    if (includeRc) {
      addKmers(reverseComplementDna(entry.sequence), `${entry.name}_rc#${i}`);
    }
  }

  const hits: AmbiguousSubsequenceHit[] = [];
  for (const [kmer, taggedSet] of ecMap.entries()) {
    const originIndices = new Set<string>();
    const names: string[] = [];
    let hasRc = false;
    for (const tagged of taggedSet) {
      const hashPos = tagged.lastIndexOf("#");
      const rawName = hashPos >= 0 ? tagged.slice(0, hashPos) : tagged;
      const originIdx = hashPos >= 0 ? tagged.slice(hashPos + 1) : tagged;
      originIndices.add(originIdx);
      names.push(rawName);
      if (rawName.endsWith("_rc")) hasRc = true;
    }
    if (originIndices.size > 1) {
      hits.push({
        kmer,
        barcodes: names,
        reverseComplement: hasRc,
      });
    }
  }

  return { subseqLength: k, hits };
}

export function qcbcBaseContent(entries: BarcodeEntry[]): BarcodeContentRow[] {
  const rows: BarcodeContentRow[] = [];
  for (const entry of entries) {
    let a = 0;
    let t = 0;
    let c = 0;
    let g = 0;
    let other = 0;
    for (let i = 0; i < entry.sequence.length; i += 1) {
      const ch = entry.sequence[i];
      if (ch === "A") a += 1;
      else if (ch === "T") t += 1;
      else if (ch === "C") c += 1;
      else if (ch === "G") g += 1;
      else other += 1;
    }
    const len = entry.sequence.length;
    const denom = len > 0 ? len : 1;
    rows.push({
      name: entry.name,
      sequence: entry.sequence,
      length: len,
      counts: { A: a, T: t, C: c, G: g, other },
      frequencies: { A: a / denom, T: t / denom, C: c / denom, G: g / denom },
      gcFraction: len > 0 ? (c + g) / len : 0,
      normalizedEntropy: normalizedShannonEntropy4(a, t, c, g),
    });
  }
  return rows;
}

export function qcbcPositionalContent(entries: BarcodeEntry[]): PositionalContentRow[] {
  if (entries.length === 0) return [];
  let maxLen = 0;
  for (const e of entries) {
    if (e.sequence.length > maxLen) maxLen = e.sequence.length;
  }
  const rows: PositionalContentRow[] = [];
  for (let pos = 0; pos < maxLen; pos += 1) {
    let a = 0;
    let t = 0;
    let c = 0;
    let g = 0;
    let other = 0;
    let total = 0;
    for (const entry of entries) {
      if (pos >= entry.sequence.length) continue;
      total += 1;
      const ch = entry.sequence[pos];
      if (ch === "A") a += 1;
      else if (ch === "T") t += 1;
      else if (ch === "C") c += 1;
      else if (ch === "G") g += 1;
      else other += 1;
    }
    const denom = total > 0 ? total : 1;
    rows.push({
      position: pos,
      total,
      counts: { A: a, T: t, C: c, G: g, other },
      frequencies: { A: a / denom, T: t / denom, C: c / denom, G: g / denom },
      normalizedEntropy: normalizedShannonEntropy4(a, t, c, g),
    });
  }
  return rows;
}

export function qcbcHomopolymers(entries: BarcodeEntry[]): HomopolymerRow[] {
  const rows: HomopolymerRow[] = [];
  for (const entry of entries) {
    const runsByLength: Record<number, number> = {};
    let maxRunLength = 0;
    let runBase = "";
    let runLen = 0;
    const seq = entry.sequence;
    for (let i = 0; i < seq.length; i += 1) {
      const ch = seq[i] ?? "";
      if (ch === runBase) {
        runLen += 1;
      } else {
        if (runLen >= 2) {
          runsByLength[runLen] = (runsByLength[runLen] ?? 0) + 1;
          if (runLen > maxRunLength) maxRunLength = runLen;
        }
        runBase = ch;
        runLen = 1;
      }
    }
    if (runLen >= 2) {
      runsByLength[runLen] = (runsByLength[runLen] ?? 0) + 1;
      if (runLen > maxRunLength) maxRunLength = runLen;
    }
    if (maxRunLength === 0 && seq.length > 0) maxRunLength = 1;
    rows.push({
      name: entry.name,
      sequence: seq,
      maxRunLength,
      runsByLength,
    });
  }
  return rows;
}

function popcountMismatch2Bit(diff: number): number {
  let v = (diff | (diff >>> 1)) & 0x55555555;
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  v = (v + (v >>> 4)) & 0x0f0f0f0f;
  return Math.imul(v, 0x01010101) >>> 24;
}

function encodeBase2Bit(code: number): number {
  if (code === 65) return 0;
  if (code === 67) return 1;
  if (code === 71) return 2;
  if (code === 84) return 3;
  return -1;
}

export function qcbcPairwiseDistance(
  entries: BarcodeEntry[],
  options?: { reverseComplement?: boolean; maxPairwiseCount?: number },
): PairwiseDistanceSummary {
  const maxN = options?.maxPairwiseCount ?? 2000;
  const checkRc = options?.reverseComplement ?? false;
  if (entries.length < 2) {
    return {
      evaluatedCount: entries.length,
      truncated: false,
      equalLength: true,
      minDistance: null,
      minRcDistance: null,
      zeroDistancePairs: [],
      unitDistancePairs: [],
      distanceHistogram: {},
    };
  }

  const firstLen = entries[0]?.sequence.length ?? 0;
  const equalLength = entries.every((e) => e.sequence.length === firstLen && firstLen > 0);
  if (!equalLength) {
    return {
      evaluatedCount: Math.min(entries.length, maxN),
      truncated: entries.length > maxN,
      equalLength: false,
      minDistance: null,
      minRcDistance: null,
      zeroDistancePairs: [],
      unitDistancePairs: [],
      distanceHistogram: {},
    };
  }

  const n = Math.min(entries.length, maxN);
  const canPack = firstLen <= 32;
  const twoWord = firstLen > 16;
  const w0 = new Uint32Array(canPack ? n : 0);
  const w1 = new Uint32Array(canPack && twoWord ? n : 0);
  const rcW0 = new Uint32Array(canPack && checkRc ? n : 0);
  const rcW1 = new Uint32Array(canPack && checkRc && twoWord ? n : 0);
  const isPacked = new Uint8Array(n);
  let allPacked = canPack;

  for (let i = 0; i < n; i += 1) {
    const seq = entries[i]?.sequence ?? "";
    if (!canPack) break;
    let p0 = 0;
    let p1 = 0;
    let ok = true;
    for (let k = 0; k < firstLen; k += 1) {
      const b = encodeBase2Bit(seq.charCodeAt(k));
      if (b < 0) {
        ok = false;
        break;
      }
      if (k < 16) p0 |= b << (k * 2);
      else p1 |= b << ((k - 16) * 2);
    }
    if (ok) {
      w0[i] = p0 >>> 0;
      if (twoWord) w1[i] = p1 >>> 0;
      isPacked[i] = 1;
      if (checkRc) {
        let r0 = 0;
        let r1 = 0;
        for (let k = 0; k < firstLen; k += 1) {
          const b = 3 - encodeBase2Bit(seq.charCodeAt(firstLen - 1 - k));
          if (k < 16) r0 |= b << (k * 2);
          else r1 |= b << ((k - 16) * 2);
        }
        rcW0[i] = r0 >>> 0;
        if (twoWord) rcW1[i] = r1 >>> 0;
      }
    } else {
      allPacked = false;
    }
  }

  let seqCodes: Uint16Array | null = null;
  let rcCodes: Uint16Array | null = null;
  if (!allPacked) {
    seqCodes = new Uint16Array(n * firstLen);
    rcCodes = checkRc ? new Uint16Array(n * firstLen) : null;
    for (let i = 0; i < n; i += 1) {
      const seq = entries[i]?.sequence ?? "";
      const base = i * firstLen;
      for (let k = 0; k < firstLen; k += 1) {
        seqCodes[base + k] = seq.charCodeAt(k);
      }
      if (checkRc && rcCodes) {
        const rc = reverseComplementDna(seq);
        for (let k = 0; k < firstLen; k += 1) {
          rcCodes[base + k] = rc.charCodeAt(k);
        }
      }
    }
  }

  let minDistance: number | null = null;
  let minRcDistance: number | null = null;
  const zeroDistancePairs: Array<[string, string]> = [];
  const unitDistancePairs: Array<[string, string]> = [];
  const histArr = new Int32Array(firstLen + 1);

  if (allPacked && !twoWord && !checkRc) {
    let minD = firstLen + 1;
    for (let i = 0; i < n; i += 1) {
      const ai = w0[i] ?? 0;
      for (let j = i + 1; j < n; j += 1) {
        const d = popcountMismatch2Bit(ai ^ (w0[j] ?? 0));
        histArr[d] = (histArr[d] ?? 0) + 1;
        if (d < minD) minD = d;
        if (d === 0 && zeroDistancePairs.length < 50) {
          const ei = entries[i];
          const ej = entries[j];
          if (ei && ej) zeroDistancePairs.push([ei.name, ej.name]);
        } else if (d === 1 && unitDistancePairs.length < 50) {
          const ei = entries[i];
          const ej = entries[j];
          if (ei && ej) unitDistancePairs.push([ei.name, ej.name]);
        }
      }
    }
    minDistance = minD;
  } else if (allPacked && !twoWord && checkRc) {
    let minD = firstLen + 1;
    let minRc = firstLen + 1;
    for (let i = 0; i < n; i += 1) {
      const ai = w0[i] ?? 0;
      for (let j = i + 1; j < n; j += 1) {
        const d = popcountMismatch2Bit(ai ^ (w0[j] ?? 0));
        histArr[d] = (histArr[d] ?? 0) + 1;
        if (d < minD) minD = d;
        if (d === 0 && zeroDistancePairs.length < 50) {
          const ei = entries[i];
          const ej = entries[j];
          if (ei && ej) zeroDistancePairs.push([ei.name, ej.name]);
        } else if (d === 1 && unitDistancePairs.length < 50) {
          const ei = entries[i];
          const ej = entries[j];
          if (ei && ej) unitDistancePairs.push([ei.name, ej.name]);
        }
        const dRc = popcountMismatch2Bit(ai ^ (rcW0[j] ?? 0));
        if (dRc < minRc) minRc = dRc;
      }
    }
    minDistance = minD;
    minRcDistance = minRc;
  } else if (allPacked) {
    let minD = firstLen + 1;
    let minRc = firstLen + 1;
    for (let i = 0; i < n; i += 1) {
      const a0 = w0[i] ?? 0;
      const a1 = w1[i] ?? 0;
      for (let j = i + 1; j < n; j += 1) {
        const d =
          popcountMismatch2Bit(a0 ^ (w0[j] ?? 0)) +
          popcountMismatch2Bit(a1 ^ (w1[j] ?? 0));
        histArr[d] = (histArr[d] ?? 0) + 1;
        if (d < minD) minD = d;
        if (d === 0 && zeroDistancePairs.length < 50) {
          const ei = entries[i];
          const ej = entries[j];
          if (ei && ej) zeroDistancePairs.push([ei.name, ej.name]);
        } else if (d === 1 && unitDistancePairs.length < 50) {
          const ei = entries[i];
          const ej = entries[j];
          if (ei && ej) unitDistancePairs.push([ei.name, ej.name]);
        }
        if (checkRc) {
          const dRc =
            popcountMismatch2Bit(a0 ^ (rcW0[j] ?? 0)) +
            popcountMismatch2Bit(a1 ^ (rcW1[j] ?? 0));
          if (dRc < minRc) minRc = dRc;
        }
      }
    }
    minDistance = minD;
    if (checkRc) minRcDistance = minRc;
  } else if (seqCodes) {
    let minD = firstLen + 1;
    let minRc = firstLen + 1;
    for (let i = 0; i < n; i += 1) {
      const pi = isPacked[i] === 1;
      const a0 = pi ? (w0[i] ?? 0) : 0;
      const a1 = pi && twoWord ? (w1[i] ?? 0) : 0;
      const baseI = i * firstLen;
      for (let j = i + 1; j < n; j += 1) {
        let d = 0;
        if (pi && isPacked[j] === 1) {
          d = popcountMismatch2Bit(a0 ^ (w0[j] ?? 0));
          if (twoWord) d += popcountMismatch2Bit(a1 ^ (w1[j] ?? 0));
        } else {
          const baseJ = j * firstLen;
          for (let k = 0; k < firstLen; k += 1) {
            if (seqCodes[baseI + k] !== seqCodes[baseJ + k]) d += 1;
          }
        }
        histArr[d] = (histArr[d] ?? 0) + 1;
        if (d < minD) minD = d;
        if (d === 0 && zeroDistancePairs.length < 50) {
          const ei = entries[i];
          const ej = entries[j];
          if (ei && ej) zeroDistancePairs.push([ei.name, ej.name]);
        } else if (d === 1 && unitDistancePairs.length < 50) {
          const ei = entries[i];
          const ej = entries[j];
          if (ei && ej) unitDistancePairs.push([ei.name, ej.name]);
        }
        if (checkRc) {
          let dRc = 0;
          if (pi && isPacked[j] === 1) {
            dRc = popcountMismatch2Bit(a0 ^ (rcW0[j] ?? 0));
            if (twoWord) dRc += popcountMismatch2Bit(a1 ^ (rcW1[j] ?? 0));
          } else if (rcCodes) {
            const baseJ = j * firstLen;
            for (let k = 0; k < firstLen; k += 1) {
              if (seqCodes[baseI + k] !== rcCodes[baseJ + k]) dRc += 1;
            }
          }
          if (dRc < minRc) minRc = dRc;
        }
      }
    }
    minDistance = minD;
    if (checkRc) minRcDistance = minRc;
  }

  const distanceHistogram: Record<number, number> = {};
  for (let d = 0; d < histArr.length; d += 1) {
    const c = histArr[d] ?? 0;
    if (c > 0) distanceHistogram[d] = c;
  }

  return {
    evaluatedCount: n,
    truncated: entries.length > maxN,
    equalLength: true,
    minDistance,
    minRcDistance,
    zeroDistancePairs,
    unitDistancePairs,
    distanceHistogram,
  };
}

function nChooseK(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  if (k === 0 || k === n) return 1;
  const m = Math.min(k, n - k);
  let res = 1;
  for (let i = 1; i <= m; i += 1) {
    res = (res * (n - m + i)) / i;
  }
  return res;
}

export function qcbcHammingBound(
  codewordLength: number,
  minHammingDistance: number,
  alphabetSize = 4,
): number {
  if (codewordLength <= 0 || minHammingDistance < 1 || alphabetSize < 2) return 0;
  const t = Math.floor((minHammingDistance - 1) / 2);
  let denom = 0;
  for (let i = 0; i <= t; i += 1) {
    denom += nChooseK(codewordLength, i) * (alphabetSize - 1) ** i;
  }
  if (denom <= 0) return 0;
  return alphabetSize ** codewordLength / denom;
}

export function qcbcBarcodeSpaceVolume(
  minBarcodeLength: number,
  barcodeCount: number,
  minHammingDistance?: number,
): BarcodeVolumeSummary {
  const totalSpace = minBarcodeLength > 0 ? 4 ** minBarcodeLength : 0;
  const hasD = minHammingDistance !== undefined && minHammingDistance >= 1;
  const hammingBound = hasD
    ? qcbcHammingBound(minBarcodeLength, minHammingDistance)
    : null;
  const capacity = hammingBound ?? totalSpace;
  const utilizationFraction = capacity > 0 ? barcodeCount / capacity : 0;
  const exceedsHammingBound =
    hammingBound !== null && hammingBound > 0 && barcodeCount > Math.floor(hammingBound + 1e-9);
  return {
    minBarcodeLength,
    barcodeCount,
    totalSpace,
    hammingBound,
    minHammingDistance: hasD ? minHammingDistance : null,
    utilizationFraction,
    exceedsHammingBound,
  };
}

export function auditBarcodeList(
  input: string | BarcodeEntry[],
  options?: BarcodeAuditOptions,
): BarcodeAuditReport {
  const entries = typeof input === "string" ? parseBarcodeList(input) : input;
  const lengths = entries.map((e) => e.sequence.length).filter((n) => n > 0);
  const minLength = lengths.length > 0 ? Math.min(...lengths) : 0;
  const maxLength = lengths.length > 0 ? Math.max(...lengths) : 0;

  const ambigOpts: { subseqLength?: number; includeReverseComplement?: boolean } = {};
  if (options?.subseqLength !== undefined) ambigOpts.subseqLength = options.subseqLength;
  if (options?.includeReverseComplement !== undefined) {
    ambigOpts.includeReverseComplement = options.includeReverseComplement;
  }
  const { subseqLength, hits: ambiguousSubsequences } = qcbcAmbiguousSubsequences(
    entries,
    ambigOpts,
  );
  const content = qcbcBaseContent(entries);
  const positionalContent = qcbcPositionalContent(entries);
  const homopolymers = qcbcHomopolymers(entries);
  const pdistOpts: { reverseComplement?: boolean; maxPairwiseCount?: number } = {};
  if (options?.includeReverseComplement !== undefined) {
    pdistOpts.reverseComplement = options.includeReverseComplement;
  }
  if (options?.maxPairwiseCount !== undefined) {
    pdistOpts.maxPairwiseCount = options.maxPairwiseCount;
  }
  const pairwiseDistance = qcbcPairwiseDistance(entries, pdistOpts);
  const volume = qcbcBarcodeSpaceVolume(
    minLength,
    entries.length,
    options?.claimedMinHammingDistance,
  );

  const diagnostics: GenomicsDiagnostic[] = [];
  const homopolymerWarn = options?.homopolymerWarnLength ?? 5;
  const homopolymerErr = options?.homopolymerErrorLength ?? 6;
  const minPosEntropy = options?.minPositionalEntropy ?? 0.2;

  for (const entry of entries) {
    if (!STRICT_ACGT_RE.test(entry.sequence)) {
      const isAmbiguousN = ACGTN_RE.test(entry.sequence);
      diagnostics.push({
        source: "qcbc",
        severity: isAmbiguousN ? "warning" : "error",
        checkType: "qcbc_invalid_nucleotide",
        target: entry.name,
        message: isAmbiguousN
          ? `Barcode '${entry.name}' contains degenerate 'N' base(s) (${entry.sequence})`
          : `Barcode '${entry.name}' contains non-DNA characters (${entry.sequence})`,
        details: { line: entry.line },
      });
    }
  }

  const seenSeqs = new Map<string, string[]>();
  for (const entry of entries) {
    const list = seenSeqs.get(entry.sequence);
    if (list) list.push(entry.name);
    else seenSeqs.set(entry.sequence, [entry.name]);
  }
  for (const [seq, names] of seenSeqs.entries()) {
    if (names.length > 1) {
      diagnostics.push({
        source: "qcbc",
        severity: "error",
        checkType: "qcbc_duplicate_barcode",
        target: names.join(", "),
        message: `Exact duplicate barcode sequence '${seq}' shared by ${names.length} entries (${names.slice(0, 5).join(", ")})`,
        details: { count: names.length, length: seq.length },
      });
    }
  }

  if (ambiguousSubsequences.length > 0) {
    const sampleHits = ambiguousSubsequences
      .slice(0, 5)
      .map((h) => `${h.kmer} (${h.barcodes.join("/")})`)
      .join("; ");
    diagnostics.push({
      source: "qcbc",
      severity: "warning",
      checkType: "qcbc_ambiguous_subsequence",
      target: `k=${subseqLength}`,
      message: `${ambiguousSubsequences.length} shared ${subseqLength}-mer subsequence(s) collide across distinct barcodes: ${sampleHits}`,
      details: {
        subseqLength,
        collisionCount: ambiguousSubsequences.length,
      },
    });
  }

  if (pairwiseDistance.unitDistancePairs.length > 0) {
    const samplePairs = pairwiseDistance.unitDistancePairs
      .slice(0, 5)
      .map(([a, b]) => `${a}/${b}`)
      .join(", ");
    diagnostics.push({
      source: "qcbc",
      severity: "warning",
      checkType: "qcbc_low_hamming_distance",
      target: "pairwise_distance",
      message: `${pairwiseDistance.unitDistancePairs.length} barcode pair(s) have Hamming distance 1 (single-base sequencing error causes misassignment): ${samplePairs}`,
      details: {
        minDistance: pairwiseDistance.minDistance ?? 1,
        unitDistancePairCount: pairwiseDistance.unitDistancePairs.length,
      },
    });
  }

  for (const row of homopolymers) {
    if (row.maxRunLength >= homopolymerWarn) {
      diagnostics.push({
        source: "qcbc",
        severity: row.maxRunLength >= homopolymerErr ? "error" : "warning",
        checkType: "qcbc_homopolymer_run",
        target: row.name,
        message: `Barcode '${row.name}' (${row.sequence}) contains a homopolymer run of length ${row.maxRunLength}`,
        details: { maxRunLength: row.maxRunLength },
      });
    }
  }

  for (const row of content) {
    if (row.length >= 8 && (row.gcFraction < 0.15 || row.gcFraction > 0.85)) {
      diagnostics.push({
        source: "qcbc",
        severity: "warning",
        checkType: "qcbc_extreme_gc_content",
        target: row.name,
        message: `Barcode '${row.name}' (${row.sequence}) has extreme GC content (${(row.gcFraction * 100).toFixed(1)}%)`,
        details: { gcPercent: Number((row.gcFraction * 100).toFixed(1)), length: row.length },
      });
    }
  }

  if (entries.length >= 8) {
    const lowEntropyPositions = positionalContent.filter(
      (p) => p.total >= 8 && p.normalizedEntropy < minPosEntropy,
    );
    if (lowEntropyPositions.length > 0) {
      const posList = lowEntropyPositions.map((p) => p.position).join(", ");
      diagnostics.push({
        source: "qcbc",
        severity: "warning",
        checkType: "qcbc_low_entropy_position",
        target: `positions[${posList}]`,
        message: `${lowEntropyPositions.length} barcode position(s) (${posList}) have near-zero base diversity (normalized entropy < ${minPosEntropy}), risking Illumina phasing failure`,
        details: { count: lowEntropyPositions.length },
      });
    }
  }

  if (volume.exceedsHammingBound && volume.hammingBound !== null && volume.minHammingDistance !== null) {
    diagnostics.push({
      source: "qcbc",
      severity: "error",
      checkType: "qcbc_hamming_bound_exceeded",
      target: "barcode_space",
      message: `${entries.length} barcodes of length ${minLength} exceed the sphere-packing Hamming bound (${Math.floor(volume.hammingBound)}) for claimed minimum Hamming distance ${volume.minHammingDistance}`,
      details: {
        barcodeCount: entries.length,
        minBarcodeLength: minLength,
        claimedMinHammingDistance: volume.minHammingDistance,
        hammingBound: Math.floor(volume.hammingBound),
      },
    });
  }

  return {
    entries,
    minLength,
    maxLength,
    subseqLength,
    ambiguousSubsequences,
    content,
    positionalContent,
    homopolymers,
    pairwiseDistance,
    volume,
    diagnostics,
  };
}

export interface SeqspecFile {
  file_id?: string;
  filename?: string;
  filetype?: string;
  filesize?: number;
  url?: string;
  urltype?: string;
  md5?: string;
}

export interface SeqspecOnlist extends SeqspecFile {
  location?: string;
}

export interface SeqspecRegion {
  region_id: string;
  region_type?: string;
  name?: string;
  sequence_type?: string;
  sequence?: string;
  min_len?: number;
  max_len?: number;
  onlist?: SeqspecOnlist | null;
  regions?: SeqspecRegion[] | null;
}

export interface SeqspecRead {
  read_id: string;
  name?: string;
  modality: string;
  primer_id: string;
  min_len: number;
  max_len: number;
  strand: string;
  files?: SeqspecFile[];
}

export interface SeqspecAssay {
  seqspec_version?: string;
  assay_id?: string;
  name?: string;
  doi?: string;
  date?: string;
  description?: string;
  modalities?: string[];
  lib_struct?: string;
  library_protocol?: unknown;
  library_kit?: unknown;
  sequence_protocol?: unknown;
  sequence_kit?: unknown;
  sequence_spec?: SeqspecRead[];
  library_spec?: SeqspecRegion[];
}

export interface SeqspecCheckOptions {
  filter?: "igvf" | "igvf_onlist_skip" | "structural";
}

export interface SeqspecCheckReport {
  assayId: string;
  version: string;
  modalities: string[];
  readCount: number;
  leafRegionCount: number;
  valid: boolean;
  errorCount: number;
  warningCount: number;
  diagnostics: GenomicsDiagnostic[];
}

const SEMVER_RE =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/;
const SEQSPEC_DATE_RE =
  /^(0?[1-9]|[12][0-9]|3[01])\s(January|February|March|April|May|June|July|August|September|October|November|December)\s(19|20)\d\d$/;
const SEQSPEC_IUPAC_RE = /^[ACGTRYMKSWHBVDNX]*$/;
const MD5_RE = /^[a-f0-9]{32}$/;
const VALID_MODALITIES = new Set(["dna", "rna", "tag", "protein", "atac", "crispr"]);
const VALID_SEQUENCE_TYPES = new Set(["fixed", "random", "onlist", "joined"]);
const VALID_STRANDS = new Set(["pos", "neg"]);
const VALID_URLTYPES = new Set(["local", "ftp", "http", "https"]);

const SEQSPEC_STRUCTURAL_CHECKS = new Set([
  "check_unique_modalities",
  "check_region_ids_modalities",
  "check_unique_read_ids",
  "check_unique_read_primer_strand_pairs",
  "check_unique_region_ids",
  "check_read_modalities",
  "check_primer_ids_in_region_ids",
  "check_sequence_types",
  "check_region_lengths",
  "check_sequence_lengths",
  "check_read_file_count",
  "check_region_against_subregion_length",
  "check_region_against_subregion_sequence",
  "check_read_length_against_library",
  "check_overlapping_read_regions",
]);

const IGVF_SCHEMA_TARGETS = new Set([
  "'lib_struct'",
  "'library_protocol'",
  "'library_kit'",
  "'sequence_protocol'",
  "'sequence_kit'",
  "'md5'",
]);

interface YamlLine {
  indent: number;
  text: string;
}

function stripYamlInlineComment(raw: string): string {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch === "'" && !inDouble) {
      if (inSingle && raw[i + 1] === "'") {
        i += 1;
        continue;
      }
      inSingle = !inSingle;
    } else if (ch === '"' && !inSingle) {
      if (ch === '"' && raw[i - 1] !== "\\") inDouble = !inDouble;
    } else if (ch === "#" && !inSingle && !inDouble) {
      if (i === 0 || raw[i - 1] === " " || raw[i - 1] === "\t") {
        return raw.slice(0, i).trimEnd();
      }
    }
  }
  return raw.trimEnd();
}

function parseYamlScalar(raw: string): unknown {
  const cleaned = raw.replace(/^![A-Za-z_][A-Za-z0-9_]*\s*/, "").trim();
  if (cleaned === "" || cleaned === "null" || cleaned === "Null" || cleaned === "NULL" || cleaned === "~") {
    return null;
  }
  if (cleaned === "true" || cleaned === "True" || cleaned === "TRUE") return true;
  if (cleaned === "false" || cleaned === "False" || cleaned === "FALSE") return false;
  if (cleaned === "[]") return [];
  if (cleaned === "{}") return {};
  if (cleaned.startsWith("[") && cleaned.endsWith("]")) {
    const inner = cleaned.slice(1, -1).trim();
    if (!inner) return [];
    return inner.split(",").map((part) => parseYamlScalar(part.trim()));
  }
  if (cleaned.startsWith('"') && cleaned.endsWith('"') && cleaned.length >= 2) {
    try {
      return JSON.parse(cleaned) as string;
    } catch {
      return cleaned.slice(1, -1);
    }
  }
  if (cleaned.startsWith("'") && cleaned.endsWith("'") && cleaned.length >= 2) {
    return cleaned.slice(1, -1).replace(/''/g, "'");
  }
  if (/^-?\d+$/.test(cleaned)) {
    const n = Number(cleaned);
    if (Number.isSafeInteger(n)) return n;
  }
  if (/^-?\d+\.\d+$/.test(cleaned)) {
    const n = Number(cleaned);
    if (Number.isFinite(n)) return n;
  }
  return cleaned;
}

function splitYamlKeyValue(text: string): { key: string; rest: string } | null {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle && text[i - 1] !== "\\") inDouble = !inDouble;
    else if (ch === ":" && !inSingle && !inDouble) {
      const next = text[i + 1];
      if (next === undefined || next === " " || next === "\t") {
        const keyRaw = text.slice(0, i).trim();
        const key =
          (keyRaw.startsWith('"') && keyRaw.endsWith('"')) ||
          (keyRaw.startsWith("'") && keyRaw.endsWith("'"))
            ? keyRaw.slice(1, -1)
            : keyRaw;
        return { key, rest: text.slice(i + 1).trim() };
      }
    }
  }
  return null;
}

function parseYamlBlock(lines: YamlLine[], startIdx: number, minIndent: number): [unknown, number] {
  if (startIdx >= lines.length) return [null, startIdx];
  const first = lines[startIdx];
  if (!first || first.indent < minIndent) return [null, startIdx];

  const baseIndent = first.indent;
  if (first.text === "-" || first.text.startsWith("- ")) {
    const arr: unknown[] = [];
    let i = startIdx;
    while (i < lines.length) {
      const cur = lines[i];
      if (!cur || cur.indent < baseIndent) break;
      if (cur.indent > baseIndent) break;
      if (!(cur.text === "-" || cur.text.startsWith("- "))) break;

      const afterDash = cur.text === "-" ? "" : cur.text.slice(2).trim();
      const cleanedDash = afterDash.replace(/^![A-Za-z_][A-Za-z0-9_]*\s*/, "");
      i += 1;

      if (!cleanedDash) {
        const [val, nextI] = parseYamlBlock(lines, i, baseIndent + 1);
        arr.push(val);
        i = nextI;
      } else {
        const kv = splitYamlKeyValue(cleanedDash);
        if (kv) {
          const obj: Record<string, unknown> = {};
          const itemIndent = baseIndent + 2;
          const [firstVal, afterFirst] = parseYamlKeyVal(kv.rest, lines, i, itemIndent);
          obj[kv.key] = firstVal;
          i = afterFirst;
          while (i < lines.length) {
            const sub = lines[i];
            if (!sub || sub.indent < itemIndent) break;
            if (sub.indent === baseIndent && (sub.text === "-" || sub.text.startsWith("- "))) {
              break;
            }
            const subKv = splitYamlKeyValue(sub.text);
            if (!subKv) break;
            i += 1;
            const [subVal, nextI] = parseYamlKeyVal(subKv.rest, lines, i, sub.indent + 1);
            obj[subKv.key] = subVal;
            i = nextI;
          }
          arr.push(obj);
        } else {
          arr.push(parseYamlScalar(cleanedDash));
        }
      }
    }
    return [arr, i];
  }

  const obj: Record<string, unknown> = {};
  let i = startIdx;
  while (i < lines.length) {
    const cur = lines[i];
    if (!cur || cur.indent < baseIndent) break;
    if (cur.indent > baseIndent) break;
    const kv = splitYamlKeyValue(cur.text);
    if (!kv) break;
    i += 1;
    const [val, nextI] = parseYamlKeyVal(kv.rest, lines, i, baseIndent + 1);
    obj[kv.key] = val;
    i = nextI;
  }
  return [obj, i];
}

function parseYamlKeyVal(
  rest: string,
  lines: YamlLine[],
  nextIdx: number,
  childMinIndent: number,
): [unknown, number] {
  const cleaned = rest.replace(/^![A-Za-z_][A-Za-z0-9_]*\s*/, "").trim();
  if (cleaned === "|" || cleaned === "|-" || cleaned === ">" || cleaned === ">-") {
    const folded = cleaned.startsWith(">");
    const parts: string[] = [];
    let i = nextIdx;
    let blockIndent = -1;
    while (i < lines.length) {
      const ln = lines[i];
      if (!ln || ln.indent < childMinIndent) break;
      if (blockIndent < 0) blockIndent = ln.indent;
      parts.push(ln.text);
      i += 1;
    }
    return [parts.join(folded ? " " : "\n"), i];
  }

  if (cleaned === "") {
    const nxt = lines[nextIdx];
    if (nxt && nxt.indent >= childMinIndent) {
      return parseYamlBlock(lines, nextIdx, childMinIndent);
    }
    if (nxt && nxt.indent === childMinIndent - 1 && (nxt.text === "-" || nxt.text.startsWith("- "))) {
      return parseYamlBlock(lines, nextIdx, nxt.indent);
    }
    return [null, nextIdx];
  }

  const isDoubleStart = cleaned.startsWith('"') && !cleaned.endsWith('"');
  const isSingleStart = cleaned.startsWith("'") && !cleaned.endsWith("'");
  if (isDoubleStart || isSingleStart) {
    let combined = cleaned;
    let i = nextIdx;
    while (i < lines.length) {
      const ln = lines[i];
      if (!ln || ln.indent < childMinIndent) break;
      combined = combined.endsWith("\\")
        ? combined.slice(0, -1) + ln.text
        : `${combined} ${ln.text}`;
      i += 1;
      if ((isDoubleStart && ln.text.endsWith('"')) || (isSingleStart && ln.text.endsWith("'"))) {
        break;
      }
    }
    return [parseYamlScalar(combined), i];
  }

  const parsed = parseYamlScalar(cleaned);
  if (typeof parsed === "string" && !cleaned.startsWith('"') && !cleaned.startsWith("'")) {
    let combined = parsed;
    let i = nextIdx;
    while (i < lines.length) {
      const ln = lines[i];
      if (!ln || ln.indent < childMinIndent) break;
      if (ln.text.startsWith("- ") || splitYamlKeyValue(ln.text) !== null) break;
      combined = `${combined} ${ln.text}`;
      i += 1;
    }
    return [combined, i];
  }
  return [parsed, nextIdx];
}

export function parseSeqspecText(rawText: string): SeqspecAssay {
  const trimmed = rawText.trim();
  if (trimmed.startsWith("{")) {
    return JSON.parse(trimmed) as SeqspecAssay;
  }

  const yamlLines: YamlLine[] = [];
  for (const rawLine of rawText.split(/\r?\n/)) {
    const noComment = stripYamlInlineComment(rawLine);
    if (!noComment.trim()) continue;
    if (noComment.trim() === "---" || noComment.trim() === "...") continue;
    let indent = 0;
    while (indent < noComment.length && noComment[indent] === " ") indent += 1;
    const text = noComment.slice(indent).replace(/^![A-Za-z_][A-Za-z0-9_]*\s*/, "").trim();
    if (!text) continue;
    yamlLines.push({ indent, text });
  }

  const [parsed] = parseYamlBlock(yamlLines, 0, 0);
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
    return parsed as SeqspecAssay;
  }
  return {};
}

function getRegionLeaves(region: SeqspecRegion): SeqspecRegion[] {
  const children = region.regions ?? [];
  if (children.length === 0) return [region];
  const leaves: SeqspecRegion[] = [];
  for (const child of children) {
    for (const leaf of getRegionLeaves(child)) leaves.push(leaf);
  }
  return leaves;
}

function getLeavesWithRegionId(region: SeqspecRegion, targetRegionId: string): SeqspecRegion[] {
  if (region.region_id === targetRegionId) return [region];
  const children = region.regions ?? [];
  if (children.length === 0) return [region];
  const leaves: SeqspecRegion[] = [];
  for (const child of children) {
    for (const leaf of getLeavesWithRegionId(child, targetRegionId)) leaves.push(leaf);
  }
  return leaves;
}

interface ProjectedRegion {
  region_id: string;
  start: number;
  stop: number;
}

function projectRegionsAndIntersect(
  regions: SeqspecRegion[],
  readStart: number,
  readStop: number,
): ProjectedRegion[] {
  const projected: ProjectedRegion[] = [];
  let prev = 0;
  for (const r of regions) {
    const maxLen = typeof r.max_len === "number" ? r.max_len : 0;
    const nxt = prev + maxLen;
    if (readStart < nxt && readStop > prev) {
      projected.push({
        region_id: r.region_id,
        start: Math.max(prev, readStart),
        stop: Math.min(nxt, readStop),
      });
    }
    prev = nxt;
  }
  return projected;
}

function collectOnlistRegions(region: SeqspecRegion, out: SeqspecRegion[]): void {
  if (region.onlist) out.push(region);
  for (const child of region.regions ?? []) {
    collectOnlistRegions(child, out);
  }
}

export function checkSeqspec(
  input: SeqspecAssay | string,
  options?: SeqspecCheckOptions,
): SeqspecCheckReport {
  const spec: SeqspecAssay = typeof input === "string" ? parseSeqspecText(input) : input;
  const diagnostics: GenomicsDiagnostic[] = [];

  const pushDiag = (
    severity: GenomicsSeverity,
    checkType: string,
    target: string,
    message: string,
  ): void => {
    diagnostics.push({
      source: "seqspec",
      severity,
      checkType,
      target,
      message,
    });
  };

  const modalities = Array.isArray(spec.modalities) ? spec.modalities : [];
  const reads = Array.isArray(spec.sequence_spec) ? spec.sequence_spec : [];
  const libSpecs = Array.isArray(spec.library_spec) ? spec.library_spec : [];
  const libByModality = new Map<string, SeqspecRegion>();
  for (const root of libSpecs) {
    if (root && typeof root.region_id === "string") {
      libByModality.set(root.region_id, root);
    }
  }

  if (typeof spec.seqspec_version !== "string" || !SEMVER_RE.test(spec.seqspec_version)) {
    pushDiag(
      "error",
      "check_schema",
      "'seqspec_version'",
      `seqspec_version '${String(spec.seqspec_version ?? "")}' does not match semantic version pattern`,
    );
  }
  if (typeof spec.assay_id !== "string") {
    pushDiag("error", "check_schema", "'assay_id'", "assay_id must be a string");
  }
  if (typeof spec.name !== "string") {
    pushDiag("error", "check_schema", "'name'", "name must be a string");
  }
  if (typeof spec.doi !== "string") {
    pushDiag("error", "check_schema", "'doi'", "doi must be a string");
  }
  if (typeof spec.date !== "string" || !SEQSPEC_DATE_RE.test(spec.date)) {
    pushDiag(
      "error",
      "check_schema",
      "'date'",
      `date '${String(spec.date ?? "")}' does not match 'DD Month YYYY' pattern`,
    );
  }
  if (typeof spec.description !== "string") {
    pushDiag("error", "check_schema", "'description'", "description must be a string");
  }
  if (!Array.isArray(spec.modalities) || spec.modalities.length === 0) {
    pushDiag("error", "check_schema", "'modalities'", "modalities must be a non-empty array");
  } else {
    for (const m of spec.modalities) {
      if (typeof m !== "string" || !VALID_MODALITIES.has(m)) {
        pushDiag(
          "error",
          "check_schema",
          "'modalities'",
          `modality '${String(m)}' is not in allowed enum [dna, rna, tag, protein, atac, crispr]`,
        );
      }
    }
  }
  const requiredOptionalMeta: Array<[keyof SeqspecAssay, string]> = [
    ["lib_struct", "'lib_struct'"],
    ["library_protocol", "'library_protocol'"],
    ["library_kit", "'library_kit'"],
    ["sequence_protocol", "'sequence_protocol'"],
    ["sequence_kit", "'sequence_kit'"],
  ];
  for (const [field, label] of requiredOptionalMeta) {
    const val = spec[field];
    if (val === undefined || val === null) {
      pushDiag("error", "check_schema", label, `Missing required field ${label}`);
    } else if (Array.isArray(val) && val.length === 0 && field !== "lib_struct") {
      pushDiag("error", "check_schema", label, `${label} array must have minItems >= 1`);
    }
  }

  for (const read of reads) {
    if (typeof read.strand !== "string" || !VALID_STRANDS.has(read.strand)) {
      pushDiag(
        "error",
        "check_schema",
        "'strand'",
        `Read '${read.read_id}' strand '${String(read.strand)}' must be 'pos' or 'neg'`,
      );
    }
    if (typeof read.min_len !== "number" || read.min_len < 0) {
      pushDiag(
        "error",
        "check_schema",
        "'min_len'",
        `Read '${read.read_id}' min_len must be >= 0`,
      );
    }
    if (typeof read.max_len !== "number" || read.max_len <= 0) {
      pushDiag(
        "error",
        "check_schema",
        "'max_len'",
        `Read '${read.read_id}' max_len must be > 0`,
      );
    }
    for (const f of read.files ?? []) {
      if (f.urltype !== undefined && !VALID_URLTYPES.has(f.urltype)) {
        pushDiag(
          "error",
          "check_schema",
          "'urltype'",
          `File '${f.filename ?? f.file_id ?? ""}' has invalid urltype '${f.urltype}'`,
        );
      }
      if (typeof f.md5 === "string" && f.md5.length > 0 && !MD5_RE.test(f.md5)) {
        pushDiag(
          "error",
          "check_schema",
          "'md5'",
          `File '${f.filename ?? f.file_id ?? ""}' md5 '${f.md5}' does not match 32-char lowercase hex`,
        );
      }
    }
  }

  const checkRegionSchema = (rgn: SeqspecRegion): void => {
    if (typeof rgn.sequence_type !== "string" || !VALID_SEQUENCE_TYPES.has(rgn.sequence_type)) {
      pushDiag(
        "error",
        "check_schema",
        "'sequence_type'",
        `Region '${rgn.region_id}' sequence_type '${String(rgn.sequence_type ?? "")}' is invalid`,
      );
    }
    const seq = rgn.sequence ?? "";
    if (!SEQSPEC_IUPAC_RE.test(seq)) {
      pushDiag(
        "error",
        "check_schema",
        "'sequence'",
        `Region '${rgn.region_id}' sequence contains invalid non-IUPAC characters`,
      );
    }
    if (rgn.onlist && typeof rgn.onlist.md5 === "string" && rgn.onlist.md5.length > 0 && !MD5_RE.test(rgn.onlist.md5)) {
      pushDiag(
        "error",
        "check_schema",
        "'md5'",
        `Onlist '${rgn.onlist.filename ?? rgn.region_id}' md5 '${rgn.onlist.md5}' does not match 32-char lowercase hex`,
      );
    }
    for (const child of rgn.regions ?? []) checkRegionSchema(child);
  };
  for (const root of libSpecs) checkRegionSchema(root);

  if (new Set(modalities).size !== modalities.length) {
    pushDiag(
      "error",
      "check_unique_modalities",
      "modalities",
      `modalities [${modalities.join(", ")}] are not unique`,
    );
  }

  const modalitySet = new Set(modalities);
  for (const r of libSpecs) {
    if (!modalitySet.has(r.region_id)) {
      pushDiag(
        "error",
        "check_region_ids_modalities",
        "region",
        `region_id '${r.region_id}' of the first level of the spec does not correspond to a modality [${modalities.join(", ")}]`,
      );
    }
  }

  for (const m of modalities) {
    const root = libByModality.get(m);
    if (!root) continue;
    const onlistRegions: SeqspecRegion[] = [];
    collectOnlistRegions(root, onlistRegions);
    for (const rgn of onlistRegions) {
      const ol = rgn.onlist;
      if (ol && ol.urltype === "local" && (!ol.url || ol.url.trim() === "")) {
        pushDiag(
          "error",
          "check_onlist_files_exist",
          "onlist",
          `local onlist '${ol.filename ?? rgn.region_id}' has empty url`,
        );
      }
    }
  }
  for (const read of reads) {
    for (const f of read.files ?? []) {
      if (f.urltype === "local" && (!f.url || f.url.trim() === "")) {
        pushDiag(
          "error",
          "check_read_files_exist",
          "file",
          `local file '${f.filename ?? f.file_id ?? read.read_id}' has empty url`,
        );
      }
    }
  }

  const seenReadIds = new Set<string>();
  for (const read of reads) {
    if (seenReadIds.has(read.read_id)) {
      pushDiag(
        "error",
        "check_unique_read_ids",
        "read",
        `read_id '${read.read_id}' is not unique across all reads`,
      );
    } else {
      seenReadIds.add(read.read_id);
    }
  }

  const seenPrimerStrand = new Set<string>();
  for (const read of reads) {
    const key = `${read.primer_id}\u0000${read.strand}`;
    if (seenPrimerStrand.has(key)) {
      pushDiag(
        "error",
        "check_unique_read_primer_strand_pairs",
        "read",
        `primer_id '${read.primer_id}' and strand '${read.strand}' tuple is not unique across all reads`,
      );
    } else {
      seenPrimerStrand.add(key);
    }
  }

  const leafRegionIds = new Set<string>();
  let totalLeafCount = 0;
  for (const m of modalities) {
    const root = libByModality.get(m);
    if (!root) continue;
    for (const leaf of getRegionLeaves(root)) {
      totalLeafCount += 1;
      if (leafRegionIds.has(leaf.region_id)) {
        pushDiag(
          "error",
          "check_unique_region_ids",
          "region",
          `region_id '${leaf.region_id}' is not unique across all regions`,
        );
      } else {
        leafRegionIds.add(leaf.region_id);
      }
    }
  }

  for (const read of reads) {
    if (!modalitySet.has(read.modality)) {
      pushDiag(
        "error",
        "check_read_modalities",
        "read",
        `read '${read.read_id}' modality '${read.modality}' does not exist in the modalities`,
      );
    }
  }

  const allRegionIds = new Set<string>(leafRegionIds);
  const collectAllIds = (rgn: SeqspecRegion): void => {
    allRegionIds.add(rgn.region_id);
    for (const child of rgn.regions ?? []) collectAllIds(child);
  };
  for (const root of libSpecs) collectAllIds(root);

  for (const read of reads) {
    if (!allRegionIds.has(read.primer_id)) {
      pushDiag(
        "error",
        "check_primer_ids_in_region_ids",
        "read",
        `'${read.read_id}' primer_id '${read.primer_id}' does not exist in the library_spec`,
      );
    }
  }

  const checkRegionRecursive = (rgn: SeqspecRegion): void => {
    const children = rgn.regions ?? [];
    const hasChildren = children.length > 0;
    const seq = rgn.sequence ?? "";
    const minLen = rgn.min_len ?? 0;
    const maxLen = rgn.max_len ?? 0;

    if (rgn.sequence_type === "fixed" && hasChildren) {
      pushDiag(
        "error",
        "check_sequence_types",
        "region",
        `'${rgn.region_id}' sequence_type is 'fixed' and contains subregions`,
      );
    }
    if (rgn.sequence_type === "joined" && !hasChildren) {
      pushDiag(
        "error",
        "check_sequence_types",
        "region",
        `'${rgn.region_id}' sequence_type is 'joined' and does not contain subregions`,
      );
    }
    if (rgn.sequence_type === "random" && hasChildren) {
      pushDiag(
        "error",
        "check_sequence_types",
        "region",
        `'${rgn.region_id}' sequence_type is 'random' and contains subregions`,
      );
    }
    if (
      rgn.sequence_type === "random" &&
      (seq.length === 0 || !/^X+$/.test(seq) || seq.length < minLen || seq.length > maxLen)
    ) {
      pushDiag(
        "error",
        "check_sequence_types",
        "region",
        `'${rgn.region_id}' sequence_type is 'random' and sequence is not all X's within (${minLen}, ${maxLen})`,
      );
    }
    if (rgn.sequence_type === "onlist" && !rgn.onlist) {
      pushDiag(
        "error",
        "check_sequence_types",
        "region",
        `'${rgn.region_id}' sequence_type is 'onlist' and does not have an onlist object`,
      );
    }

    if (maxLen < minLen) {
      pushDiag(
        "error",
        "check_region_lengths",
        "region",
        `'${rgn.region_id}' max_len (${maxLen}) is less than min_len (${minLen})`,
      );
    }

    if (seq.length > 0 && (seq.length < minLen || seq.length > maxLen)) {
      pushDiag(
        "error",
        "check_sequence_lengths",
        "region",
        `'${rgn.region_id}' sequence length ${seq.length} outside expected range (${minLen}, ${maxLen})`,
      );
    }

    if (hasChildren) {
      let minSum = 0;
      let maxSum = 0;
      let concatSeq = "";
      for (const sub of children) {
        minSum += sub.min_len ?? 0;
        maxSum += sub.max_len ?? 0;
        concatSeq += sub.sequence ?? "";
      }
      if (minLen !== minSum || maxLen !== maxSum) {
        pushDiag(
          "error",
          "check_region_against_subregion_length",
          "region",
          `Region '${rgn.region_id}' min_len/max_len (${minLen}, ${maxLen}) does not match sum of subregions (${minSum}, ${maxSum})`,
        );
      }
      if (seq !== concatSeq) {
        pushDiag(
          "error",
          "check_region_against_subregion_sequence",
          "region",
          `Region '${rgn.region_id}' sequence does not match concatenation of subregions`,
        );
      }
      for (const sub of children) checkRegionRecursive(sub);
    }
  };

  for (const m of modalities) {
    const root = libByModality.get(m);
    if (root) checkRegionRecursive(root);
  }

  if (reads.length > 0) {
    const fileCounts = new Set(reads.map((r) => (r.files ?? []).length));
    if (fileCounts.size !== 1) {
      pushDiag(
        "error",
        "check_read_file_count",
        "read",
        "Reads must have the same number of files",
      );
    }
  }

  for (const read of reads) {
    const root = libByModality.get(read.modality);
    if (!root) continue;
    const leaves = getLeavesWithRegionId(root, read.primer_id);
    const pidx = leaves.findIndex((leaf) => leaf.region_id === read.primer_id);
    if (pidx < 0) {
      pushDiag(
        "error",
        "check_read_length_against_library",
        "read",
        `'${read.read_id}' primer_id '${read.primer_id}' not found in library leaves for modality '${read.modality}'`,
      );
      continue;
    }
    const elements = read.strand === "pos" ? leaves.slice(pidx + 1) : leaves.slice(0, pidx);
    let sumMax = 0;
    for (const el of elements) sumMax += el.max_len ?? 0;
    if (read.max_len > sumMax) {
      pushDiag(
        "error",
        "check_read_length_against_library",
        "read",
        `'${read.read_id}' max read length (max_len=${read.max_len}) is greater than sequence-able range (max_sum=${sumMax}) for library elements ${read.strand === "pos" ? "after" : "before"} primer '${read.primer_id}'`,
      );
    }
  }

  for (const m of modalities) {
    const root = libByModality.get(m);
    if (!root) continue;
    const modReads = reads.filter((r) => r.modality === m);
    const projectedReads: Array<{ read: SeqspecRead; regions: ProjectedRegion[] }> = [];

    for (const read of modReads) {
      const leaves = getLeavesWithRegionId(root, read.primer_id);
      const pidx = leaves.findIndex((leaf) => leaf.region_id === read.primer_id);
      if (pidx < 0) continue;
      const ordered =
        read.strand === "neg"
          ? leaves.slice(0, pidx).toReversed()
          : leaves.slice(pidx + 1);
      projectedReads.push({
        read,
        regions: projectRegionsAndIntersect(ordered, 0, read.max_len),
      });
    }

    for (let i = 0; i < projectedReads.length; i += 1) {
      const left = projectedReads[i];
      if (!left) continue;
      for (let j = i + 1; j < projectedReads.length; j += 1) {
        const right = projectedReads[j];
        if (!right) continue;
        const rightIds = new Set(right.regions.map((r) => r.region_id));
        const shared: string[] = [];
        const seen = new Set<string>();
        for (const r of left.regions) {
          if (rightIds.has(r.region_id) && !seen.has(r.region_id)) {
            shared.push(r.region_id);
            seen.add(r.region_id);
          }
        }
        if (shared.length > 0) {
          const regionList = shared.map((id) => `'${id}'`).join(", ");
          pushDiag(
            "warning",
            "check_overlapping_read_regions",
            "read",
            `reads '${left.read.read_id}' and '${right.read.read_id}' in modality '${m}' both cover region(s) ${regionList}. Downstream tools may require explicit overlap handling such as \`seqspec index --no-overlap\``,
          );
        }
      }
    }
  }

  let filtered = diagnostics;
  if (options?.filter === "structural") {
    filtered = diagnostics.filter((d) => !SEQSPEC_STRUCTURAL_CHECKS.has(d.checkType));
  } else if (options?.filter === "igvf" || options?.filter === "igvf_onlist_skip") {
    const skipOnlist = options.filter === "igvf_onlist_skip";
    filtered = diagnostics.filter((d) => {
      if (d.checkType === "check_schema" && IGVF_SCHEMA_TARGETS.has(d.target)) return false;
      if (skipOnlist && d.checkType === "check_onlist_files_exist" && d.target === "onlist") {
        return false;
      }
      return true;
    });
  }

  let errorCount = 0;
  let warningCount = 0;
  for (const d of filtered) {
    if (d.severity === "error") errorCount += 1;
    else if (d.severity === "warning") warningCount += 1;
  }

  return {
    assayId: spec.assay_id ?? "",
    version: spec.seqspec_version ?? "",
    modalities,
    readCount: reads.length,
    leafRegionCount: totalLeafCount,
    valid: errorCount === 0,
    errorCount,
    warningCount,
    diagnostics: filtered,
  };
}

export type GenomicsRepository =
  | "SRA"
  | "ENA"
  | "DDBJ"
  | "GSA"
  | "GEO"
  | "ENCODE"
  | "BioProject"
  | "BioSample"
  | "ArrayExpress"
  | "DOI"
  | "UNKNOWN";

export type GenomicsAccessionLevel =
  | "run"
  | "experiment"
  | "study"
  | "sample"
  | "series"
  | "platform"
  | "bioproject"
  | "biosample"
  | "encode_experiment"
  | "encode_biosample"
  | "encode_donor"
  | "doi"
  | "unknown";

export interface ValidatedAccession {
  accession: string;
  prefix: string;
  repository: GenomicsRepository;
  level: GenomicsAccessionLevel;
  valid: boolean;
  reason?: string;
  metadataUrl?: string;
  webUrl?: string;
}

export interface ExpandedAccessionRange {
  raw: string;
  prefix: string;
  start: string;
  end: string;
  count: number;
  valid: boolean;
  inverted: boolean;
  prefixMismatch: boolean;
  truncated: boolean;
  accessions: string[];
  reason?: string;
}

export interface ParsedSequencingUrl {
  url: string;
  filetype: "bam" | "fastq" | "sra";
  filenumber: number;
}

export interface AccessionAuditReport {
  validAccessions: ValidatedAccession[];
  ranges: ExpandedAccessionRange[];
  diagnostics: GenomicsDiagnostic[];
}

interface AccessionPrefixSpec {
  prefix: string;
  repository: GenomicsRepository;
  level: GenomicsAccessionLevel;
  pattern: RegExp;
  metadataUrl: (acc: string) => string;
  webUrl: (acc: string) => string;
}

const DOI_RE = /^10\.\d{4,9}\/[-._;()/:A-Z0-9]+$/i;

const ENA_XML_URL = (acc: string): string =>
  `https://www.ebi.ac.uk/ena/browser/api/xml/${acc}`;
const ENA_WEB_URL = (acc: string): string =>
  `https://www.ebi.ac.uk/ena/browser/view/${acc}`;
const NCBI_GEO_SEARCH_URL = (acc: string): string =>
  `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=gds&term=${acc}%5BGEO%20Accession%5D&retmax=1&retmode=json`;
const NCBI_GEO_WEB_URL = (acc: string): string =>
  `https://www.ncbi.nlm.nih.gov/geo/query/acc.cgi?acc=${acc}`;
const ENCODE_JSON_URL = (acc: string): string =>
  `https://www.encodeproject.org/${acc}/?format=json`;
const ENCODE_WEB_URL = (acc: string): string =>
  `https://www.encodeproject.org/${acc}/`;
const NCBI_BIOPROJECT_API = (acc: string): string =>
  `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=bioproject&term=${acc}&retmode=json`;
const NCBI_BIOPROJECT_WEB = (acc: string): string =>
  `https://www.ncbi.nlm.nih.gov/bioproject/${acc}`;
const NCBI_BIOSAMPLE_WEB = (acc: string): string =>
  `https://www.ncbi.nlm.nih.gov/biosample/${acc}`;

const ACCESSION_SPECS: AccessionPrefixSpec[] = [
  { prefix: "SRR", repository: "SRA", level: "run", pattern: /^SRR\d{5,10}$/, metadataUrl: ENA_XML_URL, webUrl: ENA_WEB_URL },
  { prefix: "ERR", repository: "ENA", level: "run", pattern: /^ERR\d{5,10}$/, metadataUrl: ENA_XML_URL, webUrl: ENA_WEB_URL },
  { prefix: "DRR", repository: "DDBJ", level: "run", pattern: /^DRR\d{5,10}$/, metadataUrl: ENA_XML_URL, webUrl: ENA_WEB_URL },
  { prefix: "SRP", repository: "SRA", level: "study", pattern: /^SRP\d{5,9}$/, metadataUrl: ENA_XML_URL, webUrl: ENA_WEB_URL },
  { prefix: "ERP", repository: "ENA", level: "study", pattern: /^ERP\d{5,9}$/, metadataUrl: ENA_XML_URL, webUrl: ENA_WEB_URL },
  { prefix: "DRP", repository: "DDBJ", level: "study", pattern: /^DRP\d{5,9}$/, metadataUrl: ENA_XML_URL, webUrl: ENA_WEB_URL },
  { prefix: "SRX", repository: "SRA", level: "experiment", pattern: /^SRX\d{5,10}$/, metadataUrl: ENA_XML_URL, webUrl: ENA_WEB_URL },
  { prefix: "ERX", repository: "ENA", level: "experiment", pattern: /^ERX\d{5,10}$/, metadataUrl: ENA_XML_URL, webUrl: ENA_WEB_URL },
  { prefix: "DRX", repository: "DDBJ", level: "experiment", pattern: /^DRX\d{5,10}$/, metadataUrl: ENA_XML_URL, webUrl: ENA_WEB_URL },
  { prefix: "SRS", repository: "SRA", level: "sample", pattern: /^SRS\d{5,10}$/, metadataUrl: ENA_XML_URL, webUrl: ENA_WEB_URL },
  { prefix: "ERS", repository: "ENA", level: "sample", pattern: /^ERS\d{5,10}$/, metadataUrl: ENA_XML_URL, webUrl: ENA_WEB_URL },
  { prefix: "DRS", repository: "DDBJ", level: "sample", pattern: /^DRS\d{5,10}$/, metadataUrl: ENA_XML_URL, webUrl: ENA_WEB_URL },
  { prefix: "CRS", repository: "GSA", level: "sample", pattern: /^CRS\d{5,10}$/, metadataUrl: ENA_XML_URL, webUrl: ENA_WEB_URL },
  { prefix: "CRX", repository: "GSA", level: "bioproject", pattern: /^CRX\d{5,10}$/, metadataUrl: NCBI_BIOPROJECT_API, webUrl: ENA_WEB_URL },
  { prefix: "GSE", repository: "GEO", level: "series", pattern: /^GSE\d{2,8}$/, metadataUrl: NCBI_GEO_SEARCH_URL, webUrl: NCBI_GEO_WEB_URL },
  { prefix: "GSM", repository: "GEO", level: "sample", pattern: /^GSM\d{3,9}$/, metadataUrl: NCBI_GEO_SEARCH_URL, webUrl: NCBI_GEO_WEB_URL },
  { prefix: "GPL", repository: "GEO", level: "platform", pattern: /^GPL\d{2,7}$/, metadataUrl: NCBI_GEO_SEARCH_URL, webUrl: NCBI_GEO_WEB_URL },
  { prefix: "PRJNA", repository: "BioProject", level: "bioproject", pattern: /^PRJNA\d{4,9}$/, metadataUrl: NCBI_BIOPROJECT_API, webUrl: NCBI_BIOPROJECT_WEB },
  { prefix: "PRJEB", repository: "BioProject", level: "bioproject", pattern: /^PRJEB\d{4,9}$/, metadataUrl: ENA_XML_URL, webUrl: ENA_WEB_URL },
  { prefix: "PRJDB", repository: "BioProject", level: "bioproject", pattern: /^PRJDB\d{4,9}$/, metadataUrl: ENA_XML_URL, webUrl: ENA_WEB_URL },
  { prefix: "SAMN", repository: "BioSample", level: "biosample", pattern: /^SAMN\d{6,10}$/, metadataUrl: ENA_XML_URL, webUrl: NCBI_BIOSAMPLE_WEB },
  { prefix: "SAMD", repository: "BioSample", level: "biosample", pattern: /^SAMD\d{6,10}$/, metadataUrl: ENA_XML_URL, webUrl: NCBI_BIOSAMPLE_WEB },
  { prefix: "SAMEA", repository: "BioSample", level: "biosample", pattern: /^SAMEA\d{6,10}$/, metadataUrl: ENA_XML_URL, webUrl: ENA_WEB_URL },
  { prefix: "SAMEG", repository: "BioSample", level: "biosample", pattern: /^SAMEG\d{6,10}$/, metadataUrl: ENA_XML_URL, webUrl: ENA_WEB_URL },
  { prefix: "ENCSR", repository: "ENCODE", level: "encode_experiment", pattern: /^ENCSR\d{3}[A-Z]{3}$/, metadataUrl: ENCODE_JSON_URL, webUrl: ENCODE_WEB_URL },
  { prefix: "ENCBS", repository: "ENCODE", level: "encode_biosample", pattern: /^ENCBS\d{3}[A-Z]{3}$/, metadataUrl: ENCODE_JSON_URL, webUrl: ENCODE_WEB_URL },
  { prefix: "ENCDO", repository: "ENCODE", level: "encode_donor", pattern: /^ENCDO\d{3}[A-Z]{3}$/, metadataUrl: ENCODE_JSON_URL, webUrl: ENCODE_WEB_URL },
  { prefix: "E-MTAB-", repository: "ArrayExpress", level: "study", pattern: /^E-MTAB-\d{3,7}$/, metadataUrl: (acc) => `https://www.ebi.ac.uk/biostudies/api/v1/studies/${acc}`, webUrl: (acc) => `https://www.ebi.ac.uk/biostudies/arrayexpress/studies/${acc}` },
  { prefix: "E-GEOD-", repository: "ArrayExpress", level: "study", pattern: /^E-GEOD-\d{3,7}$/, metadataUrl: (acc) => `https://www.ebi.ac.uk/biostudies/api/v1/studies/${acc}`, webUrl: (acc) => `https://www.ebi.ac.uk/biostudies/arrayexpress/studies/${acc}` },
];

const ORDERED_ACCESSION_SPECS = ACCESSION_SPECS.toSorted(
  (a, b) => b.prefix.length - a.prefix.length,
);

const ALL_ZERO_SUFFIX_RE = /^0+$/;

export function validateGenomicsAccession(raw: string): ValidatedAccession {
  const trimmed = raw.trim();
  const upper = trimmed.toUpperCase();

  if (DOI_RE.test(upper)) {
    return {
      accession: upper,
      prefix: "DOI",
      repository: "DOI",
      level: "doi",
      valid: true,
      metadataUrl: `https://api.crossref.org/works/${encodeURIComponent(trimmed)}`,
      webUrl: `https://doi.org/${trimmed}`,
    };
  }

  for (const spec of ORDERED_ACCESSION_SPECS) {
    if (!upper.startsWith(spec.prefix)) continue;
    const suffix = upper.slice(spec.prefix.length);
    if (ALL_ZERO_SUFFIX_RE.test(suffix) && suffix.length > 0) {
      return {
        accession: upper,
        prefix: spec.prefix,
        repository: spec.repository,
        level: spec.level,
        valid: false,
        reason: `Placeholder all-zero accession '${upper}'`,
      };
    }
    if (spec.pattern.test(upper)) {
      return {
        accession: upper,
        prefix: spec.prefix,
        repository: spec.repository,
        level: spec.level,
        valid: true,
        metadataUrl: spec.metadataUrl(upper),
        webUrl: spec.webUrl(upper),
      };
    }
    return {
      accession: upper,
      prefix: spec.prefix,
      repository: spec.repository,
      level: spec.level,
      valid: false,
      reason: `Accession '${upper}' does not match expected ${spec.repository} (${spec.prefix}) format`,
    };
  }

  return {
    accession: upper,
    prefix: "UNKNOWN",
    repository: "UNKNOWN",
    level: "unknown",
    valid: false,
    reason: `Unrecognized genomics accession prefix for '${upper}'`,
  };
}

export function expandAccessionRange(
  rangeText: string,
  maxExpand = 1000,
): ExpandedAccessionRange {
  const trimmed = rangeText.trim().toUpperCase();
  const parts = trimmed.split(/\s*(?:-|–|—|\.\.|to)\s*/i);
  if (parts.length !== 2) {
    return {
      raw: rangeText,
      prefix: "UNKNOWN",
      start: trimmed,
      end: "",
      count: 0,
      valid: false,
      inverted: false,
      prefixMismatch: false,
      truncated: false,
      accessions: [],
      reason: "Range must contain exactly two endpoints",
    };
  }

  const first = parts[0] ?? "";
  const second = parts[1] ?? "";
  const m1 = /^([A-Z-]+?)(\d+)$/.exec(first);
  const m2 = /^([A-Z-]+?)(\d+)$/.exec(second);
  if (!m1 || !m2) {
    return {
      raw: rangeText,
      prefix: "UNKNOWN",
      start: first,
      end: second,
      count: 0,
      valid: false,
      inverted: false,
      prefixMismatch: false,
      truncated: false,
      accessions: [],
      reason: "Range endpoints must share an alphabetic prefix followed by digits",
    };
  }

  const p1 = m1[1] ?? "";
  const d1 = m1[2] ?? "";
  const p2 = m2[1] ?? "";
  const d2 = m2[2] ?? "";

  if (p1 !== p2) {
    return {
      raw: rangeText,
      prefix: p1,
      start: first,
      end: second,
      count: 0,
      valid: false,
      inverted: false,
      prefixMismatch: true,
      truncated: false,
      accessions: [],
      reason: `Accession range mixes prefixes '${p1}' and '${p2}'`,
    };
  }

  const startNum = Number(d1);
  const endNum = Number(d2);
  if (endNum < startNum) {
    return {
      raw: rangeText,
      prefix: p1,
      start: first,
      end: second,
      count: 0,
      valid: false,
      inverted: true,
      prefixMismatch: false,
      truncated: false,
      accessions: [],
      reason: `Inverted accession range: start ${first} > end ${second}`,
    };
  }

  const totalCount = endNum - startNum + 1;
  const padWidth = d1.length;
  const emitCount = Math.min(totalCount, maxExpand);
  const accessions: string[] = [];
  for (let i = 0; i < emitCount; i += 1) {
    const val = String(startNum + i).padStart(padWidth, "0");
    accessions.push(`${p1}${val}`);
  }

  return {
    raw: rangeText,
    prefix: p1,
    start: first,
    end: second,
    count: totalCount,
    valid: true,
    inverted: false,
    prefixMismatch: false,
    truncated: totalCount > maxExpand,
    accessions,
  };
}

export function parseSequencingFileUrl(url: string): ParsedSequencingUrl {
  const lower = url.toLowerCase();
  let filetype: "bam" | "fastq" | "sra" = "sra";
  if (lower.includes("bam")) filetype = "bam";
  else if (lower.includes("fastq") || lower.includes(".fq")) filetype = "fastq";

  let filenumber = 1;
  if (filetype === "fastq") {
    if (lower.includes("_r1") || lower.includes("_1.")) filenumber = 1;
    else if (lower.includes("_r2") || lower.includes("_2.")) filenumber = 2;
    else if (lower.includes("_i1")) filenumber = 3;
    else if (lower.includes("_i2")) filenumber = 4;
  }
  return { url, filetype, filenumber };
}

const VALID_ACCESSION_SCAN_RE =
  /\b(?:(?:SRR|ERR|DRR)\d{5,10}|(?:SRP|ERP|DRP)\d{5,9}|(?:SRX|ERX|DRX|SRS|ERS|DRS|CRS|CRX)\d{5,10}|GSE\d{2,8}|GSM\d{3,9}|GPL\d{2,7}|(?:PRJNA|PRJEB|PRJDB)\d{4,9}|(?:SAMN|SAMD|SAMEA|SAMEG)\d{6,10}|(?:ENCSR|ENCBS|ENCDO)\d{3}[A-Z]{3}|E-(?:MTAB|GEOD)-\d{3,7})\b/g;

const ACCESSION_RANGE_SCAN_RE =
  /\b((?:SRR|ERR|DRR|SRP|ERP|DRP|SRX|ERX|DRX|SRS|ERS|DRS|GSE|GSM|PRJNA|PRJEB|PRJDB|SAMN)\d{3,10})\s*(?:-|–|—)\s*((?:SRR|ERR|DRR|SRP|ERP|DRP|SRX|ERX|DRX|SRS|ERS|DRS|GSE|GSM|PRJNA|PRJEB|PRJDB|SAMN)\d{3,10})\b/g;

const PLACEHOLDER_ACCESSION_RE =
  /\b(?:GSE|GSM|GPL|SRR|ERR|DRR|SRP|ERP|DRP|SRX|ERX|DRX|SRS|ERS|DRS|PRJNA|PRJEB|PRJDB|SAMN|ENCSR|ENCBS|ENCDO)(?:[Xx?]{3,}|0{4,}|TBD|NNN+)\b/g;

const CONTEXT_MALFORMED_RE =
  /(?:GEO|SRA|ENA|DDBJ|ENCODE|BioProject|BioSample|accession(?:\s+(?:number|code|id)s?)?|deposited\s+(?:at|in|under|to))\s*(?::|is|are|#|number|code|ID)?\s*([A-Z]{3,5}\d{2,10}[A-Z0-9]*)/gi;

const KNOWN_PREFIX_SET = new Set(ACCESSION_SPECS.map((s) => s.prefix));

export function extractGenomicsAccessions(text: string): ValidatedAccession[] {
  const found = new Map<string, ValidatedAccession>();
  const matches = text.matchAll(VALID_ACCESSION_SCAN_RE);
  for (const m of matches) {
    const raw = m[0];
    if (!raw) continue;
    const upper = raw.toUpperCase();
    if (found.has(upper)) continue;
    const validated = validateGenomicsAccession(upper);
    if (validated.valid) found.set(upper, validated);
  }
  return Array.from(found.values());
}

export function auditGenomicsAccessionsInText(text: string): AccessionAuditReport {
  const validAccessions = extractGenomicsAccessions(text);
  const ranges: ExpandedAccessionRange[] = [];
  const diagnostics: GenomicsDiagnostic[] = [];
  const seenDiag = new Set<string>();

  const pushUnique = (diag: GenomicsDiagnostic): void => {
    const key = `${diag.checkType}\u0000${diag.target}`;
    if (seenDiag.has(key)) return;
    seenDiag.add(key);
    diagnostics.push(diag);
  };

  for (const m of text.matchAll(PLACEHOLDER_ACCESSION_RE)) {
    const raw = m[0];
    if (!raw) continue;
    pushUnique({
      source: "ffq",
      severity: "error",
      checkType: "ffq_placeholder_accession",
      target: raw,
      message: `Unfilled placeholder genomics accession '${raw}' found in text`,
    });
  }

  for (const m of text.matchAll(ACCESSION_RANGE_SCAN_RE)) {
    const raw = m[0];
    if (!raw) continue;
    const expanded = expandAccessionRange(raw);
    ranges.push(expanded);
    if (expanded.inverted || expanded.prefixMismatch) {
      pushUnique({
        source: "ffq",
        severity: "error",
        checkType: "ffq_invalid_accession_range",
        target: raw,
        message: expanded.reason ?? `Invalid accession range '${raw}'`,
      });
    }
  }

  for (const m of text.matchAll(CONTEXT_MALFORMED_RE)) {
    const token = m[1];
    if (!token) continue;
    const upper = token.toUpperCase();
    if (!/^(?:SR[A-Z]|ER[A-Z]|DR[A-Z]|GS[A-Z]|GP[A-Z]|PRJ[A-Z]{2}|SAM[A-Z]{1,2}|ENC[A-Z]{2})\d/.test(upper)) {
      continue;
    }
    const validated = validateGenomicsAccession(upper);
    if (!validated.valid) {
      // PDF Key Resources Tables frequently concatenate adjacent cells without
      // whitespace (e.g., "GEO: GSE247951" + "GSA database" -> "GSE247951GSA").
      // If the leading prefix+digits is already a valid accession and the
      // trailing letters begin with a known repository/table label, skip.
      const concatMatch =
        /^([A-Z]{3,5})(\d{3,})([A-Z]{2,})$/.exec(upper);
      if (
        concatMatch &&
        concatMatch[1] &&
        concatMatch[2] &&
        concatMatch[3] &&
        validateGenomicsAccession(`${concatMatch[1]}${concatMatch[2]}`).valid &&
        /^(?:GSA|GEO|SRA|ENA|DDBJ|DB|DBGAP|RRID|CAT|REF|TABLE|FIG|DATA|CODE|GITHUB|ZENODO|ARRAYEXPRESS|BIOPROJECT|BIOSAMPLE|ENCODE|NCBI|EGA|PRIDE|MASSIVE|TCGA|CPTAC|URL|HTTP|DOI|PMID|PMC)/.test(
          concatMatch[3],
        )
      ) {
        continue;
      }
      const prefixLetters = upper.replace(/\d.*$/, "");
      const isPlaceholder = PLACEHOLDER_ACCESSION_RE.test(upper);
      PLACEHOLDER_ACCESSION_RE.lastIndex = 0;
      if (isPlaceholder) continue;
      const isKnownTypo = !KNOWN_PREFIX_SET.has(prefixLetters);
      pushUnique({
        source: "ffq",
        severity: "warning",
        checkType: "ffq_malformed_accession",
        target: upper,
        message: isKnownTypo
          ? `Unknown genomics accession prefix '${prefixLetters}' in '${upper}' (expected SRA/ENA/DDBJ/GEO/BioProject/BioSample/ENCODE prefix)`
          : validated.reason ?? `Malformed genomics accession '${upper}'`,
      });
    }
  }

  return {
    validAccessions,
    ranges,
    diagnostics,
  };
}

function snippetAroundToken(text: string, token: string): string {
  const idx = text.indexOf(token);
  if (idx < 0) return token.slice(0, 180);
  const start = Math.max(0, idx - 60);
  const end = Math.min(text.length, idx + token.length + 60);
  return text.slice(start, end).replace(/\s+/g, " ").trim();
}

export function scanGenomicsAccessions(text: string): AdvancedFinding[] {
  if (text.length < 8) return [];
  const report = auditGenomicsAccessionsInText(text);
  if (report.diagnostics.length === 0) return [];

  const findings: AdvancedFinding[] = [];
  let seq = 0;

  for (const diag of report.diagnostics) {
    if (diag.checkType === "ffq_placeholder_accession") {
      seq += 1;
      findings.push({
        id: `genomics-acc-placeholder-${seq}`,
        detector: "genomics_accessions",
        label: "Unfilled placeholder genomics accession",
        severity: "HIGH",
        excerpt: snippetAroundToken(text, diag.target),
        reported: diag.target,
        computed: "Valid repository accession ID",
        explanation: diag.message,
        assumption:
          "Data Availability statements should list finalized public repository IDs (GEO/SRA/ENA/BioProject/ENCODE) rather than placeholder strings.",
      });
    } else if (diag.checkType === "ffq_invalid_accession_range") {
      seq += 1;
      findings.push({
        id: `genomics-acc-range-${seq}`,
        detector: "genomics_accessions",
        label: "Invalid genomics accession range",
        severity: "HIGH",
        excerpt: snippetAroundToken(text, diag.target),
        reported: diag.target,
        computed: "Monotonic same-prefix accession range",
        explanation: diag.message,
        assumption:
          "Sequencing accession ranges (e.g., SRR start-end) must share a single repository prefix and have start <= end.",
      });
    } else if (diag.checkType === "ffq_malformed_accession") {
      const prefixLetters = diag.target.replace(/\d.*$/, "");
      const hasKnownPrefix = KNOWN_PREFIX_SET.has(prefixLetters);
      const hasFourDigits = /\d{4,}/.test(diag.target);
      if (!text.includes(diag.target)) continue;
      if (!hasKnownPrefix && !hasFourDigits) continue;
      seq += 1;
      findings.push({
        id: `genomics-acc-malformed-${seq}`,
        detector: "genomics_accessions",
        label: "Malformed genomics accession ID",
        severity: "MEDIUM",
        excerpt: snippetAroundToken(text, diag.target),
        reported: diag.target,
        computed: "Valid INSDC/GEO/ENCODE accession format",
        explanation: diag.message,
        assumption:
          "Verify whether the reported repository identifier contains a prefix typo or truncated/extra digits.",
      });
    }
  }

  return findings;
}

const SEQSPEC_EXT_RE = /\.ya?ml$/i;
const SEQSPEC_VERSION_LINE_RE = /^\s*seqspec_version\s*:/m;
const SEQSPEC_ASSAY_LINE_RE = /^\s*assay_id\s*:/m;
const SEQSPEC_LIBRARY_LINE_RE = /^\s*library_spec\s*:/m;

export function isLikelySeqspecYaml(fileName: string, content: string): boolean {
  if (!SEQSPEC_EXT_RE.test(fileName)) return false;
  if (SEQSPEC_VERSION_LINE_RE.test(content)) return true;
  return SEQSPEC_ASSAY_LINE_RE.test(content) && SEQSPEC_LIBRARY_LINE_RE.test(content);
}

export function auditSeqspecFile(file: {
  name: string;
  content: string;
}): CodeAuditFinding[] {
  if (!isLikelySeqspecYaml(file.name, file.content)) return [];
  try {
    const report = checkSeqspec(file.content);
    const findings: CodeAuditFinding[] = [];
    for (let i = 0; i < report.diagnostics.length; i += 1) {
      const diag = report.diagnostics[i];
      if (!diag || diag.severity === "info") continue;
      findings.push({
        id: `seqspec-${file.name}-${diag.checkType}-${i + 1}`,
        file: file.name,
        line: 1,
        rule: "seqspec_validation",
        severity: diag.severity === "error" ? "HIGH" : "MEDIUM",
        title: `seqspec ${diag.checkType}: ${diag.target}`,
        snippet: `${diag.checkType} (${diag.target})`,
        explanation: `${diag.message} (pachterlab/seqspec check).`,
      });
    }
    return findings;
  } catch {
    return [];
  }
}

const BARCODE_EXT_RE = /\.(?:txt|tsv|csv)$/i;
const BARCODE_FILENAME_HINT_RE =
  /(?:barcode|whitelist|onlist|cellhash|multiseq|clicktag|oligo|sgrna|guide)/i;
const BARCODE_CANDIDATE_STRICT_RE = /^[ACGTN]+$/i;

export function isLikelyBarcodeWhitelistFile(
  fileName: string,
  content: string,
): boolean {
  if (!BARCODE_EXT_RE.test(fileName)) return false;
  const lines = content.split(/\r?\n/);
  const hasFilenameHint = BARCODE_FILENAME_HINT_RE.test(fileName);
  const minSeqLen = hasFilenameHint ? 4 : 6;
  let dataRows = 0;
  let dnaRows = 0;
  let wideRows = 0;
  const distinctBases = new Set<string>();
  let checkedHeader = false;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const cols = trimmed.includes("\t")
      ? trimmed.split("\t").map((c) => c.trim())
      : trimmed.includes(",")
        ? trimmed.split(",").map((c) => c.trim())
        : trimmed.split(/\s+/);

    if (!checkedHeader) {
      checkedHeader = true;
      const c0 = (cols[0] ?? "").toLowerCase();
      const c1 = (cols[1] ?? "").toLowerCase();
      if (HEADER_TOKENS.has(c0) && (!c1 || HEADER_TOKENS.has(c1))) {
        continue;
      }
    }

    dataRows += 1;
    if (cols.length > 2) {
      wideRows += 1;
      if (dataRows >= 8 && wideRows / dataRows > 0.1) return false;
      continue;
    }

    const first = cols[0] ?? "";
    const second = cols[1] ?? "";
    const firstIsDna =
      first.length >= minSeqLen &&
      first.length <= 60 &&
      BARCODE_CANDIDATE_STRICT_RE.test(first);
    const secondIsDna =
      second.length >= minSeqLen &&
      second.length <= 60 &&
      BARCODE_CANDIDATE_STRICT_RE.test(second);

    if (firstIsDna || secondIsDna) {
      dnaRows += 1;
      const seq = (firstIsDna ? first : second).toUpperCase();
      for (let k = 0; k < seq.length; k += 1) {
        const ch = seq[k];
        if (ch === "A" || ch === "C" || ch === "G" || ch === "T") {
          distinctBases.add(ch);
        }
      }
    }

    if (dataRows >= 200) break;
  }

  if (dataRows < 4) return false;
  if (wideRows / dataRows > 0.05) return false;
  if (dnaRows / dataRows < 0.8) return false;
  if (distinctBases.size < 3) return false;
  return true;
}

export function auditBarcodeFile(file: {
  name: string;
  content: string;
}): CodeAuditFinding[] {
  if (!isLikelyBarcodeWhitelistFile(file.name, file.content)) return [];
  const entries = parseBarcodeList(file.content);
  if (entries.length < 4) return [];
  const capped = entries.length > 5000 ? entries.slice(0, 5000) : entries;
  const report = auditBarcodeList(capped);
  const findings: CodeAuditFinding[] = [];
  for (let i = 0; i < report.diagnostics.length; i += 1) {
    const diag = report.diagnostics[i];
    if (!diag || diag.severity === "info") continue;
    const lineNum =
      typeof diag.details?.line === "number" ? diag.details.line : 1;
    findings.push({
      id: `qcbc-${file.name}-${diag.checkType}-${i + 1}`,
      file: file.name,
      line: lineNum,
      rule: "qcbc_barcode_qc",
      severity: diag.severity === "error" ? "HIGH" : "MEDIUM",
      title: `Barcode QC (${diag.checkType}): ${diag.target}`,
      snippet: `${diag.checkType}: ${diag.target}`,
      explanation: `${diag.message} (pachterlab/qcbc check).`,
    });
  }
  return findings;
}

export interface GeoSexMismatchSample {
  sample: string;
  annotated: "M" | "F";
  inferred: "M" | "F";
  xistZ: number;
  yZ: number;
}

export interface GeoSexMismatchFinding {
  rule: "geo_sex_label_mismatch";
  severity: "CRITICAL" | "HIGH";
  evaluated: number;
  mismatchCount: number;
  systematicSwap: boolean;
  probes: string[];
  gaps: {
    XIST: { gap: number; withinGroupSd: number };
    Y: { gap: number; withinGroupSd: number };
    contrast: { gap: number; withinGroupSd: number };
  };
  mismatches: GeoSexMismatchSample[];
  explanation: string;
}

const GEO_SEX_PROBES: Record<string, readonly string[]> = {
  XIST: [
    "XIST",
    "214218_S_AT",
    "221728_X_AT",
    "224588_AT",
    "224589_AT",
    "224590_AT",
    "227671_AT",
    "235446_AT",
    "243712_AT",
    "ILMN_1764573",
  ],
  RPS4Y1: ["RPS4Y1", "201909_AT", "ILMN_1783142"],
  DDX3Y: [
    "DDX3Y",
    "1570359_AT",
    "1570360_S_AT",
    "205000_AT",
    "205001_S_AT",
    "ILMN_1732039",
  ],
  KDM5D: ["KDM5D", "206700_S_AT", "ILMN_1685690"],
  UTY: [
    "UTY",
    "208067_X_AT",
    "210322_X_AT",
    "211149_AT",
    "ILMN_1651456",
    "ILMN_1739587",
    "ILMN_2264634",
  ],
  EIF1AY: [
    "EIF1AY",
    "204409_S_AT",
    "204410_AT",
    "ILMN_1755537",
    "ILMN_2228976",
  ],
};

const GEO_SEX_MARKER_MAP = new Map<string, string>();
for (const [gene, probes] of Object.entries(GEO_SEX_PROBES)) {
  for (const p of probes) GEO_SEX_MARKER_MAP.set(p, gene);
}

const GEO_SEX_LABEL_RE =
  /^(?:(?:donor |patient |subject |biological )?(?:sex|gender)\s*[:=]\s*)?(male|female|m|f)$/i;
const GEO_SEX_HEADER_TOKEN_RE =
  /(?:^|[\s_.-])(male|female)(?:$|[\s_.-])|(?:^|[_-])sex[:=_-]?(m|f)(?:$|[_-])/i;
const GEO_TECH_RE =
  /\btechnical\b|\b(?:tech|array|sequencing|platform)[\s_-]*(?:rep|dup)|\bre-?(?:hybridi[zs]|sequenc|run)|\baliquot\b/i;

function unquoteCell(raw: string): string {
  return raw.trim().replace(/^"+|"+$/g, "").replace(/""/g, '"').trim();
}

function medianOf(values: number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] ?? 0;
  return ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

function zScoreVector(vec: number[]): number[] | null {
  const n = vec.length;
  if (n < 2) return null;
  let sum = 0;
  for (const v of vec) {
    if (!Number.isFinite(v)) return null;
    sum += v;
  }
  const mean = sum / n;
  let ss = 0;
  for (const v of vec) {
    const d = v - mean;
    ss += d * d;
  }
  const sd = Math.sqrt(ss / n);
  if (!Number.isFinite(sd) || sd <= 0) return null;
  return vec.map((v) => (v - mean) / sd);
}

/**
 * Offline GEO `series_matrix.txt` or expression TSV sex-label mismatch detector
 * (ported from marcusbuffett/science-audit `audit_geo_sra_genomics.py`, MIT).
 */
export function scanGeoSexMismatch(text: string): GeoSexMismatchFinding | null {
  if (!text || text.length < 40) return null;
  const lines = text.split(/\r?\n/);

  let samples: string[] = [];
  const sampleSexSets: Array<Set<"M" | "F">> = [];
  const sampleMetaText: string[] = [];
  const geneRows = new Map<string, number[]>();

  const isSeriesMatrix =
    lines.some((l) => l.startsWith("!Sample_") || l.startsWith("!series_matrix_table_begin"));

  if (isSeriesMatrix) {
    const metaRows: Array<{ key: string; vals: string[] }> = [];
    let inTable = false;
    for (const rawLine of lines) {
      if (!rawLine) continue;
      if (rawLine.startsWith("!series_matrix_table_end")) break;
      if (rawLine.startsWith("!series_matrix_table_begin")) {
        inTable = true;
        continue;
      }
      const fields = rawLine.split("\t");
      const key = unquoteCell(fields[0] ?? "");
      if (!inTable && samples.length === 0) {
        if (
          key === "!Sample_characteristics_ch1" ||
          key === "!Sample_title" ||
          key === "!Sample_source_name_ch1" ||
          key === "!Sample_geo_accession"
        ) {
          metaRows.push({ key, vals: fields.slice(1).map(unquoteCell) });
        } else if (key === "ID_REF") {
          samples = fields.slice(1).map(unquoteCell);
          inTable = true;
        }
        continue;
      }
      if (inTable && samples.length === 0) {
        if (key === "ID_REF" || key.toLowerCase() === "gene" || key.toLowerCase() === "symbol") {
          samples = fields.slice(1).map(unquoteCell);
        }
        continue;
      }
      if (samples.length > 0 && fields.length === samples.length + 1 && key) {
        const upperKey = key.toUpperCase();
        if (!GEO_SEX_MARKER_MAP.has(upperKey) || geneRows.has(upperKey)) continue;
        const nums: number[] = [];
        let ok = true;
        for (let c = 1; c < fields.length; c++) {
          const s = unquoteCell(fields[c] ?? "");
          const v = Number(s);
          if (!s || !Number.isFinite(v)) {
            ok = false;
            break;
          }
          nums.push(v);
        }
        if (ok) geneRows.set(upperKey, nums);
      }
    }
    if (samples.length < 10) return null;
    for (let i = 0; i < samples.length; i++) {
      sampleSexSets.push(new Set<"M" | "F">());
      sampleMetaText.push("");
    }
    for (const row of metaRows) {
      if (row.vals.length !== samples.length) continue;
      for (let i = 0; i < samples.length; i++) {
        const val = row.vals[i] ?? "";
        if (row.key === "!Sample_characteristics_ch1") {
          const m = val.match(GEO_SEX_LABEL_RE);
          if (m?.[1]) {
            sampleSexSets[i]?.add(m[1][0]?.toUpperCase() === "F" ? "F" : "M");
          }
          sampleMetaText[i] = `${sampleMetaText[i] ?? ""} ${val}`;
        } else if (row.key === "!Sample_title" || row.key === "!Sample_source_name_ch1") {
          sampleMetaText[i] = `${sampleMetaText[i] ?? ""} ${val}`;
        }
      }
    }
  } else {
    // Generic expression TSV: header row with sample IDs, optional sex/gender metadata row, gene rows
    const nonEmpty = lines.filter((l) => l.trim().length > 0 && !l.trim().startsWith("#"));
    if (nonEmpty.length < 3) return null;
    const headerFields = (nonEmpty[0] ?? "").split("\t").map(unquoteCell);
    if (headerFields.length < 11) return null;
    samples = headerFields.slice(1);
    for (let i = 0; i < samples.length; i++) {
      sampleSexSets.push(new Set<"M" | "F">());
      sampleMetaText.push(samples[i] ?? "");
    }
    let hasExplicitSexRow = false;
    for (let r = 1; r < nonEmpty.length; r++) {
      const fields = (nonEmpty[r] ?? "").split("\t").map(unquoteCell);
      if (fields.length !== samples.length + 1) continue;
      const key = fields[0] ?? "";
      if (/^(?:sex|gender|biological_sex)$/i.test(key)) {
        hasExplicitSexRow = true;
        for (let i = 0; i < samples.length; i++) {
          const m = (fields[i + 1] ?? "").match(GEO_SEX_LABEL_RE);
          if (m?.[1]) {
            sampleSexSets[i]?.add(m[1][0]?.toUpperCase() === "F" ? "F" : "M");
          }
        }
        continue;
      }
      const upperKey = key.toUpperCase();
      if (!GEO_SEX_MARKER_MAP.has(upperKey) || geneRows.has(upperKey)) continue;
      const nums: number[] = [];
      let ok = true;
      for (let c = 1; c < fields.length; c++) {
        const s = fields[c] ?? "";
        const v = Number(s);
        if (!s || !Number.isFinite(v)) {
          ok = false;
          break;
        }
        nums.push(v);
      }
      if (ok) geneRows.set(upperKey, nums);
    }
    if (!hasExplicitSexRow) {
      for (let i = 0; i < samples.length; i++) {
        const m = (samples[i] ?? "").match(GEO_SEX_HEADER_TOKEN_RE);
        const tok = m?.[1] ?? m?.[2];
        if (tok) {
          sampleSexSets[i]?.add(tok[0]?.toUpperCase() === "F" ? "F" : "M");
        }
      }
    }
  }

  const useIndices: number[] = [];
  const annotatedSex: Array<"M" | "F"> = [];
  for (let i = 0; i < samples.length; i++) {
    const sexSet = sampleSexSets[i];
    if (!sexSet || sexSet.size !== 1) continue;
    const meta = (sampleMetaText[i] ?? "").replace(/_/g, " ");
    if (GEO_TECH_RE.test(meta)) continue;
    const sex = [...sexSet][0];
    if (sex) {
      useIndices.push(i);
      annotatedSex.push(sex);
    }
  }

  if (useIndices.length < 10) return null;
  if (new Set(annotatedSex).size !== 2) return null;

  const markerVectors = new Map<string, number[][]>();
  const probes: string[] = [];
  for (const [probe, allVals] of geneRows) {
    const symbol = GEO_SEX_MARKER_MAP.get(probe);
    if (!symbol) continue;
    const sub = useIndices.map((idx) => allVals[idx] ?? Number.NaN);
    const z = zScoreVector(sub);
    if (!z) continue;
    const list = markerVectors.get(symbol) ?? [];
    list.push(z);
    markerVectors.set(symbol, list);
    probes.push(probe);
  }

  const xistRows = markerVectors.get("XIST");
  if (!xistRows || markerVectors.size < 2) return null;

  const n = useIndices.length;
  const xAxis: number[] = [];
  for (let p = 0; p < n; p++) {
    xAxis.push(medianOf(xistRows.map((row) => row[p] ?? 0)));
  }

  const yGeneMedians: number[][] = [];
  for (const [symbol, rows] of markerVectors) {
    if (symbol === "XIST") continue;
    const medRow: number[] = [];
    for (let p = 0; p < n; p++) {
      medRow.push(medianOf(rows.map((row) => row[p] ?? 0)));
    }
    yGeneMedians.push(medRow);
  }
  const yAxis: number[] = [];
  for (let p = 0; p < n; p++) {
    yAxis.push(medianOf(yGeneMedians.map((row) => row[p] ?? 0)));
  }

  const contrast = xAxis.map((xv, idx) => xv - (yAxis[idx] ?? 0));
  const order = Array.from({ length: n }, (_, i) => i).toSorted(
    (a, b) => (contrast[a] ?? 0) - (contrast[b] ?? 0),
  );

  let bestGap = -Infinity;
  let cut = 1;
  for (let k = 1; k < n; k++) {
    const diff = (contrast[order[k] ?? 0] ?? 0) - (contrast[order[k - 1] ?? 0] ?? 0);
    if (diff > bestGap) {
      bestGap = diff;
      cut = k;
    }
  }
  if (Math.min(cut, n - cut) < 2) return null;

  const maleIdx = order.slice(0, cut);
  const femaleIdx = order.slice(cut);

  const axisStats = (axis: number[]): { gap: number; withinGroupSd: number } | null => {
    const low = maleIdx.map((i) => axis[i] ?? 0);
    const high = femaleIdx.map((i) => axis[i] ?? 0);
    const lowMean = low.reduce((s, v) => s + v, 0) / low.length;
    const highMean = high.reduce((s, v) => s + v, 0) / high.length;
    let ss = 0;
    for (const v of low) ss += (v - lowMean) ** 2;
    for (const v of high) ss += (v - highMean) ** 2;
    const pooled = Math.sqrt(ss / (n - 2));
    const gap = Math.min(...high) - Math.max(...low);
    if (!Number.isFinite(gap) || !Number.isFinite(pooled) || gap <= 0 || gap < 2.5 * pooled) {
      return null;
    }
    return { gap, withinGroupSd: pooled };
  };

  const xStats = axisStats(xAxis);
  const yStats = axisStats(yAxis.map((v) => -v));
  const cStats = axisStats(contrast);
  if (!xStats || !yStats || !cStats) return null;

  const femaleMinContrast = Math.min(...femaleIdx.map((i) => contrast[i] ?? 0));
  const mismatches: GeoSexMismatchSample[] = [];
  for (let pos = 0; pos < n; pos++) {
    const sampleIdx = useIndices[pos] ?? 0;
    const ann = annotatedSex[pos] ?? "M";
    const inferred: "M" | "F" = (contrast[pos] ?? 0) >= femaleMinContrast ? "F" : "M";
    if (inferred !== ann) {
      mismatches.push({
        sample: samples[sampleIdx] ?? `sample_${sampleIdx + 1}`,
        annotated: ann,
        inferred,
        xistZ: xAxis[pos] ?? 0,
        yZ: yAxis[pos] ?? 0,
      });
    }
  }

  if (mismatches.length < 3 || 5 * mismatches.length < n) return null;
  const systematicSwap = mismatches.length === n;

  return {
    rule: "geo_sex_label_mismatch",
    severity: systematicSwap || mismatches.length >= 5 ? "CRITICAL" : "HIGH",
    evaluated: n,
    mismatchCount: mismatches.length,
    systematicSwap,
    probes,
    gaps: {
      XIST: xStats,
      Y: yStats,
      contrast: cStats,
    },
    mismatches,
    explanation: systematicSwap
      ? `All ${n} sex-annotated samples have inverted XIST vs. Y-chromosome marker expression (gap/SD = ${(cStats.gap / Math.max(1e-9, cStats.withinGroupSd)).toFixed(2)}), indicating a systematic M/F label swap.`
      : `${mismatches.length} of ${n} (${((100 * mismatches.length) / n).toFixed(1)}%) sex-annotated samples contradict bimodal XIST vs. Y-chromosome marker expression (contrast gap/SD = ${(cStats.gap / Math.max(1e-9, cStats.withinGroupSd)).toFixed(2)}).`,
  };
}
