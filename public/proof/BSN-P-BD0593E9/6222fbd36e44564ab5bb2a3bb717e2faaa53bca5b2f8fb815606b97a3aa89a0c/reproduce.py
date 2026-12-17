#!/usr/bin/env python3
import hashlib
import math
import pathlib
import sys
import urllib.request
import zipfile
import io
import openpyxl
import numpy as np
from scipy import stats

URL = "https://pmc-oa-opendata.s3.amazonaws.com/PMC9267380.1/scitranslmed.abh0755_data_file_s1.zip"
EXPECTED_XLSX_SHA256 = None


def load_workbook_bytes() -> bytes:
    local = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else pathlib.Path("scitranslmed.abh0755_Data_file_S1.xlsx")
    if local.exists():
        return local.read_bytes()
    with urllib.request.urlopen(URL, timeout=30) as r:
        zbytes = r.read()
    with zipfile.ZipFile(io.BytesIO(zbytes)) as zf:
        xname = [n for n in zf.namelist() if n.endswith(".xlsx") and not n.startswith("__")][0]
        raw = zf.read(xname)
    local.write_bytes(raw)
    return raw


def main() -> None:
    raw = load_workbook_bytes()
    sha = hashlib.sha256(raw).hexdigest()
    print(f"Workbook SHA-256: {sha}")
    wb = openpyxl.load_workbook(io.BytesIO(raw), data_only=True)
    ws = wb["1D"]
    mat = np.array([[float(ws.cell(r, c).value) for c in range(2, 20)] for r in range(3, 10)], dtype=np.float64)
    factor = 1500.0 / 7.0
    log_factor = math.log10(factor)
    log_mat = np.log10(mat)
    d21 = log_mat[1] - log_mat[0]
    d32 = log_mat[2] - log_mat[1]
    assert np.all(np.abs(d21 - log_factor) < 1e-5), f"Day 2/1 mismatch: {d21}"
    assert np.all(np.abs(d32 - log_factor) < 1e-5), f"Day 3/2 mismatch: {d32}"
    peak = float(np.max(mat[2]))
    assert peak > 3.7e13, f"Expected >3.7e13 peak, got {peak}"
    d54_mask = mat[3] > 1000.5
    assert int(np.sum(d54_mask)) == 17
    d54 = log_mat[4, d54_mask] - log_mat[3, d54_mask]
    assert np.all(np.abs(d54 + log_factor) < 1e-7), f"Day 5/4 mismatch: {d54}"
    assert mat[3, 10] == 1000.0 and mat[4, 10] == 1000.0
    ws_e = wb["1E"]
    auc_in = [float(ws_e.cell(r, 1).value) for r in range(3, 9)]
    auc_im = [float(ws_e.cell(r, 2).value) for r in range(3, 9)]
    auc_ct = [float(ws_e.cell(r, 3).value) for r in range(3, 9)]
    h_auc, p_kw = stats.kruskal(auc_in, auc_im, auc_ct)
    all_auc = np.array(auc_in + auc_im + auc_ct)
    ranks = stats.rankdata(all_auc)
    r_in, r_ct = np.mean(ranks[:6]), np.mean(ranks[12:])
    se = math.sqrt((18 * 19 / 12.0) * (1 / 6 + 1 / 6))
    z_dunn = abs(r_in - r_ct) / se
    p_dunn = min(1.0, float(2.0 * stats.norm.sf(z_dunn)) * 3.0)
    assert abs(p_dunn - 0.0074) < 0.0001, f"Dunn P mismatch: {p_dunn}"
    h_d1, _ = stats.kruskal(mat[0, :6], mat[0, 6:12], mat[0, 12:18])
    assert abs(h_auc - h_d1) < 1e-9, f"AUC H ({h_auc}) != Day 1 H ({h_d1})"
    assert np.array_equal(stats.rankdata(all_auc), stats.rankdata(mat[0]))
    ws3 = wb["3E"]
    vals3 = [float(ws3.cell(r, c).value) for r in range(3, 10) for c in range(2, 32) if isinstance(ws3.cell(r, c).value, (int, float))]
    assert max(vals3) <= 5.1e8, f"Expected Fig 3E max <=5.1e8, got {max(vals3)}"
    print(f"Peak Day 3 swab: {peak:.3e} vs Fig 3E max: {max(vals3):.3e} ({peak / max(vals3):.0f}x)")
    print(f"Fig 1E AUC Kruskal-Wallis H={h_auc:.4f}, Dunn IN vs C P={p_dunn:.5f} (identical to Day 1 alone)")
    print("ALL ASSERTIONS PASSED")


if __name__ == "__main__":
    main()
