import hashlib
import urllib.request
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
import openpyxl

URL = "https://static-content.springer.com/esm/art%3A10.1038%2Fs41467-024-55721-w/MediaObjects/41467_2024_55721_MOESM7_ESM.xlsx"
FILE = Path("41467_2024_55721_MOESM7_ESM.xlsx")
if not FILE.exists():
    urllib.request.urlretrieve(URL, FILE)

print("MOESM7 sha256:", hashlib.sha256(FILE.read_bytes()).hexdigest())
wb = openpyxl.load_workbook(FILE, data_only=True)

ws5 = wb["Fig. 5"]
w_exact = 0
for r in range(46, 63):
    for m in range(5):
        lnp = Decimal(str(round(ws5.cell(r, 15 + m).value, 4)))
        ipm = Decimal(str(round(ws5.cell(r, 20 + m).value, 4)))
        if (ipm * Decimal("0.99")).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP) == lnp:
            w_exact += 1
print(f"Fig. 5m body weights: {w_exact}/85 LNP cells equal ROUND_HALF_UP(0.99 * IPM, 0.1)")
assert w_exact == 85

hsp_ratios = [ws5.cell(87 + i, c).value / ws5.cell(82 + i, c).value for i in range(5) for c in range(2, 8)]
hmg_ratios = [ws5.cell(115 + i, c).value / ws5.cell(105 + i, c).value for i in range(5) for c in range(2, 8)]
print(f"Fig. 5q HSP47 LNP/IPM (30 raw Ct): {min(hsp_ratios):.12f} to {max(hsp_ratios):.12f}")
print(f"Fig. 5r HMGB1 LNP/IPM (30 raw Ct): {min(hmg_ratios):.12f} to {max(hmg_ratios):.12f}")
assert max(abs(x - 1.03) for x in hsp_ratios) < 1e-12
assert max(abs(x - 0.996) for x in hmg_ratios) < 1e-12

ws6 = wb["Fig. 6"]
ef_rows = [3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 15, 16, 17, 18, 19, 21, 22, 23, 25, 26, 27, 29, 30, 31]
matched = 0
nonzero = 0
for r in ef_rows:
    for g in (3, 6, 9):
        a, b, c = [ws6.cell(r, g + k).value for k in range(3)]
        if a and a > 0:
            nonzero += 1
            for f2, f3 in ((0.912, 1.098), (0.80, 1.20), (1.13, 0.87)):
                if abs(round(a * f2, 3) - round(b, 3)) <= 0.0011 and abs(round(a * f3, 3) - round(c, 3)) <= 0.0011:
                    matched += 1
                    break
print(f"Fig. 6e-f flow cytometry: {matched}/{nonzero} nonzero triplets match (0.912/1.098), (0.80/1.20), or (1.13/0.87)")
assert matched == 65 and nonzero == 70

ws7 = wb["Fig. 7"]
max_e2, max_e3 = 0.0, 0.0
for g in (3, 6, 9):
    for r in range(2, 20):
        c1, c2, c3 = ws7.cell(r, g).value, ws7.cell(r, g + 1).value, ws7.cell(r, g + 2).value
        od1 = 0.0045 * c1 + 0.1121
        od2 = 0.0045 * c2 + 0.1121
        od3 = 0.0045 * c3 + 0.1121
        max_e2 = max(max_e2, abs(od2 - 1.02 * od1))
        max_e3 = max(max_e3, abs(od3 - 0.98 * od2))
print(f"Fig. 7c-e (54 tubes x 3 groups): max |OD2 - 1.02*OD1|={max_e2:.2e}, max |OD3 - 0.98*OD2|={max_e3:.2e}")
assert max_e2 < 1e-8 and max_e3 < 1e-8

lnp_t14, lnp_t15, lnp_t16, lnp_t17 = [ws7.cell(r, 9).value for r in (15, 16, 17, 18)]
fig7f_lnp = ws7.cell(22, 5).value
print(f"Fig. 7f LNP reported={fig7f_lnp:.2f} (=2*(T16+T17)={2*(lnp_t16+lnp_t17):.2f}) vs peak 2*(T14+T15)={2*(lnp_t14+lnp_t15):.2f} ug/mL")
assert abs(fig7f_lnp - 2 * (lnp_t16 + lnp_t17)) < 1e-4 and 2 * (lnp_t14 + lnp_t15) > 42.7
