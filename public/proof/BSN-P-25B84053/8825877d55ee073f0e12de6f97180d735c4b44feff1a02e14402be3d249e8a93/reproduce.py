import hashlib
import math
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path
import openpyxl
from scipy.stats import studentized_range

URL = "https://pmc-oa-opendata.s3.amazonaws.com/PMC6728375.1/41467_2019_11978_MOESM4_ESM.xlsx"
EXPECTED_SHA256 = "7ad217cf28d0407870d5370d95d93c4c537535d3a71e6b53d357cf15d21a53cf"
LOCAL = Path("41467_2019_11978_MOESM4_ESM.xlsx")


def fetch():
    if not LOCAL.exists():
        urllib.request.urlretrieve(URL, LOCAL)
    digest = hashlib.sha256(LOCAL.read_bytes()).hexdigest()
    assert digest == EXPECTED_SHA256, f"SHA-256 mismatch: {digest}"
    return LOCAL


def tukey_kramer(groups):
    k = len(groups)
    means = [sum(g) / len(g) for g in groups]
    df = sum(len(g) for g in groups) - k
    msw = sum(sum((x - m) ** 2 for x in g) for g, m in zip(groups, means)) / df
    out = {}
    for i in range(k):
        for j in range(i + 1, k):
            se = math.sqrt(msw * 0.5 * (1 / len(groups[i]) + 1 / len(groups[j])))
            q = abs(means[i] - means[j]) / se
            out[(i, j)] = float(studentized_range.sf(q, k, df))
    return out


path = fetch()
ns = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
with zipfile.ZipFile(path) as zf:
    s5 = ET.fromstring(zf.read("xl/worksheets/sheet5.xml"))
    formulas = []
    for cell in s5.findall(".//m:c", ns):
        f = cell.find("m:f", ns)
        if f is not None:
            v = cell.find("m:v", ns)
            formulas.append((cell.attrib["r"], f.text or "(shared)", v.text if v is not None else ""))
assert len(formulas) == 10
print(f"Live formulas in xl/worksheets/sheet5.xml: {len(formulas)}")
for ref, expr, val in formulas:
    print(f"  {ref}: {expr} -> {val}")

wb = openpyxl.load_workbook(path, data_only=True)
ws5 = wb["Figure 5"]
ws_s4 = wb["Supplementary Figure 4"]
ws_s5 = wb["Supplementary Figure 5"]

cols_21 = [1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15, 17, 18, 19, 20, 21, 22, 23]
c5a = sum(
    1
    for dr, sr, mult in [(8, 4, 1.1), (9, 5, 0.9), (10, 6, 1.1), (11, 7, 0.9)]
    for c in cols_21
    if abs(ws5.cell(dr, c).value - ws5.cell(sr, c).value * mult) < 1e-11
)
c5b = sum(
    1
    for cols, sr in [(range(1, 8), 21), (range(9, 16), 19), (range(17, 24), 17)]
    for c in cols
    if abs(ws5.cell(23, c).value - ws5.cell(sr, c).value * 1.1) < 1e-11
)
c5d = 0
for grp, cols in [("Control", range(1, 6)), ("HYA", range(7, 12)), ("LA", range(13, 18))]:
    for dr, sr, mult in [
        (46, 44, 0.9),
        (47, 45, 0.9),
        (48, 42 if grp == "Control" else 44, 0.9),
        (49, 44 if grp == "Control" else (45 if grp == "HYA" else 47), 1.1),
    ]:
        for c in cols:
            diff = ws5.cell(dr, c).value - ws5.cell(sr, c).value * mult
            if abs(diff) < 1e-9 or abs(diff - round(diff)) < 1e-9:
                c5d += 1

cols_5e = [c for c in range(1, ws5.max_column + 1) if ws5.cell(54, c).value is not None]
c5e = sum(
    1
    for dr, sr in [(59, 57), (60, 58)]
    for c in cols_5e
    if abs((ws5.cell(dr, c).value - ws5.cell(sr, c).value * 0.9) - round(ws5.cell(dr, c).value - ws5.cell(sr, c).value * 0.9)) < 1e-9
)
cols_s4 = [c for c in range(1, ws_s4.max_column + 1) if ws_s4.cell(30, c).value is not None]
cs4 = sum(
    1
    for dr, sr in [(35, 33), (36, 34)]
    for c in cols_s4
    if abs((ws_s4.cell(dr, c).value - ws_s4.cell(sr, c).value * 0.9) - round(ws_s4.cell(dr, c).value - ws_s4.cell(sr, c).value * 0.9)) < 1e-9
)
cs5 = sum(
    1
    for c in range(14, 18)
    for r in range(3, 7)
    if ws_s5.cell(r, c).value == ws_s5.cell(r + 4, c).value
)
total = c5a + c5b + c5d + c5e + cs4 + cs5
assert (c5a, c5b, c5d, c5e, cs4, cs5, total) == (84, 21, 60, 62, 62, 16, 305)
print(f"Scaled/duplicated cells: 5a={c5a}, 5b={c5b}, 5d={c5d}, 5e={c5e}, S4c={cs4}, S5={cs5}, total={total}")

def norm_5b(n):
    rows = list(range(17, 17 + n))
    out = []
    for c0, c120 in [(1, 5), (9, 13), (17, 21)]:
        m0 = sum(ws5.cell(r, c0).value for r in rows) / n
        out.append([100.0 * ws5.cell(r, c120).value / m0 for r in rows])
    return tukey_kramer(out)[(1, 2)]

p5b_6, p5b_7 = norm_5b(6), norm_5b(7)
print(f"Fig. 5b t=120 HYA vs LA: n=6 p={p5b_6:.4f} (printed 0.0597), n=7 p={p5b_7:.4f}")
assert abs(p5b_6 - 0.0597) < 0.0001

for t, cols in [(15, (2, 8, 14)), (30, (3, 9, 15)), (60, (4, 10, 16)), (120, (5, 11, 17))]:
    tk4 = tukey_kramer([[ws5.cell(r, c).value for r in range(42, 46)] for c in cols])
    tk6 = tukey_kramer([[ws5.cell(r, c).value for r in range(42, 48)] for c in cols])
    tk8 = tukey_kramer([[ws5.cell(r, c).value for r in range(42, 50)] for c in cols])
    print(f"Fig. 5d t={t:3d}: HYA vs LA n=4:{tk4[(1,2)]:.4f} n=6:{tk6[(1,2)]:.4f} n=8:{tk8[(1,2)]:.4f} | LA vs Ctrl n=4:{tk4[(0,2)]:.4f} n=6:{tk6[(0,2)]:.4f}")

tk6_5e = tukey_kramer([[ws5.cell(r, c).value for r in range(55, 61)] for c in cols_5e])
tk4_5e = tukey_kramer([[ws5.cell(r, c).value for r in range(55, 59)] for c in cols_5e])
for idx, label in [(8, "HYB 100uM"), (9, "HYB 200uM"), (23, "CLA1 100uM")]:
    print(f"Fig. 5e {label}: n=6 p={tk6_5e[(0, idx)]:.4f} -> n=4 p={tk4_5e[(0, idx)]:.4f}")

tk6_s4 = tukey_kramer([[ws_s4.cell(r, c).value for r in range(31, 37)] for c in cols_s4])
tk4_s4 = tukey_kramer([[ws_s4.cell(r, c).value for r in range(31, 35)] for c in cols_s4])
print(f"Supp. Fig. 4c KetoA 20uM: n=6 p={tk6_s4[(0, 13)]:.4f} -> n=4 p={tk4_s4[(0, 13)]:.4f}")
