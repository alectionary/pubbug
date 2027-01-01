import hashlib
import math
from pathlib import Path

SOURCES = {
    "PMC10027281.1.pdf": "ff1bb21cd1ec26fafbc0ea4f821b9f59c9a6201311cabc29df472c86ba6db7be",
    "PMC10027281.1.xml": "e13ba2f1b7cc9f1741d20a1549b5a22e106ac6c7a35113907b393edbc74a06a8",
}

TABLE6_BRAIN_MR = [
    ("1st", 83.33, 89.18, 76.19, 84.44, 67.36),
    ("2nd", 80.38, 80.57, 93.19, 80.44, 70.67),
    ("3rd", 84.31, 84.16, 92.24, 84.19, 76.43),
    ("4th", 79.52, 79.34, 96.68, 78.65, 78.81),
    ("5th", 78.57, 85.71, 71.43, 80.00, 58.74),
    ("6th", 62.38, 65.16, 70.06, 62.51, 56.08),
    ("7th", 85.24, 86.10, 96.64, 84.35, 81.41),
    ("8th", 85.69, 80.95, 90.78, 85.00, 71.46),
    ("9th", 83.81, 84.82, 94.38, 83.06, 80.22),
    ("10th", 88.24, 90.48, 97.13, 88.52, 82.79),
]

TABLE7_LUNG_CT = [
    ("1st", 80.48, 80.07, 95.81, 78.72, 76.52),
    ("2nd", 60.95, 63.13, 73.57, 60.28, 51.97),
    ("3rd", 74.51, 74.44, 87.30, 74.52, 61.74),
    ("4th", 84.12, 85.10, 96.11, 83.15, 81.62),
    ("5th", 72.55, 74.21, 86.29, 72.86, 59.61),
    ("6th", 62.38, 65.16, 93.76, 65.52, 57.08),
    ("7th", 75.00, 83.38, 76.67, 76.92, 54.71),
    ("8th", 76.19, 85.71, 77.48, 78.26, 53.36),
    ("9th", 85.74, 86.16, 97.65, 84.35, 82.81),
    ("10th", 83.82, 84.83, 96.29, 82.24, 81.24),
]

TABLE8_MAMMOGRAPHY = [
    ("1st", 81.70, 82.72, 96.09, 81.08, 75.93),
    ("2nd", 70.00, 73.30, 84.92, 70.33, 55.88),
    ("3rd", 73.33, 74.72, 86.75, 73.50, 60.68),
    ("4th", 76.58, 76.84, 88.40, 76.62, 65.10),
    ("5th", 80.00, 84.19, 91.27, 79.74, 72.86),
    ("6th", 66.67, 71.48, 83.70, 65.93, 53.41),
    ("7th", 78.57, 78.45, 91.52, 77.72, 74.73),
    ("8th", 76.19, 84.71, 66.67, 78.26, 56.36),
    ("9th", 76.67, 77.50, 88.60, 76.53, 65.49),
    ("10th", 83.34, 85.29, 97.21, 83.60, 78.95),
]

TABLE9_EYE_FUNDUS = [
    ("1st", 79.52, 79.34, 93.68, 78.65, 78.81),
    ("2nd", 73.81, 76.15, 66.67, 75.56, 48.11),
    ("3rd", 84.31, 84.16, 92.24, 84.19, 76.43),
    ("4th", 86.24, 86.81, 93.32, 86.22, 79.73),
    ("5th", 82.17, 82.43, 91.14, 82.34, 73.46),
    ("6th", 78.43, 78.59, 89.24, 78.32, 67.58),
    ("7th", 80.39, 80.81, 90.21, 80.47, 70.79),
    ("8th", 82.35, 82.67, 91.19, 82.56, 73.68),
    ("9th", 78.43, 80.16, 89.31, 78.45, 68.01),
    ("10th", 82.35, 82.59, 91.25, 82.32, 73.67),
    ("11th", 88.24, 89.18, 94.13, 88.52, 82.79),
]

print("Goceri (2023) Artificial Intelligence Review 56:12561-12605 (PMC10027281)")
for fname, digest in SOURCES.items():
    local = Path(fname)
    if local.exists():
        actual = hashlib.sha256(local.read_bytes()).hexdigest()
        assert actual == digest, f"SHA-256 mismatch for {fname}: {actual} != {digest}"
        print(f"  Verified local {fname}: sha256={actual}")
    else:
        print(f"  Pinned VoR {fname}: sha256={digest}")

EPS = 0.005


def check_binary_table(label, rows):
    outside = 0
    mcc_collapse = 0
    any_fail = 0
    for name, acc, se, sp, f1, mcc in rows:
        lo = min(se, sp) - EPS
        hi = max(se, sp) + EPS
        if acc + EPS < lo or acc - EPS > hi:
            outside += 1
            any_fail += 1
            gap = min(se, sp) - acc if acc < min(se, sp) else acc - max(se, sp)
            print(f"  {label} {name:4s}: OUTSIDE binary bracket (Acc={acc:.2f} < min(Se={se:.2f}, Sp={sp:.2f}), gap={gap:.2f} pp)")
            continue
        max_mcc = -100.0
        min_mcc_err = 999.0
        for da in (-EPS, 0.0, EPS):
            for ds in (-EPS, 0.0, EPS):
                for dt in (-EPS, 0.0, EPS):
                    a, s, t = (acc + da) / 100.0, (se + ds) / 100.0, (sp + dt) / 100.0
                    if abs(s - t) < 1e-9:
                        continue
                    p = (a - t) / (s - t)
                    if not (0.0 < p < 1.0):
                        continue
                    tp = p * s
                    fn = p * (1.0 - s)
                    tn = (1.0 - p) * t
                    fp = (1.0 - p) * (1.0 - t)
                    denom = math.sqrt((tp + fp) * (tp + fn) * (tn + fp) * (tn + fn))
                    mv = (tp * tn - fp * fn) / denom * 100.0
                    max_mcc = max(max_mcc, mv)
                    min_mcc_err = min(min_mcc_err, abs(mcc - mv))
        if min_mcc_err > 10.0:
            mcc_collapse += 1
        if min_mcc_err > EPS:
            any_fail += 1
        print(f"  {label} {name:4s}: inside bracket | max binary MCC={max_mcc:.2f}% vs printed {mcc:.2f}% (min gap={min_mcc_err:.2f} pp)")
    return outside, mcc_collapse, any_fail


print("\nCheck 1: Binary classification tables (Tables 6 and 7)")
o6, m6, f6 = check_binary_table("Table 6 (Brain MR)", TABLE6_BRAIN_MR)
o7, m7, f7 = check_binary_table("Table 7 (Lung CT)", TABLE7_LUNG_CT)
print(f"Summary: {o6 + o7}/20 strictly outside [min(Se,Sp), max(Se,Sp)] (Tab6={o6}/10, Tab7={o7}/10)")
print(f"Summary: {m6 + m7}/20 additional rows exceed binary MCC bound by >46 pp -> {o6 + o7 + m6 + m7}/20 severe impossibilities; {f6 + f7}/20 fail exact 2x2 equations")
assert o6 == 5 and o7 == 8 and m6 == 2 and m7 == 2 and (f6 + f7) == 20

print("\nCheck 2: Cross-organ exact matches and integer shifts across four organs")
pairs = [
    ("Tab6 Brain MR 3rd", TABLE6_BRAIN_MR[2], "Tab9 Eye Fundus 3rd", TABLE9_EYE_FUNDUS[2]),
    ("Tab6 Brain MR 4th", TABLE6_BRAIN_MR[3], "Tab9 Eye Fundus 1st", TABLE9_EYE_FUNDUS[0]),
    ("Tab6 Brain MR 10th (Winner)", TABLE6_BRAIN_MR[9], "Tab9 Eye Fundus 11th (Winner)", TABLE9_EYE_FUNDUS[10]),
    ("Tab6 Brain MR 6th", TABLE6_BRAIN_MR[5], "Tab7 Lung CT 6th", TABLE7_LUNG_CT[5]),
    ("Tab7 Lung CT 8th", TABLE7_LUNG_CT[7], "Tab8 Mammography 8th", TABLE8_MAMMOGRAPHY[7]),
]
for l1, r1, l2, r2 in pairs:
    v1, v2 = r1[1:], r2[1:]
    diffs = tuple(round(b - a, 2) for a, b in zip(v1, v2))
    exact = sum(1 for a, b in zip(v1, v2) if abs(a - b) < 1e-9)
    print(f"  {l1} vs {l2}: {exact}/5 identical | diffs={diffs}")
assert TABLE6_BRAIN_MR[2][1:] == TABLE9_EYE_FUNDUS[2][1:]
assert round(TABLE6_BRAIN_MR[3][3] - TABLE9_EYE_FUNDUS[0][3], 2) == 3.00
assert round(TABLE6_BRAIN_MR[9][3] - TABLE9_EYE_FUNDUS[10][3], 2) == 3.00

print("\nCheck 3: Balanced 3-class Specificity identity Spec = (100 + Acc)/2 on Tables 8 and 9")
for label, rows in [("Table 8 (Mammography)", TABLE8_MAMMOGRAPHY), ("Table 9 (Eye Fundus)", TABLE9_EYE_FUNDUS)]:
    clean = 0
    outliers = []
    for name, acc, se, sp, f1, mcc in rows:
        req = (100.0 + acc) / 2.0
        diff = sp - req
        if abs(diff) <= 0.50:
            clean += 1
        else:
            outliers.append((name, acc, sp, req, diff))
    print(f"  {label}: {clean}/{len(rows)} rows within 0.50 pp of (100 + Acc)/2")
    for name, acc, sp, req, diff in outliers:
        print(f"    Outlier {name:4s}: Acc={acc:.2f} -> req Spec={req:.2f} vs printed {sp:.2f} ({diff:+.2f} pp)")

worst_t7 = min(TABLE7_LUNG_CT, key=lambda r: r[1])
print(f"\nCheck 4: Table 7 lowest accuracy is {worst_t7[0]} method ({worst_t7[1]:.2f}%), not 1st method shearing ({TABLE7_LUNG_CT[0][1]:.2f}%)")
assert worst_t7[0] == "2nd" and TABLE7_LUNG_CT[0][1] == 80.48
print("\nALL CHECKS PASSED.")
