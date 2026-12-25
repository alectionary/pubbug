import test from "node:test";
import assert from "node:assert/strict";
import { require } from "./load-engine.mjs";

const { auditMlCodeFiles } = require("../src/lib/forensics/code-audit.ts");
const {
  coarseFractions,
  rozenasCoarseFractionTest,
  calibratedLastDigitTest,
  resampledBenfordTest,
  klimekFingerprint,
} = require("../src/lib/forensics/count-forensics.ts");
const {
  parseCifStructure,
  checkCifSanity,
  auditCifFile,
} = require("../src/lib/forensics/cif-audit.ts");

test("leaklens: catches advanced ML leakage rules while keeping clean Pipeline/split code silent", () => {
  const leakyAdvanced = `
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.feature_selection import SelectKBest
from sklearn.model_selection import GridSearchCV, GroupKFold, train_test_split
from sklearn.preprocessing import StandardScaler

df = pd.read_csv("claims.csv")
df["x_fill"] = df["x"].fillna(df["x"].mean())
df["x_z"] = (df["x"] - df["x"].mean()) / df["x"].std()
df["lead_signal"] = df["fraud"].shift(-1)
city_target_mean = df.groupby("city")["fraud"].mean()
df["city_te"] = df["city"].map(city_target_mean)
selector = SelectKBest(k=12)
X = selector.fit_transform(df.drop(columns=["fraud"]), df["fraud"])

search = GridSearchCV(RandomForestClassifier(), {"max_depth": [3, 6]}, cv=5)
search.fit(X, df["fraud"])

ordered = df.sort_values("event_date")
X_train, X_test, y_train, y_test = train_test_split(
    ordered.drop(columns=["fraud"]), ordered["fraud"], random_state=0
)
scaler = StandardScaler()
X_train_s = scaler.fit_transform(X_train)
X_test_s = scaler.fit_transform(X_test)
search.fit(X_test, y_test)

kf = GroupKFold(n_splits=5)
for train_idx, valid_idx in kf.split(X_train, y_train):
    pass
`;
  const rep = auditMlCodeFiles([{ name: "advanced_leaks.py", content: leakyAdvanced }], "test");
  const rules = new Set(rep.findings.map((f) => f.rule));
  for (const expected of [
    "fillna_before_split",
    "manual_scale_before_split",
    "future_target_shift",
    "target_encode_before_split",
    "presplit_feature_selection",
    "tuning_before_split",
    "temporal_split_shuffle",
    "fit_on_eval_data",
    "tuning_on_test_data",
    "group_cv_missing_groups",
  ]) {
    assert.ok(rules.has(expected), `Expected rule ${expected}, got ${[...rules].join(", ")}`);
  }

  // Outside-CV preprocessing & resampling leakage:
  const cvLeak = `
from sklearn.preprocessing import StandardScaler
from imblearn.over_sampling import SMOTE
from sklearn.model_selection import cross_val_score
from sklearn.linear_model import LogisticRegression
X_s = StandardScaler().fit_transform(X)
X_r, y_r = SMOTE().fit_resample(X_s, y)
scores = cross_val_score(LogisticRegression(), X_r, y_r, cv=5)
`;
  const cvRep = auditMlCodeFiles([{ name: "cv_leak.py", content: cvLeak }], "test");
  const cvRules = new Set(cvRep.findings.map((f) => f.rule));
  assert.ok(cvRules.has("preprocess_outside_cv"));
  assert.ok(cvRules.has("resample_outside_cv"));

  // Out-of-order Jupyter notebook execution:
  const nb = JSON.stringify({
    cells: [
      { cell_type: "code", execution_count: 1, source: ["import pandas as pd\n"] },
      { cell_type: "code", execution_count: 5, source: ["x = 1\n"] },
      { cell_type: "code", execution_count: 3, source: ["y = x + 1\n"] },
    ],
  });
  const nbRep = auditMlCodeFiles([{ name: "analysis.ipynb", content: nb }], "test");
  assert.ok(nbRep.findings.some((f) => f.rule === "notebook_out_of_order_execution"));

  // Clean Pipeline + post-split fit/transform + shuffle=False + groups= must emit 0 findings:
  const cleanCode = `
import pandas as pd
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.model_selection import train_test_split, GroupKFold, cross_val_score
from sklearn.linear_model import LogisticRegression

df = pd.read_csv("data.csv")
ordered = df.sort_values("event_date")
X_train, X_test, y_train, y_test = train_test_split(
    ordered.drop(columns=["y"]), ordered["y"], shuffle=False, test_size=0.2
)
scaler = StandardScaler()
X_train_s = scaler.fit_transform(X_train)
X_test_s = scaler.transform(X_test)
pipe = Pipeline([("sc", StandardScaler()), ("clf", LogisticRegression())])
scores = cross_val_score(pipe, X_train, y_train, cv=5)
gkf = GroupKFold(n_splits=5)
for tr, va in gkf.split(X_train, y_train, groups=groups_train):
    pass
`;
  const cleanRep = auditMlCodeFiles([{ name: "clean.py", content: cleanCode }], "test");
  assert.equal(
    cleanRep.findings.length,
    0,
    `Expected 0 findings on clean ML pipeline, got: ${JSON.stringify(cleanRep.findings)}`,
  );
});

test("ElectionForensics.jl: Rozenas coarse fractions, calibrated last-digit guards, resampled Benford, and Klimek fingerprint", () => {
  assert.equal(coarseFractions(10).length, 31);

  // Synthetic fabricated counts heavily concentrated on exact 1/2, 2/3, 3/4, 4/5:
  const fabTotals = Array.from({ length: 120 }, (_, i) => 200 + (i % 6) * 60);
  const fabCounts = fabTotals.map((n, i) =>
    i % 3 === 0 ? Math.round(n * 0.5) : i % 3 === 1 ? Math.round((n * 3) / 4) : Math.round((n * 2) / 3),
  );
  const rozFab = rozenasCoarseFractionTest(fabCounts, fabTotals, { replicates: 199, seed: 42 });
  assert.ok(rozFab !== null);
  assert.ok(rozFab.pValue < 0.02, `Expected significant Rozenas p < 0.02 on exact-fraction fraud, got ${rozFab.pValue}`);

  // Clean smooth counts must NOT reject:
  const cleanTotals = Array.from({ length: 120 }, (_, i) => 317 + i * 7);
  const cleanCounts = cleanTotals.map((n, i) => Math.floor(n * (0.37 + 0.21 * Math.sin(i * 0.7))));
  const rozClean = rozenasCoarseFractionTest(cleanCounts, cleanTotals, { replicates: 199, seed: 42 });
  assert.ok(rozClean !== null && rozClean.pValue > 0.05);

  // Calibrated last-digit guard flags narrow-dispersion SD < 40 as nullValid=false:
  const narrow = Array.from({ length: 100 }, (_, i) => 15 + (i % 10));
  const narrowRes = calibratedLastDigitTest(narrow, { position: "last" });
  assert.ok(narrowRes !== null && narrowRes.nullValid === false);

  // Penultimate digit guard flags < 2 decades span as nullValid=false:
  const narrowPenult = Array.from({ length: 120 }, (_, i) => 150 + i * 3);
  const penRes = calibratedLastDigitTest(narrowPenult, { position: "penultimate" });
  assert.ok(penRes !== null && penRes.nullValid === false);

  // Wide fabricated 0/5 last-digit excess is valid and significant:
  const wideZeroFive = Array.from({ length: 200 }, (_, i) => 100 + i * 5);
  const zfRes = calibratedLastDigitTest(wideZeroFive, { position: "last" });
  assert.ok(zfRes !== null && zfRes.nullValid === true && zfRes.freq05 === 1 && zfRes.pValue < 0.001);
  assert.equal(zfRes.designEffect, 1);
  assert.equal(zfRes.effectiveN, 200);

  // Panel-repeated long-format counts (same 400 clean counts repeated 5x across estimators):
  // Raw Pearson chi2 inflates 5x, but Rao-Scott DEFF adjustment prevents false positives.
  const basePanel = Array.from({ length: 400 }, (_, i) => 120 + ((i * 73 + 19) % 850));
  // Bias 18 of the 400 base values slightly to simulate natural sample fluctuation (~chi2=10)
  for (let i = 0; i < 18; i++) basePanel[i] = 200 + i * 10;
  const panelRepeated = basePanel.flatMap((v) => [v, v, v, v, v]);
  const panelRes = calibratedLastDigitTest(panelRepeated, { position: "last" });
  assert.ok(panelRes !== null && panelRes.designEffect >= 5);
  assert.ok(
    panelRes.rawChi2 > 33.72 && panelRes.pValue > 1e-4,
    `Expected Rao-Scott DEFF to suppress 5x panel inflation (rawChi2=${panelRes.rawChi2}, adjChi2=${panelRes.chi2}, p=${panelRes.pValue})`,
  );

  // Floor-spiked Monte Carlo counts (hard lower bound at 50 + smooth interior counts):
  const mcCounts = [
    ...Array.from({ length: 240 }, () => 50),
    ...Array.from({ length: 1200 }, (_, i) => 51 + ((i * 53 + 7) % 620)),
  ];
  const mcRes = calibratedLastDigitTest(mcCounts, { position: "last" });
  assert.ok(mcRes !== null && mcRes.designEffect > 20);
  assert.ok(
    mcRes.rawChi2 > 33.72 && mcRes.pValue > 1e-4,
    `Expected Rao-Scott DEFF to suppress floor-spike FP (rawChi2=${mcRes.rawChi2}, adjChi2=${mcRes.chi2}, p=${mcRes.pValue})`,
  );

  // Resampled 2nd-digit Benford stays calibrated on homogeneous clean counts where asymptotic 2BL over-rejects:
  const homog = Array.from({ length: 150 }, (_, i) => 410 + ((i * 37) % 180));
  const ben = resampledBenfordTest(homog, { digit: 2, replicates: 199, seed: 7 });
  assert.ok(ben !== null && ben.pValueResampled > 0.05);

  // Klimek log vote-rate fingerprint:
  const elec = Array.from({ length: 60 }, () => 1000);
  const win = Array.from({ length: 60 }, (_, i) => 350 + Math.round(80 * Math.sin(i)));
  const fp = klimekFingerprint(win, elec);
  assert.ok(fp !== null && Number.isFinite(fp.skewness) && fp.kurtosis > 1);
});

test("mofchecker: pure-TS CIF parser and periodic overlap / overcoordinated H & C / floating atom checks", () => {
  // Clean methane in a 10x10x10 A cubic box (C at center, 4 H at tetrahedral ~1.09 A):
  const cleanCif = `
data_clean_ch4
_cell_length_a 10.000(1)
_cell_length_b 10.000
_cell_length_c 10.000
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
_atom_site_occupancy
C1 C 0.5000 0.5000 0.5000 1.0
H1 H 0.5629 0.5629 0.5629 1.0
H2 H 0.4371 0.4371 0.5629 1.0
H3 H 0.4371 0.5629 0.4371 1.0
H4 H 0.5629 0.4371 0.4371 1.0
`;
  const parsed = parseCifStructure(cleanCif);
  assert.ok(parsed !== null && parsed.atoms.length === 5);
  const cleanRes = checkCifSanity(cleanCif);
  assert.ok(cleanRes !== null);
  assert.equal(cleanRes.overlappingPairs.length, 0);
  assert.equal(cleanRes.overcoordinatedH.length, 0);
  assert.equal(cleanRes.overcoordinatedC.length, 0);
  assert.equal(cleanRes.floatingAtoms.length, 0);
  assert.equal(auditCifFile({ name: "clean_ch4.cif", content: cleanCif }).length, 0);

  // Broken CIF: overlapping C-C (0.40 A < 0.76 A), 5-bonded C, overcoordinated H, floating Ar:
  const brokenCif = `
data_broken
_cell_length_a 10.0
_cell_length_b 10.0
_cell_length_c 10.0
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
C1 C 0.500 0.500 0.500
C2 C 0.540 0.500 0.500
H1 H 0.520 0.560 0.500
H2 H 0.430 0.500 0.500
H3 H 0.500 0.430 0.500
H4 H 0.500 0.500 0.430
H5 H 0.500 0.500 0.570
O1 O 0.100 0.100 0.100
`;
  const findings = auditCifFile({ name: "broken.cif", content: brokenCif });
  const rules = new Set(findings.map((f) => f.rule));
  assert.ok(rules.has("cif_atomic_overlap"), "Must catch 0.40 A C-C overlap");
  assert.ok(rules.has("cif_overcoordinated_hydrogen"), "Must catch H within 1.20 A of 2 carbons");
  assert.ok(rules.has("cif_overcoordinated_carbon"), "Must catch CN > 4 carbon");
  assert.ok(rules.has("cif_floating_atom"), "Must catch unbonded floating O1");

  // Partial-occupancy disordered CIF must be skipped cleanly (0 FPs):
  const disordered = cleanCif.replace("1.0", "0.5");
  assert.equal(auditCifFile({ name: "disordered.cif", content: disordered }).length, 0);
});
