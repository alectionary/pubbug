#!/usr/bin/env python3
import hashlib
import json
import re
from pathlib import Path

import numpy as np
import pymupdf
from PIL import Image


BASE_DIR = Path(__file__).resolve().parent
PDF_PATH = BASE_DIR / "PMC12947865.1.pdf"
SM_PATH = BASE_DIR / "sciadv.ady6378_sm.pdf"
F3_JPG = BASE_DIR / "sciadv.ady6378-f3.jpg"
F5_JPG = BASE_DIR / "sciadv.ady6378-f5.jpg"

EXPECTED_SHA256 = {
    "PMC12947865.1.pdf": "4602cef7f1208dc36ccdce831dbfa8fdea7c6fbe2e864adaf332bfa9eeab7bd5",
    "sciadv.ady6378_sm.pdf": "5090cf79049e81273054436f5ffe33124d5fd99b5d6ea6ad8558281d0cc0e7b2",
    "sciadv.ady6378-f3.jpg": "b141ebfa6f3318eb71f1ac30e43f818edacfeb0b658afa79f6c08ccddfc23ddb",
    "sciadv.ady6378-f5.jpg": "61381040379b3cac6e74092b240adc3dfd20249c6428a5c48798a85a3eec2786",
}


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def extract_vertices(drawing: dict) -> np.ndarray:
    pts = []
    for item in drawing["items"]:
        op = item[0]
        if op == "l":
            if not pts or (abs(pts[-1][0] - item[1].x) > 1e-6 or abs(pts[-1][1] - item[1].y) > 1e-6):
                pts.append((item[1].x, item[1].y))
            pts.append((item[2].x, item[2].y))
        elif op == "c":
            if not pts:
                pts.append((item[1].x, item[1].y))
            pts.append((item[4].x, item[4].y))
    return np.array(pts, dtype=float)


def count_extrema(y: np.ndarray) -> int:
    dy = np.diff(y)
    nz = dy[np.abs(dy) > 1e-9]
    if len(nz) < 2:
        return 0
    return int(np.sum(np.diff(np.sign(nz)) != 0))


def verify_fig3b_vectors(doc: pymupdf.Document) -> dict:
    page = doc[2]
    drawings = page.get_drawings()

    named_indices = {
        "SN": 125,
        "TOP": 126,
        "OAR": 127,
        "CE": 131,
        "OCR": 132,
    }
    curves = {}
    for label, idx in named_indices.items():
        d = drawings[idx]
        pts = extract_vertices(d)
        curves[label] = {
            "draw_idx": idx,
            "n_vertices": int(len(pts)),
            "n_extrema": count_extrema(pts[:, 1]),
            "x_range_pt": [round(float(pts[:, 0].min()), 4), round(float(pts[:, 0].max()), 4)],
            "y_range_pt": [round(float(pts[:, 1].min()), 4), round(float(pts[:, 1].max()), 4)],
            "width_pt": round(float(pts[:, 0].max() - pts[:, 0].min()), 4),
            "rgb": [round(float(c), 4) for c in d["color"]],
            "pts": pts,
        }

    ce_pts = curves["CE"]["pts"]
    ocr_pts = curves["OCR"]["pts"]
    oar_pts = curves["OAR"]["pts"]
    sn_pts = curves["SN"]["pts"]
    top_pts = curves["TOP"]["pts"]

    assert len(ce_pts) == 1024 and len(ocr_pts) == 1024
    assert curves["CE"]["n_extrema"] == 564 and curves["OCR"]["n_extrema"] == 564

    dx = ocr_pts[:, 0] - ce_pts[:, 0]
    dy = ocr_pts[:, 1] - ce_pts[:, 1]
    shift_x = float(np.median(dx))
    shift_y = float(np.median(dy))
    max_res_x = float(np.max(np.abs(dx - shift_x)))
    max_res_y = float(np.max(np.abs(dy - shift_y)))
    rms_y = float(np.sqrt(np.mean((dy - shift_y) ** 2)))
    pearson_r = float(np.corrcoef(ce_pts[:, 1], ocr_pts[:, 1])[0, 1])
    diff_r = float(np.corrcoef(np.diff(ce_pts[:, 1]), np.diff(ocr_pts[:, 1]))[0, 1])

    assert shift_x == 0.0
    assert abs(shift_y - 25.34) < 0.001
    assert max_res_x == 0.0
    assert max_res_y <= 0.00105
    assert pearson_r > 0.9999999
    assert diff_r > 0.999999

    stream = page.read_contents().decode("latin1")
    blocks = re.findall(r"([0-9.\s]+RG\s+q 1 0 0 1 382\.72 ([0-9.]+) cm.*?S\s+Q)", stream, re.S)
    assert len(blocks) == 2
    y_origins = [float(b[1]) for b in blocks]
    raw_coords = [re.findall(r"([-0-9.]+)\s+([-0-9.]+)\s+[ml]", b[0]) for b in blocks]
    assert len(raw_coords[0]) == 1025 and len(raw_coords[1]) == 1025

    raw_dx = np.array([float(c[0]) for c in raw_coords[1]]) - np.array([float(c[0]) for c in raw_coords[0]])
    raw_dy = np.array([float(c[1]) for c in raw_coords[1]]) - np.array([float(c[1]) for c in raw_coords[0]])
    assert float(np.max(np.abs(raw_dx))) == 0.0
    n_exact_zero_dy = int(np.sum(np.abs(raw_dy) < 1e-9))
    n_minus_001_dy = int(np.sum(np.abs(raw_dy + 0.001) < 1e-9))
    assert n_exact_zero_dy + n_minus_001_dy == 1025

    oar_ce_r = float(np.corrcoef(oar_pts[:, 1], ce_pts[:, 1])[0, 1])
    oar_ce_diff_r = float(np.corrcoef(np.diff(oar_pts[:, 1]), np.diff(ce_pts[:, 1]))[0, 1])
    xg = np.linspace(383.0, 493.0, 1000)
    sn_top_diff_r = float(
        np.corrcoef(
            np.diff(np.interp(xg, sn_pts[:, 0], sn_pts[:, 1])),
            np.diff(np.interp(xg, top_pts[:, 0], top_pts[:, 1])),
        )[0, 1]
    )

    assert abs(oar_ce_diff_r) < 0.35
    assert abs(sn_top_diff_r) < 0.15

    summary_curves = {k: {fk: fv for fk, fv in v.items() if fk != "pts"} for k, v in curves.items()}
    return {
        "curves": summary_curves,
        "ce_vs_ocr": {
            "n_vertices": 1024,
            "n_extrema": 564,
            "shift_pt": [round(shift_x, 6), round(shift_y, 6)],
            "max_residual_pt": [round(max_res_x, 6), round(max_res_y, 6)],
            "rms_residual_y_pt": round(rms_y, 6),
            "pearson_r": round(pearson_r, 10),
            "first_diff_r": round(diff_r, 10),
            "raw_stream_ctm_y": y_origins,
            "raw_stream_ctm_dy": round(y_origins[0] - y_origins[1], 4),
            "raw_stream_ops": 1025,
            "raw_stream_dx_exact_zero": 1025,
            "raw_stream_dy_exact_zero": n_exact_zero_dy,
            "raw_stream_dy_minus_0001": n_minus_001_dy,
        },
        "negative_controls": {
            "oar_vs_ce_level_r": round(oar_ce_r, 6),
            "oar_vs_ce_first_diff_r": round(oar_ce_diff_r, 6),
            "sn_vs_top_first_diff_r": round(sn_top_diff_r, 6),
        },
    }


def norm_ink(patch: np.ndarray) -> np.ndarray:
    g = 255.0 - patch.mean(axis=2)
    m = float(g.max())
    return g / m if m > 0 else g


def gray_centroid(roi: np.ndarray, y0: int, y1: int) -> np.ndarray:
    sub = 255.0 - roi[y0:y1].mean(axis=2)
    sub[sub < 40.0] = 0.0
    ys = np.arange(y0, y1)[:, None]
    wsum = sub.sum(axis=0)
    return np.where(wsum > 0, (sub * ys).sum(axis=0) / np.maximum(wsum, 1e-9), np.nan)


def verify_fig5c_xrd(doc: pymupdf.Document) -> dict:
    p5 = doc[4]
    imgs = p5.get_images(full=True)
    base = doc.extract_image(imgs[0][0])
    tmp_img_path = BASE_DIR / "_tmp_fig5_check.jpeg"
    tmp_img_path.write_bytes(base["image"])
    im5 = np.array(Image.open(tmp_img_path))
    tmp_img_path.unlink()

    h5, w5 = im5.shape[:2]
    crop = im5[: int(h5 * 0.54), int(w5 * 0.56) :]
    roi = crop[:, 495:1345]

    c_cath = gray_centroid(roi, 700, 748)
    c_anod = gray_centroid(roi, 972, 1020)
    sl_base = slice(5, 325)
    a, b = c_cath[sl_base], c_anod[sl_base]
    m = ~np.isnan(a) & ~np.isnan(b)
    d = b[m] - a[m]
    base_trace_r = float(np.corrcoef(a[m], b[m])[0, 1])
    base_diff_r = float(np.corrcoef(np.diff(a[m]), np.diff(b[m]))[0, 1])
    base_std_px = float(np.std(d))
    base_max_dev_px = float(np.max(np.abs(d - np.median(d))))

    assert base_trace_r > 0.99
    assert base_diff_r > 0.85
    assert base_std_px < 0.25

    regions = {}
    specs = [
        ("baseline_10_37_deg", 700, 748, 5, 325),
        ("peak_111_38_43_deg", 600, 748, 340, 390),
        ("peak_200_44_49_deg", 600, 748, 420, 470),
        ("baseline_50_65_deg", 700, 748, 480, 660),
        ("peak_220_66_71_deg", 485, 748, 680, 740),
        ("baseline_71_80_deg", 700, 748, 735, 845),
    ]
    for name, y0, y1, x0, x1 in specs:
        pa = norm_ink(roi[y0:y1, x0:x1])
        best = (-1.0, 0, 0)
        for dy in range(270, 275):
            for dx in range(-2, 3):
                pb = norm_ink(roi[y0 + dy : y1 + dy, x0 + dx : x1 + dx])
                r = float(np.corrcoef(pa.ravel(), pb.ravel())[0, 1])
                if r > best[0]:
                    best = (r, dx, dy)
        regions[name] = {"best_2d_r": round(best[0], 6), "dx_px": best[1], "dy_px": best[2]}
        assert best[0] > 0.93

    p_foil = gray_centroid(roi, 210, 245)[sl_base]
    p_pdnp = gray_centroid(roi, 440, 475)[sl_base]
    m_foil = ~np.isnan(p_foil) & ~np.isnan(a)
    m_pdnp = ~np.isnan(p_pdnp) & ~np.isnan(a)
    foil_diff_r = float(np.corrcoef(np.diff(p_foil[m_foil]), np.diff(a[m_foil]))[0, 1])
    pdnp_diff_r = float(np.corrcoef(np.diff(p_pdnp[m_pdnp]), np.diff(a[m_pdnp]))[0, 1])
    assert abs(foil_diff_r) < 0.25
    assert abs(pdnp_diff_r) < 0.25

    f5 = np.array(Image.open(F5_JPG))
    hf, wf = f5.shape[:2]
    f5c = f5[: int(hf * 0.54), int(wf * 0.56) :]
    g = f5c.mean(axis=2)
    xs = np.where((g < 180).sum(axis=0) > f5c.shape[0] * 0.5)[0]
    xl, xr = int(xs[xs > f5c.shape[1] * 0.2][0]) + 3, int(xs[-1]) - 3
    sub5 = 255.0 - f5c[:, xl:xr].mean(axis=2)
    y0 = int(f5c.shape[0] * 0.455)
    y1 = int(f5c.shape[0] * 0.490)
    best_jpg_r, best_jpg_dy = -1.0, 0
    for dy in range(int(f5c.shape[0] * 0.15), int(f5c.shape[0] * 0.20)):
        if y1 + dy >= f5c.shape[0]:
            break
        r = float(
            np.corrcoef(
                sub5[y0:y1, 10 : int((xr - xl) * 0.38)].ravel(),
                sub5[y0 + dy : y1 + dy, 10 : int((xr - xl) * 0.38)].ravel(),
            )[0, 1]
        )
        if r > best_jpg_r:
            best_jpg_r, best_jpg_dy = r, dy
    assert best_jpg_r > 0.99

    return {
        "embedded_pdf_image_px": [int(w5), int(h5)],
        "baseline_10_37_deg_trace": {
            "n_cols": int(m.sum()),
            "level_r": round(base_trace_r, 6),
            "first_diff_r": round(base_diff_r, 6),
            "median_dy_px": round(float(np.median(d)), 3),
            "std_dy_px": round(base_std_px, 3),
            "max_abs_dev_px": round(base_max_dev_px, 3),
        },
        "regions_2d_corr": regions,
        "negative_controls": {
            "pd_foil_vs_cathode_first_diff_r": round(foil_diff_r, 6),
            "pd_pdnp_vs_cathode_first_diff_r": round(pdnp_diff_r, 6),
        },
        "standalone_f5_jpg_baseline_2d_r": round(best_jpg_r, 6),
        "standalone_f5_jpg_dy_px": int(best_jpg_dy),
    }


def main() -> None:
    hashes = {}
    for fname, expected in EXPECTED_SHA256.items():
        actual = sha256_file(BASE_DIR / fname)
        assert actual == expected, f"Hash mismatch for {fname}: {actual} != {expected}"
        hashes[fname] = actual

    doc = pymupdf.open(PDF_PATH)
    result = {
        "doi": "10.1126/sciadv.ady6378",
        "pmcid": "PMC12947865",
        "sha256": hashes,
        "finding_1_fig3b_esr_ce_vs_ocr": verify_fig3b_vectors(doc),
        "finding_2_fig5c_xrd_cathode_vs_anode": verify_fig5c_xrd(doc),
        "status": "PASS",
    }
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
