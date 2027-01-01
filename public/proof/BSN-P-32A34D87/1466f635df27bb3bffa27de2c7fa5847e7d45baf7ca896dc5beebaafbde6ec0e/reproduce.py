import csv
import hashlib
import math
import sys
from statistics import NormalDist

z = NormalDist().inv_cdf(0.95)
names = ["plasma", "bone", "brain", "liver", "kidney", "spleen"]
div = [0.27 * (1.0 - 0.3846), 0.1777778 * 1.35 * 1000.0, 380.0, 130.0, 25.0, 9.5]
fitted_sd = [0.6, 0.8, 1.1, 0.8, 0.8, 0.8]

for release, amounts in [
    ("model_018_2025", [0.909, 240.0, 69.42, 64.56, 11.23, 4.487]),
    ("model_020_2026", [0.4 * 0.909, 240.0, 69.54, 64.61, 11.23, 4.484]),
]:
    print(release, "birth: median, code_p95, branch3_p95, fitted_p95")
    for name, amt, denom, width in zip(names, amounts, div, fitted_sd):
        med = amt / denom
        vals = [med * math.exp(z * s) for s in (0.0, 0.6, 0.6 if name == "plasma" else 0.8, width)]
        print(f"  {name:7s} " + " ".join(f"{v:.4f}" for v in vals))

r9 = 3.327654 / (0.4 * 0.909 / div[0])
r9_brain_fit = r9 ** (1.1 / 0.6)
print(f"infant_9_ratio_code={r9:.6f} (+{(r9 - 1.0) * 100:.1f}%) brain_fit={r9_brain_fit:.6f} (+{(r9_brain_fit - 1.0) * 100:.1f}%)")
print(f"brain_log_variance_reduction={(1.0 - (0.6 ** 2) / (1.1 ** 2)) * 100:.1f}%")

g2 = 950.0 + (1180.0 - 950.0) * (2.0 - 1.0) / (5.0 - 1.0)
for label, published, mass, grams in [
    ("vaccines_0_2y", 0.179, 69.54, g2),
    ("vaccines_9_10y", 0.227, 69.54, 1220.0),
    ("vaccines_20x_6m", 0.309, 69.54, 665.0),
    ("scit_age_10", 0.230, 69.42, 1220.0),
]:
    floor_code = mass * math.exp(z * 0.6) / grams
    floor_fit = mass * math.exp(z * 1.1) / grams
    p = NormalDist().cdf(math.log((published + 0.0005) * grams / mass) / 1.1)
    tail_prob = sum(math.comb(500, j) * (p ** j) * ((1.0 - p) ** (500 - j)) for j in range(475, 501))
    print(f"  {label:16s} published={published:.3f} code_floor={floor_code:.4f} fit_floor={floor_fit:.4f} binom_upper={tail_prob:.3e}")

rows = [
    "spleen;Rahil-Khazen et al. 2002;Rahil-K. '02;30 (17f, 13m);Median 69 (17-96) y;;0,14;;0,066-2,4;yes;keine Umrechnung (Angabe in ww)",
    'spleen;Roider and Drasch 1999;Roider \'99;"140 (De; Bayern)";21 bis >81;;0,29;;0,05-2,47;yes;keine Umrechnung (Angabe in ww)',
    'muscle;Rahil-Khazen et al. 2002;Rahil-K. \'02;30 (17f, 13m);Median 69 (17-96) y;;0,14;;0,066-2,4;yes;"keine Umrechnung (Angabe in ww)"',
]
if len(sys.argv) > 1:
    with open(sys.argv[1], encoding="latin1") as fh:
        rows = [line for idx, line in enumerate(fh, 1) if idx in (34, 35, 37)]
spleen_row, control_row, muscle_row = csv.reader(rows, delimiter=";")
sig = lambda row: hashlib.sha256(chr(31).join(row[1:]).encode()).hexdigest()
assert [spleen_row[0], control_row[0], muscle_row[0]] == ["spleen", "spleen", "muscle"]
assert spleen_row[1:] == muscle_row[1:] and sig(spleen_row) == sig(muscle_row) != sig(control_row)
print("csv_rows_34_37_fields_2_11_sha256=" + sig(spleen_row))
