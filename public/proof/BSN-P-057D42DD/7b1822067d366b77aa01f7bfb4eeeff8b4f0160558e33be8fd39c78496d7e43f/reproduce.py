#!/usr/bin/env python3
import hashlib
import io
import math
import urllib.request

import numpy as np
import openpyxl

URL = "https://cdn.elifesciences.org/articles/64557/elife-64557-data1-v1.xlsx"
EXPECTED_SHA256 = "c6aaabc455d7cf3b146c4c2b8d5f11a5116663a405dc5dd45b47b2a57beb0e12"


def fetch_bytes(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "bunsen-reproduce/1.0"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        return resp.read()


def main() -> None:
    raw = fetch_bytes(URL)
    digest = hashlib.sha256(raw).hexdigest()
    print(f"Workbook SHA-256: {digest}")
    assert digest == EXPECTED_SHA256, f"Hash mismatch: {digest}"

    wb_f = openpyxl.load_workbook(io.BytesIO(raw), data_only=False)
    wb_v = openpyxl.load_workbook(io.BytesIO(raw), data_only=True)

    ws6_f = wb_f["Figure 6"]
    live_formulas = [ws6_f[f"V{r}"].value for r in range(47, 57)]
    print("Figure 6!V47:V56 live formulas:", live_formulas[:4], f"... ({len(live_formulas)} cells)")
    assert all(live_formulas[i] == f"=P{47 + i}*0.973" for i in range(10))

    mults = [0.950, 1.020, 0.964, 0.996, 1.005, 0.973]
    ws6_v = wb_v["Figure 6"]
    max_fig6_err = 0.0
    checked_fig6 = 0
    for r0 in (5, 19, 33, 47):
        for c_base in (3, 13):
            for r in range(r0, r0 + 10):
                c123 = [ws6_v.cell(r, c_base + k).value for k in range(3)]
                c4 = ws6_v.cell(r, c_base + 3).value
                if not all(isinstance(v, (int, float)) for v in c123 + [c4]):
                    continue
                mean_err = abs(c4 - round(sum(c123) / 3.0, 1))
                assert mean_err <= 0.11, (r, c_base, c123, c4)
                for j, m in enumerate(mults):
                    val = ws6_v.cell(r, c_base + 4 + j).value
                    if isinstance(val, (int, float)):
                        err = abs(val - round(c4 * m, 1))
                        if err > max_fig6_err:
                            max_fig6_err = err
                        checked_fig6 += 1
    print(f"Figure 6A-D n=3->10 multiplier cells verified: {checked_fig6} (max |err| vs round(mean*k,1) = {max_fig6_err:.3f})")
    assert max_fig6_err <= 0.11

    ws1 = wb_v["Figure 1 "]
    shift_pairs = [(14, 16, 1000, 100), (15, 19, 500, 25), (16, 20, 100, 10), (17, 21, 75, 5), (18, 22, 50, 2.5)]
    matched_cells = 0
    for rw, rk, dw, dk in shift_pairs:
        wt_row = [ws1.cell(rw, c).value for c in range(3, 13)]
        ko_row = [ws1.cell(rk, c).value for c in range(13, 23)]
        assert wt_row == ko_row, (rw, rk, wt_row, ko_row)
        matched_cells += len(wt_row)
    print(f"Figure 1F WT->KO exact dose-shifted rows verified: 5 rows ({matched_cells}/50 cells exact to 0.01%)")

    ws2 = wb_v["Figure 2"]
    xs_all, ys_all = [], []
    for g_idx in (1, 2, 3, 5):
        for r in range(5, ws2.max_row + 1):
            a = ws2.cell(r, 2 + g_idx).value
            b = ws2.cell(r, 9 + g_idx).value
            if isinstance(a, (int, float)) and isinstance(b, (int, float)):
                xs_all.append(float(a))
                ys_all.append(float(b))
    xs_arr, ys_arr = np.array(xs_all), np.array(ys_all)
    slope, intercept = np.polyfit(xs_arr, ys_arr, 1)
    max_res = float(np.max(np.abs(ys_arr - (slope * xs_arr + intercept))))
    r_val = float(np.corrcoef(xs_arr, ys_arr)[0, 1])
    print(f"Figure 2B vs 2C (4 aligned arms, n={len(xs_arr)}): y = {slope:.4f}*x + {intercept:.2f}, r={r_val:.7f}, max|res|={max_res:.3f}")
    assert len(xs_arr) == 244 and r_val > 0.999999 and max_res < 0.6

    ws8 = wb_v["Figure 8"]
    v_8h = np.array([float(ws8.cell(r, 17).value) for r in range(31, 39)])
    v_8l = np.array([float(ws8.cell(r, 37).value) for r in range(31, 39)])
    v_8f = np.array([float(ws8.cell(r, 9).value) for r in range(31, 39)])
    r_hl = float(np.corrcoef(v_8h, v_8l)[0, 1])
    r_fh = float(np.corrcoef(v_8f, v_8h)[0, 1])
    ratio_hl = float(np.mean(v_8l / v_8h))
    print(f"Figure 8 cross-assay clones: 8H vs 8L r={r_hl:.7f} (ratio={ratio_hl:.5f} = 20/3); 8F vs 8H r={r_fh:.7f}")
    assert r_hl > 0.999999 and r_fh > 0.99999 and abs(ratio_hl - 20.0 / 3.0) < 1e-3

    p_min_n3 = 2.0 / math.comb(6, 3)
    print(f"Mann-Whitney two-tailed floor at true n=3 vs 3: p_min = {p_min_n3:.4f}")
    print("ALL SMITH ET AL. (2021) ELIFE.64557 CHECKS PASSED.")


if __name__ == "__main__":
    main()
