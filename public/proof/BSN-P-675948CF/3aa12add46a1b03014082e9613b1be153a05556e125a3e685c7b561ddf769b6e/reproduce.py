#!/usr/bin/env python3
import hashlib
import json
import math
import pathlib
import sys
import numpy as np
import openpyxl
import pymupdf

WORKDIR = pathlib.Path(__file__).resolve().parent
VOR_PDF = WORKDIR / "s41467-025-55891-1.pdf"
SI_PDF = WORKDIR / "41467_2025_55891_MOESM1_ESM.pdf"
PEER_PDF = WORKDIR / "41467_2025_55891_MOESM2_ESM.pdf"
XLSX = WORKDIR / "41467_2025_55891_MOESM3_ESM.xlsx"


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def extract_polyline(drawing):
    pts = []
    for item in drawing["items"]:
        if item[0] == "l":
            if not pts or abs(pts[-1][0] - item[1].x) > 1e-6 or abs(pts[-1][1] - item[1].y) > 1e-6:
                pts.append((item[1].x, item[1].y))
            pts.append((item[2].x, item[2].y))
        elif item[0] == "c":
            if not pts:
                pts.append((item[1].x, item[1].y))
            pts.append((item[4].x, item[4].y))
    return np.array(pts, dtype=np.float64)


def x_envelope(arr):
    xr = np.round(arr[:, 0], 3)
    ux = np.unique(xr)
    ymin = np.array([arr[xr == v, 1].min() for v in ux])
    ymax = np.array([arr[xr == v, 1].max() for v in ux])
    ymid = np.array([arr[xr == v, 1].mean() for v in ux])
    return ux, ymin, ymax, ymid


def load_pxrd_columns(wb, sheet_name):
    rows = list(wb[sheet_name].iter_rows(values_only=True))
    out = {}
    ncols = max(len(r) for r in rows[:4])
    for c in range(1, ncols, 3):
        if c + 2 >= ncols:
            continue
        label = str(rows[0][c]).strip()
        xs, ys, ns = [], [], []
        for r in rows[2:]:
            if c + 2 < len(r) and isinstance(r[c], (int, float)) and isinstance(r[c + 1], (int, float)):
                xs.append(float(r[c]))
                ys.append(int(round(float(r[c + 1]))))
                ns.append(float(r[c + 2]) if isinstance(r[c + 2], (int, float)) else math.nan)
        out[label] = (np.array(xs, dtype=np.float64), np.array(ys, dtype=np.int64), np.array(ns, dtype=np.float64))
    return out


def compare_pxrd_pair(a, b):
    x1, y1, n1 = a
    x2, y2, n2 = b
    m1 = {round(float(x), 5): (int(y), float(n)) for x, y, n in zip(x1, y1, n1)}
    m2 = {round(float(x), 5): (int(y), float(n)) for x, y, n in zip(x2, y2, n2)}
    common = sorted(set(m1.keys()) & set(m2.keys()))
    cy1 = np.array([m1[k][0] for k in common], dtype=np.int64)
    cy2 = np.array([m2[k][0] for k in common], dtype=np.int64)
    cn1 = np.array([m1[k][1] for k in common], dtype=np.float64)
    cn2 = np.array([m2[k][1] for k in common], dtype=np.float64)
    hi_idx = [i for i, k in enumerate(common) if k >= 50.0]
    hi_y1 = cy1[hi_idx]
    hi_y2 = cy2[hi_idx]
    log10_p_all = float(np.sum(np.log10(1.0 / (2.0 * np.sqrt(np.pi * np.maximum(cy1.astype(np.float64), 1.0))))))
    log10_p_hi = float(np.sum(np.log10(1.0 / (2.0 * np.sqrt(np.pi * np.maximum(hi_y1.astype(np.float64), 1.0))))))
    return {
        "n_common": len(common),
        "exact_raw_counts": int(np.sum(cy1 == cy2)),
        "exact_normalized": int(np.sum(np.isclose(cn1, cn2, rtol=0.0, atol=1e-9))),
        "max_abs_diff_counts": int(np.max(np.abs(cy1 - cy2))),
        "pearson_r": float(np.corrcoef(cy1.astype(np.float64), cy2.astype(np.float64))[0, 1]),
        "high_angle_n": len(hi_idx),
        "high_angle_exact": int(np.sum(hi_y1 == hi_y2)),
        "high_angle_mean_counts": float(np.mean(hi_y1)),
        "poisson_log10_p_all": round(log10_p_all, 1),
        "poisson_log10_p_high_angle": round(log10_p_hi, 1),
    }


def main():
    hashes = {
        VOR_PDF.name: sha256_file(VOR_PDF),
        SI_PDF.name: sha256_file(SI_PDF),
        PEER_PDF.name: sha256_file(PEER_PDF),
        XLSX.name: sha256_file(XLSX),
    }

    doc = pymupdf.open(VOR_PDF)
    page7 = doc[6]
    drawings = page7.get_drawings()
    p19 = extract_polyline(drawings[19])
    p20 = extract_polyline(drawings[20])
    ux19, min19, max19, mid19 = x_envelope(p19)
    ux20, min20, max20, mid20 = x_envelope(p20)
    common_ux = np.intersect1d(ux19, ux20)
    i19 = np.searchsorted(ux19, common_ux)
    i20 = np.searchsorted(ux20, common_ux)
    dy_mid = mid20[i20] - mid19[i19]
    dy_min = min20[i20] - min19[i19]
    dy_max = max20[i20] - max19[i19]
    shift_y = float(np.median(dy_mid))
    hi_mask = common_ux > 315.0

    pdf_fig5e = {
        "before_vertices": int(len(p19)),
        "after_vertices": int(len(p20)),
        "before_unique_x": int(len(ux19)),
        "after_unique_x": int(len(ux20)),
        "shared_exact_x_bins": int(len(common_ux)),
        "median_shift_y_pt": round(shift_y, 6),
        "envelope_pearson_r": round(float(np.corrcoef(mid19[i19], mid20[i20])[0, 1]), 10),
        "high_angle_bins": int(np.sum(hi_mask)),
        "high_angle_max_abs_resid_pt": round(float(np.max(np.abs(dy_min[hi_mask] - shift_y))), 6),
        "high_angle_pearson_r": round(float(np.corrcoef(min19[i19[hi_mask]], min20[i20[hi_mask]])[0, 1]), 10),
    }

    wb = openpyxl.load_workbook(XLSX, data_only=True, read_only=True)
    p1b = load_pxrd_columns(wb, "Figure 1b")
    p5d = load_pxrd_columns(wb, "Figure 5d")
    p5e = load_pxrd_columns(wb, "Figure 5e")
    p5f = load_pxrd_columns(wb, "Figure 5f")

    fig5e_dup = compare_pxrd_pair(p5e["Ni-Al before"], p5e["Ni-Al after"])
    fig1b_5e_match = compare_pxrd_pair(p1b["Ni-Al-MOF"], p5e["Ni-Al before"])
    fig1b_5d_swap = compare_pxrd_pair(p1b["Ni-Fe-MOF"], p5d["Ni-Nb before"])

    p41 = extract_polyline(drawings[41])
    t41 = 4.99975 + (p41[:, 0] - p41[:, 0].min()) / (p41[:, 0].max() - p41[:, 0].min()) * (79.29787 - 4.99975)
    y41 = p41[:, 1].max() - p41[:, 1]
    o41 = np.argsort(t41)
    g_t = np.linspace(6.0, 78.0, 5000)
    gy_pdf5d = np.interp(g_t, t41[o41], y41[o41])
    r_5d_vs_1b_fe = float(np.corrcoef(gy_pdf5d, np.interp(g_t, p1b["Ni-Fe-MOF"][0], p1b["Ni-Fe-MOF"][2]))[0, 1])
    r_5d_vs_1b_nb = float(np.corrcoef(gy_pdf5d, np.interp(g_t, p1b["Ni-Nb-MOF"][0], p1b["Ni-Nb-MOF"][2]))[0, 1])

    rows_2a = list(wb["Figure 2a"].iter_rows(values_only=True))
    rows_2b = list(wb["Figure 2b"].iter_rows(values_only=True))
    rows_s7 = list(wb["Supplementary Fig. 7"].iter_rows(values_only=True))

    map_2a = {int(r[1]): (float(r[2]), float(r[3])) for r in rows_2a[1:] if r[1] is not None}
    map_2b = {int(r[1]): (float(r[2]), float(r[3])) for r in rows_2b[1:] if r[1] is not None}

    s7a_light_matches = 0
    s7a_light_total = 0
    s7a_dark = []
    for r in rows_s7[2:]:
        t = int(r[1])
        cond = str(r[2]).strip()
        co, ch4 = float(r[3]), float(r[4])
        if cond == "Light":
            s7a_light_total += 1
            src_t = t - 20 if t <= 200 else t - 120
            if map_2a[src_t] == (ch4, co):
                s7a_light_matches += 1
        elif t >= 220:
            s7a_dark.append((t, co, ch4))

    s7b_light_matches = 0
    s7b_light_total = 0
    s7b_dark = []
    for r in rows_s7[2:]:
        t = int(r[6])
        cond = str(r[7]).strip()
        co, ch4 = float(r[8]), float(r[9])
        if cond == "Light":
            s7b_light_total += 1
            src_t = t - 20 if t <= 220 else t
            if map_2b[src_t] == (ch4, co):
                s7b_light_matches += 1
        elif t >= 240:
            s7b_dark.append((t, co, ch4))

    s7a_dark_exact_2x = sum(1 for _, co, ch4 in s7a_dark if abs(ch4 - 2.0 * co) < 1e-12)
    s7b_dark_exact_10x_swap = sum(
        1
        for (_, co_a, ch4_a), (_, co_b, ch4_b) in zip(s7a_dark, s7b_dark)
        if abs(ch4_b - 10.0 * co_a) < 1e-12 and abs(co_b - 10.0 * ch4_a) < 1e-12
    )

    def check_fig4_errors(sheet_name, col_pairs, expected_pcts):
        rows = list(wb[sheet_name].iter_rows(values_only=True))
        checked = 0
        exact = 0
        max_resid = 0.0
        idx_p = 0
        for r in rows[1:]:
            for vc, ec in col_pairs:
                v = float(r[vc])
                e = float(r[ec])
                if v == 0.0:
                    continue
                p = expected_pcts[idx_p] if isinstance(expected_pcts, list) else expected_pcts
                idx_p += 1
                checked += 1
                pred = round(v * p, 5)
                resid = abs(e - pred)
                max_resid = max(max_resid, resid)
                if resid <= 1e-9:
                    exact += 1
        return {"checked": checked, "exact_5dp": exact, "max_resid": max_resid}

    f4a_check = check_fig4_errors("Figure 4a", [(2, 3), (4, 5)], [0.043, 0.04, 0.055, 0.05, 0.035, 0.06, 0.05, 0.055])
    f4b_check = check_fig4_errors("Figure 4b", [(2, 3), (4, 5)], 0.05)
    f4c_check = check_fig4_errors("Figure 4c", [(2, 3)], [0.05, 0.04, 0.04, 0.03])

    r4a = list(wb["Figure 4a"].iter_rows(values_only=True))
    r4c = list(wb["Figure 4c"].iter_rows(values_only=True))
    shared_tails = {
        "tail_32311_diff": round(float(r4a[4][2]) - float(r4c[2][2]), 8),
        "tail_2181_diff_4a_4c1": round(float(r4a[5][2]) - float(r4c[3][2]), 8),
        "tail_2181_diff_4a_4c2": round(float(r4a[5][2]) - float(r4c[4][2]), 8),
    }

    xps_raw = []
    for sn in wb.sheetnames:
        if not (sn.startswith("Figure 6") or any(sn == f"Supplementary Fig. {k}" for k in range(29, 42))):
            continue
        rows = list(wb[sn].iter_rows(values_only=True))
        ncols = max(len(r) for r in rows)
        for c in range(ncols):
            hdr = " ".join(str(rows[ri][c]) for ri in range(min(4, len(rows))) if c < len(rows[ri]) and rows[ri][c] is not None)
            if "CPS_Region" in hdr:
                vals = [float(r[c]) for r in rows[3:] if c < len(r) and isinstance(r[c], (int, float))]
                if len(vals) >= 50 and min(vals) > 10.0:
                    xps_raw.append((sn, c, np.array(vals, dtype=np.float64)))

    xps_dup_pairs = 0
    for i in range(len(xps_raw)):
        for j in range(i + 1, len(xps_raw)):
            a1, a2 = xps_raw[i][2], xps_raw[j][2]
            if abs(len(a1) - len(a2)) <= 5:
                n = min(len(a1), len(a2))
                if float(np.corrcoef(a1[:n], a2[:n])[0, 1]) > 0.995:
                    xps_dup_pairs += 1

    assert fig5e_dup["exact_raw_counts"] == 7346 and fig5e_dup["n_common"] == 7346
    assert pdf_fig5e["high_angle_max_abs_resid_pt"] < 0.025
    assert fig1b_5d_swap["exact_raw_counts"] == 7346 and fig1b_5d_swap["n_common"] == 7346
    assert r_5d_vs_1b_fe > 0.99 and r_5d_vs_1b_nb < 0.75
    assert s7a_light_matches == 11 and s7b_light_matches == 11
    assert s7a_dark_exact_2x == 5 and s7b_dark_exact_10x_swap == 5
    assert f4a_check["exact_5dp"] == 8 and f4b_check["exact_5dp"] == 40 and f4c_check["exact_5dp"] == 4
    assert shared_tails["tail_32311_diff"] == 3250.0
    assert shared_tails["tail_2181_diff_4a_4c1"] == 5611.0
    assert shared_tails["tail_2181_diff_4a_4c2"] == 5310.0

    report = {
        "doi": "10.1038/s41467-025-55891-1",
        "pmcid": "PMC11736132",
        "sha256": hashes,
        "finding_1_fig5e_pdf_vectors": pdf_fig5e,
        "finding_1_fig5e_source_data": fig5e_dup,
        "finding_1_fig1b_vs_fig5e": fig1b_5e_match,
        "finding_2_fig1b_nife_vs_fig5d_ninb_before": fig1b_5d_swap,
        "finding_2_pdf_fig5d_black_r": {
            "vs_fig1b_nife": round(r_5d_vs_1b_fe, 8),
            "vs_fig1b_ninb": round(r_5d_vs_1b_nb, 8),
        },
        "finding_3_supfig7_vs_fig2": {
            "s7a_light_exact_matches": f"{s7a_light_matches}/{s7a_light_total}",
            "s7b_light_exact_matches": f"{s7b_light_matches}/{s7b_light_total}",
            "s7a_dark_exact_ch4_eq_2co": f"{s7a_dark_exact_2x}/{len(s7a_dark)}",
            "s7b_dark_exact_10x_swapped_s7a": f"{s7b_dark_exact_10x_swap}/{len(s7b_dark)}",
        },
        "finding_4_fig4_synthetic_errors": {
            "fig4a": f4a_check,
            "fig4b": f4b_check,
            "fig4c": f4c_check,
            "shared_fractional_tails": shared_tails,
        },
        "negative_controls": {
            "xps_raw_series_audited": len(xps_raw),
            "xps_high_corr_pairs": xps_dup_pairs,
            "fig5d_after_distinct_from_before_r": round(
                float(
                    np.corrcoef(
                        np.interp(g_t, p5d["Ni-Nb before"][0], p5d["Ni-Nb before"][2]),
                        np.interp(g_t, p5d["Ni-Nb after"][0], p5d["Ni-Nb after"][2]),
                    )[0, 1]
                ),
                6,
            ),
            "fig5f_after_distinct_from_before_r": round(
                float(
                    np.corrcoef(
                        np.interp(g_t, p5f["Ni-Fe before"][0], p5f["Ni-Fe before"][2]),
                        np.interp(g_t, p5f["Ni-Fe after"][0], p5f["Ni-Fe after"][2]),
                    )[0, 1]
                ),
                6,
            ),
        },
        "verdict": "PUBLISH_MAJOR_INTEGRITY_FINDING",
    }
    print(json.dumps(report, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
