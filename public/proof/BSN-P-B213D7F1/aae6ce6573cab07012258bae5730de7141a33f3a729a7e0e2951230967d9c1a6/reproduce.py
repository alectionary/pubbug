#!/usr/bin/env python3
import sys
import urllib.request
from pathlib import Path
import numpy as np
import pymupdf as fitz

PMC_URL = "https://pmc-oa-opendata.s3.amazonaws.com/PMC4468859.1/PMC4468859.1.pdf"
TRACE_NAMES = [
    "Simulated ZIF-8", "DNA", "Urease", "Trypsin", "HRP", "Insulin",
    "Lysozyme", "Haemoglobin", "Lipase", "(PQQ)GDH", "HSA", "Ribonuclease A", "OVA",
]


def load_pdf_bytes():
    if len(sys.argv) > 1 and Path(sys.argv[1]).exists():
        return Path(sys.argv[1]).read_bytes()
    local = Path("/Users/donncha/.t3/scratch/2026-12-16-run-a-scan-to-find-fdb11c3f/deep_audit/ncomms_8240/PMC4468859.1.pdf")
    if local.exists():
        return local.read_bytes()
    with urllib.request.urlopen(PMC_URL, timeout=30) as resp:
        return resp.read()


def extract_fig3a_traces(pdf_bytes):
    doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    drawings = doc[3].get_drawings()
    frame = drawings[0]["rect"]
    groups = []
    cur_col, cur_idxs = None, []
    for idx in range(3, 43):
        col = tuple(round(c, 4) for c in (drawings[idx].get("color") or ()))
        if col != cur_col:
            if cur_idxs:
                groups.append((cur_col, cur_idxs))
            cur_col, cur_idxs = col, [idx]
        else:
            cur_idxs.append(idx)
    if cur_idxs:
        groups.append((cur_col, cur_idxs))
    traces = {}
    for name, (_, idxs) in zip(TRACE_NAMES, groups):
        pts = []
        for idx in idxs:
            seg = []
            for it in drawings[idx]["items"]:
                if it[0] == "c":
                    p0, p3 = it[1], it[4]
                    if not seg or abs(seg[-1][0] - p0.x) > 1e-4 or abs(seg[-1][1] - p0.y) > 1e-4:
                        seg.append((p0.x, p0.y))
                    seg.append((p3.x, p3.y))
            if pts and seg and abs(pts[-1][0] - seg[0][0]) < 0.05 and abs(pts[-1][1] - seg[0][1]) < 0.05:
                pts.extend(seg[1:])
            else:
                pts.extend(seg)
        traces[name] = np.array(pts, dtype=float)
    return traces, frame


def affine_fit(x, y):
    A = np.vstack([x, np.ones_like(x)]).T
    (a, b), *_ = np.linalg.lstsq(A, y, rcond=None)
    res = y - (a * x + b)
    return float(a), float(b), float(np.sqrt(np.mean(res ** 2))), float(np.max(np.abs(res)))


def main():
    traces, frame = extract_fig3a_traces(load_pdf_bytes())
    x_to_2th = lambda x: 5.0 + (x - frame.x0) / (frame.x1 - frame.x0) * 40.0
    ref_th = x_to_2th(traces["DNA"][:, 0])

    sim = traces["Simulated ZIF-8"]
    sim_th = x_to_2th(sim[:, 0])
    peak_th = sim_th[(np.max(sim[:, 1]) - sim[:, 1]) > 0.2]
    bragg = np.zeros(len(ref_th), dtype=bool)
    for th in peak_th:
        bragg |= (ref_th >= th - 0.5) & (ref_th <= th + 0.5)
    vis_base = (~bragg) & (ref_th >= 5.5) & (ref_th <= 45.0)
    clip = (ref_th > 45.0) & (ref_th <= 50.95)
    adj_vb = vis_base[:-1] & vis_base[1:]
    adj_cl = clip[:-1] & clip[1:]

    same_grid = [n for n in TRACE_NAMES if n not in ("Simulated ZIF-8", "Urease")]
    clones, genuine = [], []
    for i in range(len(same_grid)):
        for j in range(i + 1, len(same_grid)):
            ni, nj = same_grid[i], same_grid[j]
            yi, yj = traces[ni][:1598, 1], traces[nj][:1598, 1]
            ay, by, rmse, max_e = affine_fit(yi, yj)
            r_vb = float(np.corrcoef(np.diff(yi)[adj_vb], np.diff(yj)[adj_vb])[0, 1])
            r_cl = float(np.corrcoef(np.diff(yi)[adj_cl], np.diff(yj)[adj_cl])[0, 1])
            rec = (f"{ni} vs {nj}", rmse, max_e, r_vb, r_cl, ay, by)
            (clones if rmse < 0.01 else genuine).append(rec)

    assert len(clones) == 2 and len(genuine) == 53, (len(clones), len(genuine))
    min_gen_rmse = min(g[1] for g in genuine)
    max_gen_rvb = max(g[3] for g in genuine)
    for name, rmse, max_e, r_vb, r_cl, ay, by in clones:
        assert rmse < 0.001 and r_vb > 0.9999 and r_cl > 0.9999, (name, rmse, r_vb, r_cl)
        assert min_gen_rmse / rmse > 400.0
    assert max_gen_rvb < 0.30, max_gen_rvb

    ins_tail = traces["Insulin"][1598:, 1]
    assert len(ins_tail) == 294
    assert int(np.sum(np.abs(ins_tail - 273.014) < 0.01)) == 208
    assert int(np.sum(np.abs(ins_tail - 219.363) < 0.01)) == 86

    print("ALL ASSERTIONS PASSED: Liang et al. (2015, Nature Communications 6:7240, PMC4468859)")
    for name, rmse, max_e, r_vb, r_cl, ay, by in clones:
        print(f"  CLONE: {name:18s} | RMSE={rmse:.6f} pt | max_err={max_e:.5f} pt | noise r_vis={r_vb:+.6f} | r_clip={r_cl:+.6f}")
    print(f"  53 genuine same-grid pairs: min RMSE={min_gen_rmse:.5f} pt (>{min_gen_rmse / max(c[1] for c in clones):.0f}x separation), max noise r={max_gen_rvb:+.4f}")
    print("  Insulin hidden tail past k=1598 (50.91 deg): 208 flat pts at y=273.014 pt + 86 flat pts at y=219.363 pt.")


if __name__ == "__main__":
    main()
