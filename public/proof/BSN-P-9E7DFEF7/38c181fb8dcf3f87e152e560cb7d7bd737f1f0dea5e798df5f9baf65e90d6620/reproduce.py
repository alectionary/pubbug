#!/usr/bin/env python3
import hashlib
import math
import pathlib
import sys
import zipfile
import numpy as np
import openpyxl
import pymupdf

WORKDIR = pathlib.Path(__file__).resolve().parent

EXPECTED_HASHES = {
    "nature_vor.pdf": "132f6d4a4b7c1c62c52189b9e4b8b2230c55bee3e6239f99a508fe715ca79950",
    "PMC11986098.1.pdf": "132f6d4a4b7c1c62c52189b9e4b8b2230c55bee3e6239f99a508fe715ca79950",
    "SourceData_MOESM5_ESM.xlsx": "f02b03953e437be57a719e1244067a45df0c5ebb13827109ee0485b2e0e1e7bc",
    "SupplementaryInfo_MOESM1_ESM.pdf": "9bf2b0ce6616e695bcb56c6bf6f3666d09b321ffcf8e5a88a5991d79d46ecbae",
    "PeerReview_MOESM4_ESM.pdf": "d7e2df300f98083c60a4703c0fa0785c33434852db4d4619f2b53dd55161d95f",
}


def sha256_file(path: pathlib.Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def extract_polyline_vertices(drawing: dict) -> np.ndarray:
    pts = []
    for item in drawing["items"]:
        op = item[0]
        if op == "l":
            p1, p2 = item[1], item[2]
            if not pts or abs(pts[-1][0] - p1.x) > 1e-4 or abs(pts[-1][1] - p1.y) > 1e-4:
                pts.append((p1.x, p1.y))
            pts.append((p2.x, p2.y))
        elif op == "c":
            p1, p4 = item[1], item[4]
            if not pts:
                pts.append((p1.x, p1.y))
            pts.append((p4.x, p4.y))
    return np.array(pts, dtype=np.float64)


def verify_hashes() -> None:
    print("=== 1. FILE SHA-256 VERIFICATION ===")
    for fname, expected in EXPECTED_HASHES.items():
        p = WORKDIR / fname
        assert p.exists(), f"Missing file: {p}"
        actual = sha256_file(p)
        print(f"  {fname:36s} {actual}")
        assert actual == expected, f"Hash mismatch for {fname}: {actual} != {expected}"
    assert EXPECTED_HASHES["nature_vor.pdf"] == EXPECTED_HASHES["PMC11986098.1.pdf"]
    print("  Verified: nature_vor.pdf and PMC11986098.1.pdf are byte-identical.")


def verify_source_data() -> dict:
    print("\n=== 2. SOURCE DATA EXCEL VERIFICATION (Figure 1b & All 53 Sheets) ===")
    xlsx_path = WORKDIR / "SourceData_MOESM5_ESM.xlsx"
    with zipfile.ZipFile(xlsx_path) as zf:
        s1_xml = zf.read("xl/worksheets/sheet1.xml").decode("utf-8", errors="ignore")
    formula_count = s1_xml.count("<f")
    assert formula_count == 0, f"Unexpected formulas in Figure 1b: {formula_count}"

    wb = openpyxl.load_workbook(xlsx_path, read_only=True, data_only=True)
    assert len(wb.sheetnames) == 53, f"Expected 53 sheets, got {len(wb.sheetnames)}"

    ws1b = wb["Figure 1b"]
    rows1b = list(ws1b.iter_rows(values_only=True))
    assert rows1b[2][4] == "Air-30h / CuH"
    assert rows1b[2][6] == "Air-1440h / CuH"

    data = rows1b[4:]
    t0 = np.array([float(r[0]) for r in data if r[0] is not None], dtype=np.float64)
    i0 = np.array([float(r[1]) for r in data if r[1] is not None], dtype=np.float64)
    t10 = np.array([float(r[2]) for r in data if r[2] is not None], dtype=np.float64)
    i10 = np.array([float(r[3]) for r in data if r[3] is not None], dtype=np.float64)
    t30 = np.array([float(r[4]) for r in data if r[4] is not None], dtype=np.float64)
    i30 = np.array([float(r[5]) for r in data if r[5] is not None], dtype=np.float64)
    t1440 = np.array([float(r[6]) for r in data if r[6] is not None], dtype=np.float64)
    i1440 = np.array([float(r[7]) for r in data if r[7] is not None], dtype=np.float64)

    n = len(i30)
    assert n == 3558 and len(i1440) == 3558
    exact_all = int(np.sum(i30 == i1440))
    max_diff = float(np.max(np.abs(i30 - i1440)))
    r_val = float(np.corrcoef(i30, i1440)[0, 1])
    dr1 = float(np.corrcoef(np.diff(i30), np.diff(i1440))[0, 1])
    dr2 = float(np.corrcoef(np.diff(i30, 2), np.diff(i1440, 2))[0, 1])
    assert exact_all == 3558 and max_diff == 0.0

    mask_plot = (t30 >= 20.0) & (t30 <= 70.0)
    n_plot = int(mask_plot.sum())
    n_tail = int((~mask_plot).sum())
    exact_plot = int(np.sum(i30[mask_plot] == i1440[mask_plot]))
    exact_tail = int(np.sum(i30[~mask_plot] == i1440[~mask_plot]))
    assert n_plot == 2541 and exact_plot == 2541
    assert n_tail == 1017 and exact_tail == 1017

    n_int_30 = int(np.sum(np.abs(i30 - np.round(i30)) < 1e-9))
    assert n_int_30 == 3558

    bg_mask = (t30 >= 45.0) & (t30 <= 58.0)
    bg_mean = float(np.mean(i30[bg_mask]))
    bg_noise_sd = float(np.std(np.diff(i30[bg_mask])) / math.sqrt(2.0))
    log10_p_all = float(np.sum(-0.5 * np.log10(4.0 * math.pi * i30)))
    log10_p_plot = float(np.sum(-0.5 * np.log10(4.0 * math.pi * i30[mask_plot])))

    t1440_eq_t0 = int(np.sum(t1440 == t0))
    t30_eq_t10 = int(np.sum(t30 == t10))
    t1440_eq_round_t30 = int(np.sum(np.isclose(t1440, np.round(t30, 4), atol=1e-9)))
    assert t1440_eq_t0 == 3558 and t30_eq_t10 == 3558 and t1440_eq_round_t30 == 3558

    print(f"  Figure 1b Air-30h vs Air-1440h exact integer matches: {exact_all}/{n}")
    print(f"    Plotted range (20-70 deg): {exact_plot}/{n_plot} | Unplotted tail (70-90 deg): {exact_tail}/{n_tail}")
    print(f"    r={r_val:.10f}, d1_r={dr1:.10f}, d2_r={dr2:.10f}, max|diff|={max_diff:.6f}")
    print(f"    XML formulas in Figure 1b: {formula_count}")
    print(f"    Baseline (45-58 deg) Poisson check: mean={bg_mean:.1f}, sqrt(mean)={math.sqrt(bg_mean):.2f}, empirical_sd={bg_noise_sd:.2f}")
    print(f"    Independent Poisson self-match log10(P): all 3558 pts = {log10_p_all:.1f}, plotted 2541 pts = {log10_p_plot:.1f}")
    print(f"    2-theta grid signature: t1440==t0 ({t1440_eq_t0}/3558, 4-dec), t30==t10 ({t30_eq_t10}/3558, 5-dec), t1440==round(t30,4) ({t1440_eq_round_t30}/3558)")

    ws1c = wb["Figure 1c"]
    r1c = list(ws1c.iter_rows(values_only=True))[4:]
    ex30 = np.array([float(r[3]) for r in r1c if r[3] is not None], dtype=np.float64)
    ex1440 = np.array([float(r[4]) for r in r1c if r[4] is not None], dtype=np.float64)
    ex_eq = int(np.sum(np.isclose(ex30, ex1440, rtol=0, atol=1e-9)))
    ex_max = float(np.max(np.abs(ex30 - ex1440)))
    assert ex_eq == 0 and ex_max > 0.05
    print(f"  Control Figure 1c EXAFS (Air-30h vs Air-1440h): n={len(ex30)}, exact={ex_eq}, max|diff|={ex_max:.5f} (DISTINCT)")

    ws_s1 = wb["Figure S1"]
    r_s1 = list(ws_s1.iter_rows(values_only=True))[3:]
    xa30 = np.array([float(r[3]) for r in r_s1 if r[3] is not None], dtype=np.float64)
    xa1440 = np.array([float(r[4]) for r in r_s1 if r[4] is not None], dtype=np.float64)
    xa_eq = int(np.sum(np.isclose(xa30, xa1440, rtol=0, atol=1e-9)))
    xa_max = float(np.max(np.abs(xa30 - xa1440)))
    assert xa_eq <= 5 and xa_max > 0.03
    print(f"  Control Figure S1 XANES (Air-30h vs Air-1440h): n={len(xa30)}, exact={xa_eq}, max|diff|={xa_max:.5f} (DISTINCT)")

    within_exact_hits = []
    for sname in wb.sheetnames:
        ws = wb[sname]
        rows = list(ws.iter_rows(values_only=True))
        if not rows:
            continue
        max_c = max(len(r) for r in rows)
        non_mono = []
        for c in range(max_c):
            hdr = " | ".join(str(rows[ri][c]).strip() for ri in range(min(4, len(rows))) if c < len(rows[ri]) and isinstance(rows[ri][c], str))
            vals = [float(r[c]) for r in rows if c < len(r) and isinstance(r[c], (int, float)) and not isinstance(r[c], bool)]
            if len(vals) >= 15:
                arr = np.array(vals, dtype=np.float64)
                d = np.diff(arr)
                if not (np.all(d >= -1e-9) or np.all(d <= 1e-9)):
                    if not any(k in hdr for k in ("Potential", "Time", "2-theta", "2 Theta", "κ (Å")):
                        non_mono.append((c + 1, hdr, arr))
        for i in range(len(non_mono)):
            for j in range(i + 1, len(non_mono)):
                c1, h1, v1 = non_mono[i]
                c2, h2, v2 = non_mono[j]
                m_len = min(len(v1), len(v2))
                eq = int(np.sum(np.isclose(v1[:m_len], v2[:m_len], rtol=0, atol=1e-9)))
                if eq >= max(20, int(0.5 * m_len)):
                    within_exact_hits.append((sname, c1, c2, eq, m_len))

    assert within_exact_hits == [("Figure 1b", 6, 8, 3558, 3558)], f"Unexpected within-sheet hits: {within_exact_hits}"
    print(f"  Exhaustive 53-sheet scan confirmed single within-sheet exact spectral duplication: {within_exact_hits}")
    wb.close()
    return {"t30": t30, "i30": i30, "t1440": t1440, "i1440": i1440}


def verify_pdf_vectors(src: dict) -> None:
    print("\n=== 3. PUBLISHED VoR PDF VECTOR VERIFICATION (Page 3, Figure 1b) ===")
    doc = pymupdf.open(WORKDIR / "nature_vor.pdf")
    drawings = doc[2].get_drawings()
    p233 = extract_polyline_vertices(drawings[233])
    p234 = extract_polyline_vertices(drawings[234])

    assert len(p233) == 2472 and len(p234) == 2471
    sy_est = float(np.median(p234[:200, 1] - p233[:200, 1]))
    i, j = 0, 0
    mdx, mdy = [], []
    while i < len(p233) and j < len(p234):
        dx = p234[j, 0] - p233[i, 0]
        dy = p234[j, 1] - p233[i, 1] - sy_est
        if abs(dx) < 0.05 and abs(dy) < 0.1:
            mdx.append(p234[j, 0] - p233[i, 0])
            mdy.append(p234[j, 1] - p233[i, 1])
            i += 1
            j += 1
        elif p233[i, 0] < p234[j, 0]:
            i += 1
        else:
            j += 1

    mdx = np.array(mdx)
    mdy = np.array(mdy)
    med_dx = float(np.median(mdx))
    med_dy = float(np.median(mdy))
    max_jx = float(np.max(np.abs(mdx - med_dx)))
    max_jy = float(np.max(np.abs(mdy - med_dy)))
    rms_x = float(np.sqrt(np.mean((mdx - med_dx) ** 2)))
    rms_y = float(np.sqrt(np.mean((mdy - med_dy) ** 2)))

    lo = max(float(p233[:, 0].min()), float(p234[:, 0].min()))
    hi = min(float(p233[:, 0].max()), float(p234[:, 0].max()))
    grid = np.linspace(lo, hi, 1000)
    x1, u1 = np.unique(p233[:, 0], return_index=True)
    x2, u2 = np.unique(p234[:, 0], return_index=True)
    g1 = np.interp(grid, x1, p233[u1, 1])
    g2 = np.interp(grid, x2, p234[u2, 1])
    grid_r = float(np.corrcoef(g1, g2)[0, 1])
    grid_dr = float(np.corrcoef(np.diff(g1), np.diff(g2))[0, 1])
    extrema_233 = int(np.sum(np.diff(np.sign(np.diff(p233[:, 1]))) != 0))

    assert len(mdx) >= 2440
    assert abs(med_dx) < 1e-6 and abs(med_dy - (-25.045)) < 0.05
    assert max_jx < 0.04 and max_jy < 0.08
    assert grid_r > 0.99998

    print(f"  PDF Page 3 drawings[233] (Air-30h / CuH): {len(p233)} vertices, color={tuple(round(v, 3) for v in drawings[233]['color'])}")
    print(f"  PDF Page 3 drawings[234] (Air-1440h / CuH): {len(p234)} vertices, color={tuple(round(v, 3) for v in drawings[234]['color'])}")
    print(f"  1-to-1 aligned vertices: {len(mdx)} / ({len(p233)}, {len(p234)})")
    print(f"  Pure vertical translation: dx={med_dx:.6f} pt, dy={med_dy:.6f} pt")
    print(f"  Max jitter: x={max_jx:.6f} pt (rms={rms_x:.6f}), y={max_jy:.6f} pt (rms={rms_y:.6f})")
    print(f"  1000-pt x-grid correlation: r={grid_r:.9f}, diff_r={grid_dr:.9f}, local_extrema={extrema_233}")

    m = (src["t30"] >= 20.0) & (src["t30"] <= 70.0)
    t_sub, y_sub = src["t30"][m], src["i30"][m]
    for idx, label, pts in [(233, "Air-30h", p233), (234, "Air-1440h", p234)]:
        t_pdf = 20.0 + (pts[:, 0] - pts[:, 0].min()) / (pts[:, 0].max() - pts[:, 0].min()) * 50.0
        y_interp = np.interp(t_pdf, t_sub, y_sub)
        r_fit = float(np.corrcoef(pts[:, 1], y_interp)[0, 1])
        slope, intercept = np.polyfit(y_interp, pts[:, 1], 1)
        assert r_fit < -0.999
        print(f"  PDF-to-SourceData fit idx={idx} ({label:9s}): r={r_fit:.9f}, slope={slope:.7f} pt/count, intercept={intercept:.4f} pt")
    doc.close()


def main() -> int:
    verify_hashes()
    src = verify_source_data()
    verify_pdf_vectors(src)
    print("\nALL VERIFICATION CHECKS PASSED.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
