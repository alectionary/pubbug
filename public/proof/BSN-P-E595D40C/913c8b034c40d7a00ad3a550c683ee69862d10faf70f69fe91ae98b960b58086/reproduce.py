import hashlib
import math
import urllib.request
from collections import Counter
from pathlib import Path
import openpyxl
from scipy import stats

BASE = "https://cdn.elifesciences.org/articles/95106/"
FILES = [
    "elife-95106-fig1-figsupp2-data1-v2.xlsx",
    "elife-95106-fig2-data1-v2.xlsx",
    "elife-95106-fig2-figsupp1-data1-v2.xlsx",
    "elife-95106-fig3-data1-v2.xlsx",
    "elife-95106-fig4-figsupp1-data1-v2.xlsx",
    "elife-95106-fig5-data1-v2.xlsx",
    "elife-95106-fig5-figsupp1-data1-v2.xlsx",
    "elife-95106-fig6-data1-v2.xlsx",
    "elife-95106-fig6-figsupp1-data1-v2.xlsx",
    "elife-95106-fig8-data1-v2.xlsx",
]


def fetch(name):
    p = Path(name)
    if not p.exists():
        urllib.request.urlretrieve(BASE + name, p)
    return p


def frac_digits(ws, r1, r2, c1, c2):
    out = []
    for r in range(r1, r2 + 1):
        for c in range(c1, c2 + 1):
            v = ws.cell(r, c).value
            if isinstance(v, float) and not isinstance(v, bool) and v != 1.0:
                s = repr(v)
                if "e" not in s.lower() and "." in s:
                    out.extend(s.split(".")[1].rstrip("0"))
    return out


RANGES = [
    ("elife-95106-fig1-figsupp2-data1-v2.xlsx", "S1G", 1, 6, 3, 5),
    ("elife-95106-fig2-data1-v2.xlsx", "2A", 2, 4, 2, 4),
    ("elife-95106-fig2-data1-v2.xlsx", "2C", 2, 4, 1, 4),
    ("elife-95106-fig2-figsupp1-data1-v2.xlsx", "S2B", 2, 4, 2, 4),
    ("elife-95106-fig2-figsupp1-data1-v2.xlsx", "S2C", 2, 4, 1, 3),
    ("elife-95106-fig3-data1-v2.xlsx", "3D", 2, 4, 1, 6),
    ("elife-95106-fig3-data1-v2.xlsx", "3E", 2, 4, 2, 5),
    ("elife-95106-fig3-data1-v2.xlsx", "3E", 2, 4, 9, 12),
    ("elife-95106-fig3-data1-v2.xlsx", "3F", 2, 4, 2, 5),
    ("elife-95106-fig3-data1-v2.xlsx", "3G", 2, 4, 2, 3),
    ("elife-95106-fig4-figsupp1-data1-v2.xlsx", "S4D", 2, 4, 1, 6),
    ("elife-95106-fig5-figsupp1-data1-v2.xlsx", "S5B", 2, 8, 5, 10),
]

all_d = []
for fn, sh, r1, r2, c1, c2 in RANGES:
    wb = openpyxl.load_workbook(fetch(fn), data_only=True)
    all_d.extend(frac_digits(wb[sh], r1, r2, c1, c2))
cnt = Counter(all_d)
obs = [cnt.get(str(d), 0) for d in range(10)]
k = sum(cnt.get(d, 0) for d in "34789")
n = len(all_d)
p_binom = stats.binomtest(k, n, 0.5, alternative="greater").pvalue
print(f"11 full sheets pooled: {k}/{n} ({100*k/n:.2f}%) digits in {{3,4,7,8,9}}, p={p_binom:.2e}, counts={obs}")
assert k / n > 0.84 and n > 1200

ws_s1h = openpyxl.load_workbook(fetch("elife-95106-fig1-figsupp2-data1-v2.xlsx"), data_only=True)["S1H"]
s1h_int = 0
for r in range(2, 10):
    for j in range(3):
        diff = ws_s1h.cell(r, 5 + j).value - ws_s1h.cell(r, 11 + j).value
        if abs(diff - round(diff)) < 1e-6:
            s1h_int += 1
print(f"Fig. S1H (MDAMB231 vs MRC5): {s1h_int}/24 cells differ by exact integers")
assert s1h_int == 24

ws_5e = openpyxl.load_workbook(fetch("elife-95106-fig5-data1-v2.xlsx"), data_only=True)["5E"]
f5e_int = 0
for r in range(2, 10):
    for j in range(3):
        diff = ws_5e.cell(r, 8 + j).value - ws_5e.cell(r, 24 + j).value
        if abs(diff - round(diff)) < 1e-6:
            f5e_int += 1
print(f"Fig. 5E (Flag-TRF2-293R vs ac-p300-ctrl): {f5e_int}/24 cells differ by exact integers")
assert f5e_int == 24

ws_6d = openpyxl.load_workbook(fetch("elife-95106-fig6-data1-v2.xlsx"), data_only=True)["6D"]
ws_s6b = openpyxl.load_workbook(fetch("elife-95106-fig6-figsupp1-data1-v2.xlsx"), data_only=True)["S6B"]
g6d = [[round(ws_6d.cell(r, c).value, 6) for c in range(20, 23)] for r in range(2, 5)]
gs6b = [[round(ws_s6b.cell(r, c).value, 6) for c in range(5, 8)] for r in range(2, 5)]
print(f"Fig. 6D (IL6/IL8/TNF) == Fig. S6B (IL2/IL6/TNF): {g6d == gs6b}")
assert g6d == gs6b

ws_3g = openpyxl.load_workbook(fetch("elife-95106-fig3-data1-v2.xlsx"), data_only=True)["3G"]
a3 = [ws_3g.cell(r, 2).value for r in range(2, 5)]
b3 = [ws_3g.cell(r, 3).value for r in range(2, 5)]
t_raw, p_raw = stats.ttest_ind(a3, b3, equal_var=False)
a3_plus1 = [a3[0], a3[1] + 1.0, a3[2]]
t_fix, p_fix = stats.ttest_ind(a3_plus1, b3, equal_var=False)
print(f"Fig. 3G raw Welch t={t_raw:.3f}, P={p_raw:.4f} (vs Prism t=4.994, P=0.0163; B3+1 gives t={t_fix:.3f}, P={p_fix:.4f})")
assert p_raw > 0.12 and abs(p_fix - 0.0163) < 0.0005
