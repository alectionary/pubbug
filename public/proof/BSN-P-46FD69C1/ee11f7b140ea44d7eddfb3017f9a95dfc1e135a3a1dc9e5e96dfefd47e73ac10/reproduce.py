#!/usr/bin/env python3
import hashlib
import io
import pathlib
import sys
import urllib.request
import openpyxl
import numpy as np
from scipy import stats

URL = "https://journals.plos.org/plospathogens/article/file?type=supplementary&id=10.1371/journal.ppat.1014814.s001"
EXPECTED_SHA256 = "dba4b59b07c976babf4764ff419132f303a9b2fb9ab5dd647adae89afdca57be"


def load_workbook_bytes() -> bytes:
    local = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else pathlib.Path("ppat.1014814.s001.xlsx")
    if local.exists():
        return local.read_bytes()
    req = urllib.request.Request(URL, headers={"User-Agent": "BunsenReproduce/1.0"})
    with urllib.request.urlopen(req, timeout=30) as r:
        raw = r.read()
    local.write_bytes(raw)
    return raw


def main() -> None:
    raw = load_workbook_bytes()
    sha = hashlib.sha256(raw).hexdigest()
    assert sha == EXPECTED_SHA256, f"SHA-256 mismatch: {sha}"
    wb = openpyxl.load_workbook(io.BytesIO(raw), data_only=True)
    ws = wb["S19 Fig & S9 Table"]
    hd_rows = []
    pt_rows = []
    headers = [ws.cell(4, c).value for c in range(3, ws.max_column + 1)]
    lloq = [ws.cell(53, c).value for c in range(3, ws.max_column + 1)]
    for r in range(8, 48):
        lbl = str(ws.cell(r, 2).value or "")
        vals = [ws.cell(r, c).value for c in range(3, ws.max_column + 1)]
        if lbl.startswith("Healthy Donor-"):
            hd_rows.append((lbl, vals))
        elif lbl.endswith("Sample-1") and lbl.startswith("Patient"):
            pt_rows.append((lbl, vals))
    assert len(hd_rows) == 13, f"Expected 13 healthy donors, got {len(hd_rows)}"
    assert len(pt_rows) == 16, f"Expected 16 Patient Sample-1 rows, got {len(pt_rows)}"
    good_cols = []
    for ci in range(len(headers)):
        try:
            lq = float(lloq[ci])
        except Exception:
            continue
        col_vals = [hd_rows[i][1][ci] for i in range(13)]
        if all(isinstance(v, (int, float)) and float(v) >= lq for v in col_vals):
            good_cols.append(ci)
    assert len(good_cols) >= 35, f"Expected >=35 above-LLOQ assays, got {len(good_cols)}"
    M = np.array([[float(hd_rows[i][1][ci]) for ci in good_cols] for i in range(13)], dtype=np.float64)
    M_norm = M / np.mean(M, axis=0, keepdims=True)
    s = np.linalg.svd(M_norm, compute_uv=False)
    energy3 = float(np.sum(s[:3] ** 2) / np.sum(s ** 2))
    assert energy3 > 0.995, f"Expected >99.5% rank-3 energy, got {energy3}"
    B = M[10:13, :]
    med_errs = []
    for i in range(10):
        w, _, _, _ = np.linalg.lstsq((B / np.mean(M, axis=0)).T, M[i] / np.mean(M, axis=0), rcond=None)
        pred = w @ B
        rel_err = float(np.median(np.abs(pred - M[i]) / np.maximum(M[i], 1e-9)))
        med_errs.append(rel_err)
    assert max(med_errs) < 0.085, f"Expected all 10 mixtures <8.5% median err, got {med_errs}"
    edge_idx = [11, 6, 7, 8, 9, 10]
    rhos = []
    for j in range(M.shape[1]):
        v12, v11 = M[11, j], M[10, j]
        if abs(v11 - v12) / max(min(v11, v12), 1e-9) > 0.40:
            seq = M[edge_idx, j]
            r_sp = float(stats.spearmanr(np.arange(6), seq if v11 > v12 else -seq).statistic)
            rhos.append(r_sp)
    n_perfect = sum(1 for r in rhos if r > 0.999)
    assert len(rhos) >= 20 and n_perfect >= 18, f"Edge monotonicity too low: {n_perfect}/{len(rhos)}"
    ws5 = wb["Fig.5"]
    sig13 = 0
    bonf13 = 0
    sig3 = 0
    bonf3 = 0
    n_assays = 0
    for c in range(2, ws5.max_column + 1):
        name = ws5.cell(2, c).value
        if not name:
            continue
        hds = [float(ws5.cell(r, c).value) for r in range(4, 17) if isinstance(ws5.cell(r, c).value, (int, float))]
        pts = [float(ws5.cell(r, c).value) for r in range(18, 34) if isinstance(ws5.cell(r, c).value, (int, float))]
        if len(pts) == 16 and len(hds) == 13:
            n_assays += 1
            p13 = float(stats.mannwhitneyu(pts, hds, alternative="two-sided").pvalue)
            p3 = float(stats.mannwhitneyu(pts, hds[10:13], alternative="two-sided").pvalue)
            if p13 < 0.05:
                sig13 += 1
            if p13 < 0.05 / 33:
                bonf13 += 1
            if p3 < 0.05:
                sig3 += 1
            if p3 < 0.05 / 33:
                bonf3 += 1
    assert n_assays == 33 and bonf13 >= 8 and bonf3 == 0, f"Fig 5 stats: n={n_assays} sig13={sig13} bonf13={bonf13} sig3={sig3} bonf3={bonf3}"
    wb_f = openpyxl.load_workbook(io.BytesIO(raw), data_only=False)
    ws10 = wb_f["S10 Table"]
    assert ws10["H46"].value == 0.55 and ws10["H49"].value == "=E49*0.35" and ws10["K66"].value == 60.6
    assert ws10["H310"].value == "=E310*0.27"
    print(f"SVD rank-3 energy: {energy3*100:.2f}%, max median mixture err: {max(med_errs)*100:.2f}%, edge perfect monotonicity: {n_perfect}/{len(rhos)}")
    print(f"Fig 5 (33 assays): p<0.05 drops {sig13}->{sig3}, Bonferroni drops {bonf13}->{bonf3}")
    print("ALL ASSERTIONS PASSED")


if __name__ == "__main__":
    main()
