#!/usr/bin/env python3
import hashlib
import io
import math
import urllib.request
from collections import Counter

import numpy as np
import openpyxl
import xlrd
from scipy import stats

URLS = {
    "elife-99162-data1-v2.xlsx": (
        "https://cdn.elifesciences.org/articles/99162/elife-99162-data1-v2.xlsx",
        "cdf8c7e3c9cca3c5e6a6311d56ed1386899c9771ed4e4cfe1b400efaaf2faa98",
    ),
    "elife-99162-data2-v2.xls": (
        "https://cdn.elifesciences.org/articles/99162/elife-99162-data2-v2.xls",
        "b9d578b5af4d6af593923bfd831c78196aa84b56d97ace4418a182b73c5c262c",
    ),
}

MASH_BIGRAMS = {
    "23", "32", "89", "98", "78", "87", "28", "82", "38", "83",
    "27", "72", "37", "73", "12", "21", "92", "29", "93", "39",
}


def fetch(name):
    url, expected = URLS[name]
    req = urllib.request.Request(url, headers={"User-Agent": "bunsen-repro/1.0"})
    raw = urllib.request.urlopen(req, timeout=30).read()
    digest = hashlib.sha256(raw).hexdigest()
    assert digest == expected, f"SHA mismatch for {name}: {digest} != {expected}"
    return raw


def check_data2(raw2):
    wb = xlrd.open_workbook(file_contents=raw2)
    ws_6s1 = wb.sheet_by_name("Figure 6- figure supplement 1")
    errs_6s1 = []
    for ri in range(ws_6s1.nrows):
        row = ws_6s1.row_values(ri)
        for base in (2, 7):
            if base + 2 < len(row):
                a, b, c = row[base], row[base + 1], row[base + 2]
                if all(isinstance(v, (int, float)) and v > 100 for v in (a, b, c)):
                    e2 = abs(b - (1.03 * a - 342.0))
                    e3 = abs(c - (b + (b - a) / 100.0))
                    errs_6s1.append(max(e2, e3))
    assert len(errs_6s1) == 54 and max(errs_6s1) < 1e-10
    print(f"Fig. 6-supp 1 Western blots: {len(errs_6s1)}/54 triplets match 1.03*Rep1-342 (max err {max(errs_6s1):.2e})")

    ws_7 = wb.sheet_by_name("Figure 7")
    errs_7bcd = []
    errs_7hi = []
    for ri in range(ws_7.nrows):
        row = ws_7.row_values(ri)
        for base in (2, 7):
            if base + 2 < len(row):
                a, b, c = row[base], row[base + 1], row[base + 2]
                if all(isinstance(v, (int, float)) and v > 100 for v in (a, b, c)):
                    if ri + 1 <= 42:
                        errs_7bcd.append(max(abs(b - (0.95 * a + 300.0)), abs(c - (b + (a - b) / 60.0))))
                    elif ri + 1 >= 47:
                        e2 = min(abs(b - (0.89 * a + 3456.0)), abs(b - (0.89 * a + 456.0)))
                        errs_7hi.append(max(e2, abs(c - (b + (11.0 / 300.0) * (a - b)))))
    assert len(errs_7bcd) + len(errs_7hi) == 71
    assert max(errs_7bcd) < 1e-10 and max(errs_7hi) < 1e-10
    print(f"Fig. 7 Western/pull-down: {len(errs_7bcd) + len(errs_7hi)}/71 triplets exact (max err {max(errs_7bcd + errs_7hi):.2e})")


def check_data1(raw1):
    wb = openpyxl.load_workbook(io.BytesIO(raw1), data_only=True)
    ws2 = wb["Figure 2"]
    ws3 = wb["Figure 3"]

    ki_visc = np.array([ws2.cell(120, c).value for c in range(13, 18)], dtype=float)
    ko_visc = np.array([ws3.cell(54, c).value for c in range(9, 14)], dtype=float)
    ratios_mri = ko_visc / ki_visc
    r_mri = float(np.corrcoef(ki_visc, ko_visc)[0, 1])
    assert abs(ratios_mri.mean() - 0.616532) < 1e-5 and ratios_mri.std() < 1e-6 and r_mri > 0.999999
    print(f"Fig. 3E vs 2M Visceral MRI: KO/KI = {ratios_mri.mean():.6f} (sd={ratios_mri.std():.2e}, r={r_mri:.7f})")

    ki_bat_ctrl = np.array([ws2.cell(115, c).value for c in range(7, 14)], dtype=float)
    ko_bat_ctrl = np.array([ws3.cell(45, c).value for c in range(7, 14)], dtype=float)
    ki_bat_mut = np.array([ws2.cell(115, c).value for c in range(15, 22)], dtype=float)
    ko_bat_mut = np.array([ws3.cell(49, c).value for c in range(7, 14)], dtype=float)
    assert np.allclose(ko_bat_ctrl - ki_bat_ctrl, -0.01, atol=1e-12)
    assert np.allclose(ko_bat_mut - ki_bat_mut, -0.01, atol=1e-12)
    print("Fig. 3D vs 2L BAT weights: 14/14 mice differ by exact -0.01 g")

    ws2s1 = wb["Figure 2- figure supplement 1"]
    ws3s1 = wb["Figure 3- figure supplement 1"]
    c2 = np.array([[ws2s1.cell(r, c).value for c in range(3, 6)] for r in range(3, 10)], dtype=float)
    c3 = np.array([[ws3s1.cell(r, c).value for c in range(3, 6)] for r in range(3, 10)], dtype=float)
    org_rat = c3 / c2
    assert abs(org_rat.mean() - 0.990993) < 1e-5 and org_rat.std() < 1e-5
    print(f"Fig. 3s1C vs 2s1C 7-organ controls: 21/21 ratio = {org_rat.mean():.6f} (sd={org_rat.std():.2e})")
    assert str(ws3s1["U31"].value).strip() == "KI-control"
    print("Fig. 3s1L cell U31 label:", ws3s1["U31"].value)

    ws5 = wb["Figure 5"]
    il6_oe = [ws5.cell(51, c).value for c in range(12, 17)]
    il10_ki = [ws5.cell(59, c).value for c in range(17, 22)]
    assert il6_oe == [0.3456, 0.34567, 0.34567, 0.34567, 0.3456]
    assert il10_ki == [0.3456, 0.34567, 0.3456, 0.345678, 0.34567]
    print("Fig. 5K Il-6 (L51:P51):", il6_oe)
    print("Fig. 5K Il-10 (Q59:U59):", il10_ki)

    def pos2_bigrams(ws, r0, r1, c0, c1):
        hits = 0
        tot = 0
        for r in range(r0, r1 + 1):
            for c in range(c0, c1 + 1):
                v = ws.cell(r, c).value
                if isinstance(v, float) and not isinstance(v, bool):
                    s = f"{v:.10f}".rstrip("0")
                    if "." in s:
                        fr = s.split(".")[1]
                        if len(fr) >= 3:
                            tail = fr[1:]
                            for i in range(len(tail) - 1):
                                tot += 1
                                if tail[i : i + 2] in MASH_BIGRAMS:
                                    hits += 1
        p = stats.binomtest(hits, tot, 20.0 / 90.0, alternative="greater").pvalue
        return hits, tot, p

    ws6 = wb["Figure 6"]
    h6k, t6k, p6k = pos2_bigrams(ws6, 3, 11, 3, 14)
    h3h, t3h, p3h = pos2_bigrams(ws3, 71, 80, 3, 12)
    print(f"Fig. 6K pos2+ bigrams: {h6k}/{t6k} ({100*h6k/t6k:.1f}%, p={p6k:.2e}) vs clean Fig. 3H: {h3h}/{t3h} ({100*h3h/t3h:.1f}%, p={p3h:.3f})")
    assert h6k / t6k > 0.75 and p6k < 1e-60 and p3h > 0.2

    cols_h = [3, 4, 5, 6, 7, 8, 9, 11, 12, 13, 14, 15, 16, 17]
    fbg_wk4 = np.array([ws2.cell(95, c).value for c in cols_h], dtype=float)
    fbg_wk30 = np.array([ws2.cell(108, c).value for c in cols_h], dtype=float)
    fins_wk4 = np.array([ws2.cell(145, c).value for c in cols_h], dtype=float)
    fins_wk30 = np.array([ws2.cell(148, c).value for c in cols_h], dtype=float)
    homa_wk4 = np.array([ws2.cell(154, c).value for c in cols_h], dtype=float)
    homa_wk30 = np.array([ws2.cell(157, c).value for c in cols_h], dtype=float)
    c4 = homa_wk4 / (fbg_wk4 * fins_wk4 / 22.5)
    c30 = homa_wk30 / (fbg_wk30 * fins_wk30 / 22.5)
    print(f"Fig. 2Q HOMA-IR implied conversion factor: wk4 mean={c4.mean():.2f} -> wk30 mean={c30.mean():.2f}")
    assert c4.mean() > 25.0 and c30.mean() < 10.0


def main():
    raw1 = fetch("elife-99162-data1-v2.xlsx")
    raw2 = fetch("elife-99162-data2-v2.xls")
    check_data2(raw2)
    check_data1(raw1)
    print("ALL CHECKS PASSED.")


if __name__ == "__main__":
    main()
