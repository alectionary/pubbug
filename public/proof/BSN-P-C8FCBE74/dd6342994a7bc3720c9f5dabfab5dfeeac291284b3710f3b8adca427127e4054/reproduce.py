#!/usr/bin/env python3
import hashlib
import io
import urllib.request
from collections import Counter

import numpy as np
import openpyxl
from scipy import stats

URLS = {
    "elife-89912-fig1-data1-v1.xlsx": (
        "https://cdn.elifesciences.org/articles/89912/elife-89912-fig1-data1-v1.xlsx",
        "336cdb2c48874b76033b40107a4e49d8f7bdfbbeb4a27df73b93e0aacd184e82",
    ),
    "elife-89912-fig1-figsupp1-data1-v1.xlsx": (
        "https://cdn.elifesciences.org/articles/89912/elife-89912-fig1-figsupp1-data1-v1.xlsx",
        "890c9d9e628efea62977c148166e53d71b22d85a4a4cbcbbf54fa35356f9c473",
    ),
    "elife-89912-fig2-data1-v1.xlsx": (
        "https://cdn.elifesciences.org/articles/89912/elife-89912-fig2-data1-v1.xlsx",
        "b85275a63f2fa864e7cb8eda195fe94a93a21801b2f485212122253febfaa974",
    ),
    "elife-89912-fig3-data1-v1.xlsx": (
        "https://cdn.elifesciences.org/articles/89912/elife-89912-fig3-data1-v1.xlsx",
        "eb2e82ec94297dc7bd20024b29c0cae5a46aa5ea2a6dc63aa17553bd2423228d",
    ),
    "elife-89912-fig3-figsupp1-data1-v1.xlsx": (
        "https://cdn.elifesciences.org/articles/89912/elife-89912-fig3-figsupp1-data1-v1.xlsx",
        "a6c21daed750023e8ab9c61f2f41e6198c4736ff9cfc61cec74c63297dba616e",
    ),
    "elife-89912-fig6-data1-v1.xlsx": (
        "https://cdn.elifesciences.org/articles/89912/elife-89912-fig6-data1-v1.xlsx",
        "87f725a24f2258b86c8a4c72cdae212dfa993e504f31a6f16631e812745da46b",
    ),
}


def fetch_wb(name):
    url, expected = URLS[name]
    req = urllib.request.Request(url, headers={"User-Agent": "bunsen-repro/1.0"})
    raw = urllib.request.urlopen(req, timeout=30).read()
    digest = hashlib.sha256(raw).hexdigest()
    assert digest == expected, f"SHA mismatch for {name}: {digest} != {expected}"
    return openpyxl.load_workbook(io.BytesIO(raw), data_only=True)


def interior_digits(vals):
    digs = []
    for v in vals:
        if isinstance(v, float) and not isinstance(v, bool):
            s = f"{v:.10f}".rstrip("0")
            if "." not in s:
                continue
            fr = s.split(".")[1].lstrip("0")
            if len(fr) >= 3:
                digs.extend(fr[1:-1])
    return digs


def main():
    wb2 = fetch_wb("elife-89912-fig2-data1-v1.xlsx")
    ws2e = wb2["Fig 2E"]
    ws2i = wb2["Fig 2I"]
    p0_e = np.array([ws2e.cell(4, c).value for c in range(9, 15)], dtype=float)
    p0_i = np.array([ws2i.cell(5, c).value for c in range(10, 16)], dtype=float)
    p48_e = np.array([ws2e.cell(6, c).value for c in range(9, 15)], dtype=float)
    p48_i = np.array([ws2i.cell(7, c).value for c in range(10, 16)], dtype=float)
    assert np.max(np.abs(p0_i - 0.6 * p0_e)) < 1e-4
    assert np.max(np.abs(p48_i - 0.6 * p48_e)) < 1e-4
    print(f"Fig. 2I vs 2E P0h & P48h (12 cells): max |2I - 0.6*2E| = {max(np.max(np.abs(p0_i - 0.6 * p0_e)), np.max(np.abs(p48_i - 0.6 * p48_e))):.6f}")

    p6_e = np.array([ws2e.cell(5, c).value for c in range(9, 15)], dtype=float)
    p6_i = np.array([ws2i.cell(6, c).value for c in range(10, 16)], dtype=float)
    add3 = np.array([3.0, 3.0, 0.0, 3.0, 0.0, 0.0])
    assert np.max(np.abs(p6_i - (0.6 * p6_e + add3))) < 1e-4
    print(f"Fig. 2I vs 2E P6h (6 cells, +3 on 3 cells): max residual = {np.max(np.abs(p6_i - (0.6 * p6_e + add3))):.6f}")

    wb6 = fetch_wb("elife-89912-fig6-data1-v1.xlsx")
    ws6d = wb6["Fig 6D"]
    r13 = [ws6d.cell(r, c).value for r in range(3, ws6d.max_row + 1) for c in (3, 4, 5, 8, 9, 10)]
    r45 = [ws6d.cell(r, c).value for r in range(3, ws6d.max_row + 1) for c in (6, 7, 11, 12)]
    d13 = interior_digits(r13)
    d45 = interior_digits(r45)
    c13 = [Counter(d13).get(str(d), 0) for d in range(10)]
    c45 = [Counter(d45).get(str(d), 0) for d in range(10)]
    ch13, p13 = stats.chisquare(c13)
    ch45, p45 = stats.chisquare(c45)
    print(f"Fig. 6D R1-3 (clean): n={len(d13)} chi2={ch13:.2f} p={p13:.3f} counts={c13}")
    print(f"Fig. 6D R4-5 (split): n={len(d45)} chi2={ch45:.2f} p={p45:.2e} counts={c45}")
    assert p13 > 0.5 and p45 < 1e-18
    assert ws6d["K3"].value == ws6d["K7"].value == 0.4017025
    assert ws6d["G15"].value == ws6d["G27"].value == 1.024854

    wb3s = fetch_wb("elife-89912-fig3-figsupp1-data1-v1.xlsx")
    ws_g = wb3s["Fig S3G"]
    ws_h = wb3s["Fig S3H"]
    assert ws_g["C6"].value == ws_h["D6"].value == 0.439666
    assert ws_g["D7"].value == ws_h["E7"].value == 0.712433
    assert abs((ws_h["D7"].value - ws_g["C7"].value) + 0.1) < 1e-9
    print("Fig. S3G (mRNA) -> Fig. S3H (WB): exact copies & -0.1 shift verified")

    ws_p = wb3s["Fig S3P"]
    vals_p = []
    for row in ws_p.iter_rows(values_only=True):
        for v in row:
            if isinstance(v, float) and not isinstance(v, bool) and v != 1.0:
                vals_p.append(v)
    scaled_ints = [round(v * 1e8) for v in vals_p]
    mult3 = sum(1 for x in scaled_ints if x % 3 == 0)
    print(f"Fig. S3P HUVEC WB: {mult3}/{len(scaled_ints)} cells are exact multiples of 3e-8 (p={(1/3)**len(scaled_ints):.2e})")
    assert len(scaled_ints) == 24 and mult3 == 24

    wb1s = fetch_wb("elife-89912-fig1-figsupp1-data1-v1.xlsx")
    ws1sb = wb1s["Fig S1B"]
    d1sb = interior_digits([v for row in ws1sb.iter_rows(values_only=True) for v in row])
    c1sb = [Counter(d1sb).get(str(d), 0) for d in range(10)]
    ch1sb, p1sb = stats.chisquare(c1sb)
    print(f"Fig. S1B interior digits: n={len(d1sb)} d0={c1sb[0]} chi2={ch1sb:.2f} p={p1sb:.2e}")
    assert c1sb[0] == 2 and p1sb < 1e-8
    print("ALL CHECKS PASSED.")


if __name__ == "__main__":
    main()
