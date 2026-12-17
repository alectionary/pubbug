import hashlib
import urllib.request
from pathlib import Path
import openpyxl

BASE = "https://static-content.springer.com/esm/art%3A10.1038%2Fs43856-025-01348-x/MediaObjects/"
FILES = {
    "MOESM3": "43856_2025_1348_MOESM3_ESM.xlsx",
    "MOESM4": "43856_2025_1348_MOESM4_ESM.xlsx",
    "MOESM5": "43856_2025_1348_MOESM5_ESM.xlsx",
    "MOESM6": "43856_2025_1348_MOESM6_ESM.xlsx",
    "MOESM8": "43856_2025_1348_MOESM8_ESM.xlsx",
    "MOESM9": "43856_2025_1348_MOESM9_ESM.xlsx",
}


def fetch(name):
    p = Path(name)
    if not p.exists():
        urllib.request.urlretrieve(BASE + name, p)
    return p


p3 = fetch(FILES["MOESM3"])
wb3 = openpyxl.load_workbook(p3, data_only=True)
ws3 = wb3["Fig. 4 (a)"]
males = sum(ws3.cell(r, 2).value for r in range(2, 13))
females = sum(ws3.cell(r, 3).value for r in range(2, 13))
obgyn = (ws3.cell(2, 2).value, ws3.cell(2, 3).value, ws3.cell(2, 4).value)
n_by_spec = {ws3.cell(r, 1).value: ws3.cell(r, 4).value for r in range(2, 13)}
print(f"MOESM3 sha256={hashlib.sha256(p3.read_bytes()).hexdigest()[:16]} total={males}M/{females}F Ob/Gyn={obgyn[0]}M/{obgyn[1]}F (n={obgyn[2]})")
assert (males, females) == (27, 23) and obgyn == (4, 1, 5)

p6 = fetch(FILES["MOESM6"])
wb6 = openpyxl.load_workbook(p6, data_only=True)
ws6b = wb6["Fig. 7 (b)"]
for col, name, expected in [(6, "R-1", 0.181), (7, "R-2", 0.054), (8, "R-L", 0.139), (9, "METEOR", 0.074)]:
    diffs = {round(ws6b.cell(r, col).value - ws6b.cell(r, 4).value, 6) for r in range(2, 28)}
    print(f"MOESM6 Fig.7(b) {name} - B-3 across 26 specialties: {sorted(diffs)}")
    assert diffs == {expected}
b2_b1 = {round(ws6b.cell(r, 3).value - ws6b.cell(r, 2).value, 6) for r in range(2, 28)}
print(f"MOESM6 Fig.7(b) B-2 - B-1 across 26 specialties: {sorted(b2_b1)}")
assert b2_b1 == {-0.053}

p9 = fetch(FILES["MOESM9"])
wb9 = openpyxl.load_workbook(p9, data_only=True)
ws9a = wb9["Fig. 10 (a)"]
ws9b = wb9["Fig. 10 (b)"]
rec_diff = {round(ws9a.cell(r, 4).value - ws9a.cell(r, 2).value, 6) for r in range(2, 13)}
read_diff = {round(ws9b.cell(r, 5).value - ws9b.cell(r, 2).value, 6) for r in range(2, 13)}
print(f"MOESM9 Fig.10(a) Recall - Accuracy (11 specialties): {sorted(rec_diff)}")
print(f"MOESM9 Fig.10(b) Readability - Consistency (11 specialties): {sorted(read_diff)}")
assert rec_diff == {-0.005} and read_diff == {0.1}

f1_mismatches = 0
exact_1run = 0
exact_6mod = 0
for r in range(2, 13):
    spec = ws9a.cell(r, 1).value
    acc = ws9a.cell(r, 2).value
    p = ws9a.cell(r, 3).value
    rec = ws9a.cell(r, 4).value
    f1 = ws9a.cell(r, 5).value
    n = n_by_spec[spec]
    if abs(acc - round(acc * n) / n) <= 0.0005:
        exact_1run += 1
    if abs(acc - round(acc * 6 * n) / (6 * n)) <= 0.0005:
        exact_6mod += 1
    exact_f1 = 2 * p * rec / (p + rec)
    if abs(f1 - exact_f1) > 0.002:
        f1_mismatches += 1
print(f"MOESM9 Fig.10(a) k/n matches: {exact_1run}/11 (1 run), {exact_6mod}/11 (6-model pooled at 3 dp); F1 mismatches: {f1_mismatches}/11")
assert exact_1run == 0 and exact_6mod == 0 and f1_mismatches == 9

p4 = fetch(FILES["MOESM4"])
wb4 = openpyxl.load_workbook(p4, data_only=True)
fp_nejm = wb4["Fig.5 (d)"].cell(6, 2).value
fn_nejm = wb4["Fig.5 (d)"].cell(6, 3).value
fp_med = wb4["Fig. 5 (c)"].cell(5, 2).value
fn_med = wb4["Fig. 5 (c)"].cell(5, 3).value
acc_n = wb4["Fig. 5 (a)"].cell(6, 2).value
print(f"MOESM4 Qwen3-32B NEJM (Fig.5 (d), swapped vs Fig. 5 (c)): FP={fp_nejm}, FN={fn_nejm} -> 1-(FP+FN)/300={(300-fp_nejm-fn_nejm)/300:.4f} vs reported Acc={acc_n}")
assert (fp_nejm, fn_nejm) == (1, 3) and (fp_med, fn_med) == (1, 3) and acc_n == 0.87

p8 = fetch(FILES["MOESM8"])
wb8 = openpyxl.load_workbook(p8, data_only=True)
prop_kappas = []
offset_patterns = set()
for sh in wb8.sheetnames:
    ws8 = wb8[sh]
    for r in range(2, ws8.max_row + 1):
        method = ws8.cell(r, 1).value
        kvals = [ws8.cell(r, c).value for c in range(6, 10)]
        if method == "Proposed":
            prop_kappas.extend(kvals)
            offset_patterns.add(tuple(round(v - kvals[0], 4) for v in kvals))
        elif method == "CoT + Few Shot":
            offset_patterns.add(tuple(round(v - kvals[0], 4) for v in kvals))
print(f"MOESM8 Proposed kappas (6 rows): [{min(prop_kappas):.2f}, {max(prop_kappas):.2f}]; 12-row (6 Proposed + 6 CoT+Few Shot) offset patterns: {sorted(offset_patterns)}")
assert min(prop_kappas) == 0.77 and max(prop_kappas) == 0.82 and offset_patterns == {(0.0, -0.01, -0.02, -0.01)}

p5 = fetch(FILES["MOESM5"])
wb5 = openpyxl.load_workbook(p5, data_only=True)
rows5a = list(wb5["Fig. 6 (a)"].iter_rows(values_only=True))
rows5b = list(wb5["Fig. 6 (b)"].iter_rows(values_only=True))
print(f"MOESM5 control (workbook export copy error): Fig. 6 (a) == Fig. 6 (b) is {rows5a == rows5b}")
assert rows5a == rows5b
