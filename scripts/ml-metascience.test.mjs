import assert from "node:assert/strict";
import test from "node:test";
import { require } from "./load-engine.mjs";

const {
  auditPCurve,
  auditTimeSeriesLookahead,
  auditXmpProvenanceBatch,
  candidateIntegerSumsExact,
  computeHexHashHammingBits,
  detectCrossSplitHashLeakage,
  extractXmpProvenance,
  scanTextBenchmarkContamination,
  unroundExact,
  validateHedString,
} = require("../src/lib/forensics/ml-metascience.ts");

// ============================================================================
// 1. BenchBloom: Text Benchmark Contamination
// ============================================================================

test("BenchBloom: flags exact/near-duplicate benchmark contamination and leaves clean items unflagged", () => {
  const refCorpus = [
    {
      id: "train_001",
      text: "The quick brown fox jumps over the lazy dog in the quiet meadow during autumn.",
    },
  ];
  const benchmark = [
    {
      id: "eval_leaked",
      text: "The quick brown fox jumps over the lazy dog in the quiet meadow.",
    },
    {
      id: "eval_clean",
      text: "Quantum error correction relies on redundant logical qubits to suppress decoherence.",
    },
  ];
  const rep = scanTextBenchmarkContamination(benchmark, refCorpus, { ngramSize: 5 });
  assert.equal(rep.contaminatedBenchmarkCount, 1);
  assert.equal(rep.matches.length, 1);
  assert.equal(rep.matches[0].benchmarkId, "eval_leaked");
  assert.equal(rep.matches[0].containment, 1);
});

// ============================================================================
// 2. temporal-leaks: Time-Series Look-Ahead Bias
// ============================================================================

test("temporal-leaks: clean TimeSeriesSplit pipeline has 0 flags; negative shift, center=True, bfill, global impute, and random split are caught", () => {
  const cleanTs = `
import pandas as pd
from sklearn.model_selection import TimeSeriesSplit
df["lag_1"] = df["price"].shift(1)
df["roll_mean"] = df["price"].rolling(5).mean()
y = df["price"].shift(-1)
tscv = TimeSeriesSplit(n_splits=5)
`;
  assert.equal(auditTimeSeriesLookahead(cleanTs, "clean_ts.py").length, 0);

  const leakyTs = `
import pandas as pd
from sklearn.model_selection import train_test_split
df["future_feat"] = df["price"].shift(-2)
df["smooth"] = df["price"].rolling(7, center=True).mean()
df["filled"] = df["price"].bfill()
df["imputed"] = df["price"].fillna(df["price"].mean())
X_tr, X_te = train_test_split(df, test_size=0.2)
`;
  const diags = auditTimeSeriesLookahead(leakyTs, "leaky_ts.py");
  const types = new Set(diags.map((d) => d.checkType));
  assert.ok(types.has("temporal_negative_shift_feature"));
  assert.ok(types.has("temporal_centered_rolling"));
  assert.ok(types.has("temporal_backward_fill"));
  assert.ok(types.has("temporal_global_imputation"));
  assert.ok(types.has("temporal_random_split"));
});

// ============================================================================
// 3. Hash_and_search: 64-bit Perceptual-Hash Train/Val Leakage
// ============================================================================

test("Hash_and_search: computes exact bit-level Hamming distance and flags cross-split near-duplicate hashes", () => {
  assert.equal(computeHexHashHammingBits("0000000000000000", "000000000000000f"), 4);
  assert.equal(computeHexHashHammingBits("ffffffffffffffff", "0000000000000000"), 64);

  const rep = detectCrossSplitHashLeakage(
    [
      { id: "tr_1", hexHash: "a1b2c3d4e5f60708" },
      { id: "tr_2", hexHash: "1111111111111111" },
    ],
    [
      { id: "val_dup", hexHash: "a1b2c3d4e5f60709" }, // 1 bit away from tr_1
      { id: "val_clean", hexHash: "eeeeeeeeeeeeeeee" },
    ],
    4,
  );
  assert.equal(rep.leakedValCount, 1);
  assert.equal(rep.pairs[0].hammingBits, 1);
  assert.equal(rep.diagnostics[0].checkType, "hash_cross_split_leakage");
});

// ============================================================================
// 4. pypcurve: Simonsohn-Simmons-Nelson p-Curve Tests
// ============================================================================

test("pypcurve: confirms evidential value on right-skewed p-values and catches left-skewed p-hacking", () => {
  const rightSkewed = [0.0001, 0.0005, 0.001, 0.002, 0.004, 0.008];
  const goodRep = auditPCurve(rightSkewed);
  assert.equal(goodRep.hasEvidentialValue, true);
  assert.ok(goodRep.fullStoufferZ < -3);
  assert.ok(goodRep.fullRightSkewP < 0.001);
  assert.equal(goodRep.diagnostics.length, 0);

  const leftSkewed = [0.046, 0.047, 0.048, 0.049, 0.045, 0.0485];
  const badRep = auditPCurve(leftSkewed);
  assert.equal(badRep.hasEvidentialValue, false);
  assert.ok(badRep.fullStoufferZ > 3);
  assert.ok(badRep.fullLeftSkewP < 0.01);
  assert.ok(badRep.diagnostics.some((d) => d.checkType === "pcurve_left_skew_phacking"));
});

// ============================================================================
// 5. roundwork: Exact BigInt Rounding Bounds & Candidate Sums
// ============================================================================

test("roundwork: exact BigInt bounds avoid IEEE-754 boundary flips across rounding conventions", () => {
  // 0.15 with up (half-up): [0.145, 0.155) => for n=200: 29/200 = 0.145 (included), 31/200 = 0.155 (excluded!)
  const boundsUp = unroundExact("0.15", "up");
  assert.equal(boundsUp.lowerNum, 145n);
  assert.equal(boundsUp.upperNum, 155n);
  assert.equal(boundsUp.denominator, 1000n);
  assert.equal(boundsUp.inclLower, true);
  assert.equal(boundsUp.inclUpper, false);
  assert.deepEqual(candidateIntegerSumsExact("0.15", 200, "up"), [29n, 30n]);

  // With "down" (half-down): (0.145, 0.155] => 29 excluded, 31 included!
  assert.deepEqual(candidateIntegerSumsExact("0.15", 200, "down"), [30n, 31n]);

  // With "trunc" on positive 1.2: [1.2, 1.3) => for n=10: only sum=12 (13/10=1.3 excluded!)
  assert.deepEqual(candidateIntegerSumsExact("1.2", 10, "trunc"), [12n]);
});

// ============================================================================
// 6. papermill-forensics-postmortem: Adobe XMP Provenance Lineage
// ============================================================================

test("papermill-forensics: extracts XMP DocumentID/OriginalDocumentID and flags cross-paper shared lineage", () => {
  const xmp1 = `<x:xmpmeta><rdf:Description xmp:CreatorTool="Adobe Photoshop 2024" xmpMM:DocumentID="xmp.did:AAA-111" xmpMM:OriginalDocumentID="xmp.did:ROOT-999" xmpMM:InstanceID="xmp.iid:1"><stEvt:action>saved</stEvt:action></rdf:Description></x:xmpmeta>`;
  const xmp2 = `<x:xmpmeta><rdf:Description xmp:CreatorTool="Adobe Photoshop 2024" xmpMM:DocumentID="xmp.did:BBB-222" xmpMM:OriginalDocumentID="xmp.did:ROOT-999" xmpMM:InstanceID="xmp.iid:2"/></x:xmpmeta>`;
  const xmpClean = `<x:xmpmeta><rdf:Description xmpMM:OriginalDocumentID="xmp.did:UNIQ-777"/></x:xmpmeta>`;

  const rec = extractXmpProvenance("fig1.tif", xmp1);
  assert.equal(rec.originalDocumentId, "xmp.did:ROOT-999");
  assert.deepEqual(rec.historyActions, ["saved"]);

  const rep = auditXmpProvenanceBatch([
    { artifactId: "fig1.tif", paperId: "PaperA", rawContent: xmp1 },
    { artifactId: "fig3.tif", paperId: "PaperB", rawContent: xmp2 },
    { artifactId: "fig2.tif", paperId: "PaperC", rawContent: xmpClean },
  ]);
  assert.equal(rep.sharedLineageGroups.length, 1);
  assert.equal(rep.diagnostics[0].checkType, "xmp_cross_paper_document_lineage");
});

// ============================================================================
// 7. hed-javascript: HED Event-Annotation Syntax Validator
// ============================================================================

test("hed-javascript: valid BIDS HED event string passes; unbalanced parens, empty group, and malformed slash fail", () => {
  const clean = validateHedString(
    "Sensory-event, Visual-presentation, (Red, Square), (Duration/0.5 s)",
  );
  assert.equal(clean.valid, true);
  assert.equal(clean.diagnostics.length, 0);

  const broken = validateHedString("Sensory-event, (), /LeadingSlash, (Unclosed,,");
  assert.equal(broken.valid, false);
  const types = new Set(broken.diagnostics.map((d) => d.checkType));
  assert.ok(types.has("hed_empty_group"));
  assert.ok(types.has("hed_unbalanced_parentheses"));
  assert.ok(types.has("hed_empty_tag"));
  assert.ok(types.has("hed_malformed_tag_path"));
});
