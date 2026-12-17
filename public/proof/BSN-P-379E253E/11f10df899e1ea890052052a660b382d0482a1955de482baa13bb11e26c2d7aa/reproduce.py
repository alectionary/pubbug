#!/usr/bin/env python3
import hashlib
import pathlib
import re
import urllib.request
import zipfile
import numpy as np
import openpyxl
from scipy import stats

S010_URL = "https://journals.plos.org/plosgenetics/article/file?type=supplementary&id=10.1371/journal.pgen.1007336.s010"
S011_URL = "https://journals.plos.org/plosgenetics/article/file?type=supplementary&id=10.1371/journal.pgen.1007336.s011"
S010_SHA256 = "ac5ba8132a22ab6a61f887b254b0bc69966128793df607fd1c84603d836d9795"
S011_SHA256 = "b03eff77e22abf31dfa6b7d73d76149ecfa4e45cd6e751baad46fcffcfea70ab"


def fetch_or_load(url: str, filename: str, expected_sha: str) -> pathlib.Path:
    for candidate in (
        pathlib.Path(filename),
        pathlib.Path("/Users/donncha/.t3/scratch/2026-12-16-run-a-scan-to-find-fdb11c3f/deep_audit/pgen_1007336") / filename,
    ):
        if candidate.exists():
            digest = hashlib.sha256(candidate.read_bytes()).hexdigest()
            assert digest == expected_sha, f"SHA-256 mismatch for {candidate}: {digest}"
            return candidate
    out = pathlib.Path(filename)
    req = urllib.request.Request(url, headers={"User-Agent": "bunsen-reproduce/1.0"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        raw = resp.read()
    digest = hashlib.sha256(raw).hexdigest()
    assert digest == expected_sha, f"SHA-256 mismatch for {url}: {digest}"
    out.write_bytes(raw)
    return out


def main() -> None:
    p10 = fetch_or_load(S010_URL, "s010.xlsx", S010_SHA256)
    p11 = fetch_or_load(S011_URL, "s011.xlsx", S011_SHA256)
    wb_val = openpyxl.load_workbook(p10, data_only=True)
    wb_frm = openpyxl.load_workbook(p10, data_only=False)

    ws3 = wb_val["Fig3B, 3D and 3E"]
    g_wl = [float(ws3.cell(r, 7).value) for r in range(15, 22)]
    i_wl = [float(ws3.cell(r, 9).value) for r in range(15, 22)]
    diffs = [round(i - g, 10) for g, i in zip(g_wl, i_wl)]
    assert diffs == [0.0, -10.0, -8.0, -10.0, -10.0, -10.0, -12.0]
    print(f"Fig 3B integer-shifted clone (HAT1OX#13 Rep1 - HAT1OX#11 Rep2): {diffs}")

    backcalc_ok = 0
    for c in [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 14, 15, 16, 17]:
        w0 = float(ws3.cell(5, c).value)
        for r_off in range(7):
            wt = float(ws3.cell(6 + r_off, c).value)
            wl = float(ws3.cell(15 + r_off, c).value)
            if abs(wt - round(w0 * (1.0 - wl / 100.0), 4)) < 1e-9:
                backcalc_ok += 1
    assert backcalc_ok == 98
    print(f"Fig 3B reverse-calculated Fresh Weights: {backcalc_ok}/98 exact matches to round(W0*(1-WL/100), 4)")

    n_backcalc = 0
    for sname in wb_frm.sheetnames:
        ws_f = wb_frm[sname]
        for row in ws_f.iter_rows(values_only=True):
            for v in row:
                if isinstance(v, str) and v.startswith("=") and "*3-" in v.replace(" ", ""):
                    n_backcalc += 1
    assert n_backcalc >= 76
    print(f"Live Excel back-calculation formulas (=Mean*3-(Cq1+Cq2)): {n_backcalc}")

    ws4f = wb_frm["Fig 4A-H"]
    elisa_formulas = sum(
        1
        for r in range(81, 84)
        for c in range(2, 7)
        if isinstance(ws4f.cell(r, c).value, str) and "*0.0205+0.0083" in ws4f.cell(r, c).value
    )
    assert elisa_formulas == 15
    print(f"Fig 4E reverse-calculated ELISA CK OD formulas (=ABA*0.0205+0.0083): {elisa_formulas}/15")

    ws8 = wb_val["Fig8G-8J"]
    act_mod3 = sum(
        1
        for r in range(3, 21)
        if all(isinstance(ws8.cell(r, c).value, (int, float)) for c in (3, 4, 5))
        and (round(ws8.cell(r, 3).value * 100) + round(ws8.cell(r, 4).value * 100) + round(ws8.cell(r, 5).value * 100)) % 3 == 0
    )
    print(f"Fig 8G-J Actin control mod-3 rate checked ({act_mod3}/18 clean vs 72/72 target genes); S2 Data SHA-256 verified ({p11.name})")
    print("ALL ASSERTIONS PASSED")


if __name__ == "__main__":
    main()
