#!/usr/bin/env python3
import hashlib
import io
import urllib.request
from pathlib import Path

import openpyxl
from scipy import stats

FILES = {
    "elife-67449-fig3-data1-v2.xlsx": (
        "https://cdn.elifesciences.org/articles/67449/elife-67449-fig3-data1-v2.xlsx",
        "c17a144a3ad0992fb88a2e63d9df71506f120293c29c9a678cc0dba8a6202136",
    ),
    "elife-67449-fig5-data1-v2.xlsx": (
        "https://cdn.elifesciences.org/articles/67449/elife-67449-fig5-data1-v2.xlsx",
        "a07cfe61be370868e059c718aafb696c8c37fc93038ecca2461136610a178299",
    ),
    "elife-67449-fig5-figsupp2-data1-v2.xlsx": (
        "https://cdn.elifesciences.org/articles/67449/elife-67449-fig5-figsupp2-data1-v2.xlsx",
        "333ad66b245b6186a37600718c72c12ab2010bd78a60008e73925f798f368a70",
    ),
    "elife-67449-fig5-figsupp3-data1-v2.xlsx": (
        "https://cdn.elifesciences.org/articles/67449/elife-67449-fig5-figsupp3-data1-v2.xlsx",
        "868639d998a1cd5ad41c4c70ffc85599a0af764522f866155600aa0e4a01e43d",
    ),
}


def load_bytes(name: str) -> bytes:
    url, expected = FILES[name]
    local = Path(name)
    if local.exists():
        raw = local.read_bytes()
    else:
        req = urllib.request.Request(url, headers={"User-Agent": "bunsen-reproduce/1.0"})
        with urllib.request.urlopen(req, timeout=30) as resp:
            raw = resp.read()
    digest = hashlib.sha256(raw).hexdigest()
    assert digest == expected, f"SHA-256 mismatch for {name}: {digest} != {expected}"
    return raw


def main() -> None:
    raw5 = load_bytes("elife-67449-fig5-data1-v2.xlsx")
    wb5f = openpyxl.load_workbook(io.BytesIO(raw5), data_only=False)
    wb5v = openpyxl.load_workbook(io.BytesIO(raw5), data_only=True)
    wsf = wb5f["Fig 5 C"]
    wsv = wb5v["Fig 5 C"]

    mult_count = 0
    for r in list(range(4, 11)) + list(range(15, 19)):
        for col in ("V", "W", "Z", "AA"):
            val = wsf[f"{col}{r}"].value
            if isinstance(val, str) and "*1.35" in val:
                mult_count += 1
        if r <= 10:
            sd4 = wsv[f"U{r}"].value
            sd5 = wsv[f"Y{r}"].value
            sd6 = wsv[f"AC{r}"].value
            assert abs(sd5 / sd4 - 0.675) < 1e-9
            assert abs(sd6 / sd5 - 0.675) < 1e-9
    print(f"Fig 5 C live *1.35 formulas: {mult_count} (all 7 raw rows have SD_Day5/SD_Day4 = SD_Day6/SD_Day5 = 0.675000)")
    assert mult_count == 42

    assert wsf["F17"].value == "=1300000/1000000"
    assert abs(wsv["R4"].value / 1e6 - wsv["R16"].value) < 1e-9
    assert abs(wsv["R5"].value / 1e6 - wsv["R17"].value) < 1e-9
    assert abs(wsv["R9"].value / 1e6 - wsv["R18"].value) < 1e-9
    assert abs(wsv["R10"].value / 1e6 - wsv["R15"].value) < 1e-9
    day10_cas9 = wsv["AN5"].value / 1e6
    day10_kd = wsv["AN6"].value / 1e6
    day10_ko = wsv["AN9"].value / 1e6
    print(f"Original Day 10 averages (1e6/mL): Epis Cas9={day10_cas9:.2f}, real KD (sg2col5)={day10_kd:.2f}, KO={day10_ko:.2f}")
    assert abs(day10_cas9 - 22.20) < 0.05 and abs(day10_ko - 21.75) < 0.05 and day10_kd < day10_ko

    wb5s3 = openpyxl.load_workbook(io.BytesIO(load_bytes("elife-67449-fig5-figsupp3-data1-v2.xlsx")), data_only=True)
    ws3b = wb5s3["Fig 5 Suppl 3 B"]
    ko_s3b = [ws3b.cell(3, c).value for c in range(2, 9)]
    ko_5c = [wsv[f"{col}18"].value for col in ("D", "H", "L", "P", "T", "X", "AB")]
    for a, b in zip(ko_s3b, ko_5c):
        assert abs(a - b) < 1e-12
    print(f"Fig 5 Suppl 3 B KO row matches Fig 5 C Row 18 verbatim to 1e-12 (incl. fabricated {ko_s3b[5]} & {ko_s3b[6]})")

    wb3 = openpyxl.load_workbook(io.BytesIO(load_bytes("elife-67449-fig3-data1-v2.xlsx")), data_only=True)
    ws_all = wb3["All data"]
    trypos_cas9 = [ws_all[f"H{r}"].value for r in (2, 3, 4)]
    assert abs(trypos_cas9[2] - (trypos_cas9[0] + trypos_cas9[1]) / 2.0) < 1e-12
    cas9_q = [1.0556, 1.31, 1.7983]
    kd_cherry = [0.9813, 0.8389, 0.1011]
    kd_real3 = [0.9813, 1.24, 1.3915]
    p_cherry_2t = stats.ttest_ind(cas9_q, kd_cherry, equal_var=False).pvalue
    p_real_2t = stats.ttest_ind([1.0556, 2.31, 1.7983], kd_real3, equal_var=False).pvalue
    print(f"RT-qPCR Epis KD vs Cas9: real 3 exps p={p_real_2t:.4f} (KD mean=1.204); cherry-picked 2-tail p={p_cherry_2t:.4f}")
    assert p_real_2t > 0.25 and p_cherry_2t > 0.09
    print("ALL DAVE 2021 CHECKS PASSED")


if __name__ == "__main__":
    main()
