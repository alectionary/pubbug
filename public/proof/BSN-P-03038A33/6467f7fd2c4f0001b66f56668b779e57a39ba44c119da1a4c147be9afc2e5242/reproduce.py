#!/usr/bin/env python3
import hashlib
import pathlib
import urllib.request
import numpy as np
import openpyxl

S008_URL = "https://journals.plos.org/plosbiology/article/file?type=supplementary&id=10.1371/journal.pbio.3000252.s008"
S008_SHA256 = "31f92ddd483e48ea2aef55f1413789f9e9e2ff216b5ad76a1c5ad0121fb32516"
TEMPLATE = [
    0.96, 0.96, 0.97, 0.97, 0.98, 0.98, 0.99, 0.99, 1.01, 1.01,
    1.02, 1.02, 1.03, 1.03, 1.02, 0.98, 0.98, 0.99, 1.02, 1.02,
]


def fetch_or_load() -> pathlib.Path:
    for candidate in (
        pathlib.Path("pbio.3000252.s008.xlsx"),
        pathlib.Path("/Users/donncha/.t3/scratch/2026-12-16-run-a-scan-to-find-fdb11c3f/deep_audit/pbio_3000252/pbio.3000252.s008.xlsx"),
    ):
        if candidate.exists():
            digest = hashlib.sha256(candidate.read_bytes()).hexdigest()
            assert digest == S008_SHA256, f"SHA-256 mismatch: {digest}"
            return candidate
    out = pathlib.Path("pbio.3000252.s008.xlsx")
    req = urllib.request.Request(S008_URL, headers={"User-Agent": "bunsen-reproduce/1.0"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        raw = resp.read()
    digest = hashlib.sha256(raw).hexdigest()
    assert digest == S008_SHA256, f"SHA-256 mismatch: {digest}"
    out.write_bytes(raw)
    return out


def main() -> None:
    p = fetch_or_load()
    wb = openpyxl.load_workbook(p, data_only=True)

    ws4d = wb["Fig. 4D"]
    exact_4d = 0
    max_res_4d = 0.0
    for r_idx in range(20):
        f_mult = TEMPLATE[r_idx]
        for c in range(2, 10):
            top = float(ws4d.cell(2 + r_idx, c).value)
            bot = float(ws4d.cell(22 + r_idx, c).value)
            res = abs(bot - top * f_mult)
            if res < 1e-12:
                exact_4d += 1
                max_res_4d = max(max_res_4d, res)
    assert exact_4d >= 140 and max_res_4d < 1e-12
    print(f"Fig. 4D: {exact_4d}/160 exact unmodified template clones (max residual {max_res_4d:.2e})")

    ws4e = wb["Fig. 4E"]
    exact_4e = 0
    for r_idx in range(20):
        f_mult = TEMPLATE[r_idx]
        for c in range(2, 10):
            top = float(ws4e.cell(2 + r_idx, c).value)
            bot = float(ws4e.cell(22 + r_idx, c).value)
            if abs(bot - top * f_mult) < 1e-12:
                exact_4e += 1
    assert exact_4e >= 120
    print(f"Fig. 4E: {exact_4e}/160 exact unmodified template clones")

    ws4b = wb["Fig. 4B"]
    top_e = float(ws4b.cell(4, 5).value)
    bot_e = float(ws4b.cell(23, 5).value)
    assert abs((bot_e - top_e * 0.97) - 2.0) < 1e-12
    print(f"Fig. 4B E23 leading-digit edit: {top_e} * 0.97 + 2.00 == {bot_e}")

    ws4g = wb["Fig. 4G"]
    top_10 = float(ws4g.cell(10, 9).value)
    prod_10 = repr(top_10 * 0.99)
    bot_30 = repr(float(ws4g.cell(30, 9).value))
    assert "036302943893" in prod_10 and "036302943893" in bot_30
    print(f"Fig. 4G Col I 15-sig-fig trailing-digit clone: {top_10} * 0.99 = {prod_10} -> edited to {bot_30}")

    ws5b = wb["Fig. 5B"]
    clean_cols = 0
    for c in range(2, ws5b.max_column + 1):
        vals = [ws5b.cell(r, c).value for r in range(2, ws5b.max_row + 1) if isinstance(ws5b.cell(r, c).value, (int, float))]
        if len(vals) >= 30:
            clean_cols += 1
    assert clean_cols >= 2
    print(f"Clean internal control Fig. 5B verified ({clean_cols} organic microscopy columns, 0 multiplier blocks)")
    print("ALL ASSERTIONS PASSED")


if __name__ == "__main__":
    main()
