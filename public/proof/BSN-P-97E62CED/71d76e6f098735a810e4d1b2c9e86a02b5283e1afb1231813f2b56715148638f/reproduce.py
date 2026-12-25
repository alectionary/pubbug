import hashlib
import subprocess
import sys
from pathlib import Path

import numpy as np
from scipy.ndimage import gaussian_filter, map_coordinates
from scipy.optimize import least_squares

PDF_DIGEST = "7fe28d8debf7d7d708f0940ddb385c22f31315181dc8cc703f4b205df784abd9"
SOURCE_DIGEST = "57443369192c54d01d74b773cc4dcddf2e2bfe3e8e2150e34cb118d1ecc6073c"
SOURCE_SIZE = (1200, 100)

FIG1_XREFS = [10, 11, 12, 13, 14, 15, 16, 17, 18]
FIG3_XREFS = [39, 40, 41, 42, 43, 44, 45, 46, 37, 38]
SUPP5_XREFS = [104, 105, 106, 107, 108]

FIG1D = [
    ("p85", (1126, 1166, 228, 503)),
    ("B-Myb", (1178, 1216, 229, 505)),
    ("p53", (1229, 1277, 229, 505)),
    ("P16", (1289, 1334, 229, 505)),
    ("RB", (1346, 1382, 229, 505)),
    ("GAPDH", (1395, 1436, 229, 505)),
]

FIG3C = [
    ("p85", (563, 607, 331, 625)),
    ("B-Myb", (621, 663, 332, 627)),
    ("p53", (677, 729, 332, 627)),
    ("P16", (743, 792, 332, 627)),
    ("RB", (806, 846, 332, 627)),
    ("GAPDH", (860, 905, 332, 627)),
]

SUPP5 = [
    ("p85", (21, 83, 218, 563)),
    ("B-Myb", (93, 143, 218, 566)),
    ("p53", (155, 214, 218, 566)),
    ("P16", (224, 277, 218, 566)),
    ("RB", (290, 350, 218, 566)),
    ("GAPDH", (361, 424, 218, 566)),
]


def norm(a):
    s = a.std()
    return (a - a.mean()) / (s if s > 1e-8 else 1.0)


def corr(a, b):
    return round(float((norm(a) * norm(b)).mean()), 4)


def detail(a, sigma=1.5):
    return a - gaussian_filter(a, sigma)


def compare(a, b):
    a = a.mean(axis=2) if a.ndim == 3 else a
    b = b.mean(axis=2) if b.ndim == 3 else b
    h, w = b.shape
    base = gaussian_filter(a, 0.5)
    sx0, sy0 = a.shape[1] / w, a.shape[0] / h

    def sample(z, y, x):
        u, v, sx, sy = z
        return map_coordinates(base, [y * sy + v, x * sx + u], order=1, mode="nearest")

    my, mx = 3, 6
    y_fit, x_fit = np.mgrid[my : h - my, mx : w // 2]
    y_ev, x_ev = np.mgrid[my : h - my, w // 2 + 4 : w - mx]

    def loss(z):
        return (norm(sample(z, y_fit, x_fit)) - norm(b[y_fit, x_fit])).ravel()

    fit = least_squares(
        loss,
        [0.0, 0.0, sx0, sy0],
        bounds=([-18, -14, sx0 * 0.72, sy0 * 0.65], [18, 14, sx0 * 1.28, sy0 * 1.35]),
        max_nfev=80,
    )
    matched = sample(fit.x, y_ev, x_ev)
    target = b[y_ev, x_ev]
    dm = detail(matched, 1.5)
    db = detail(b, 1.5)
    hm = np.diff(matched, axis=1)
    shifts_det = []
    shifts_hd = []
    for dx, dy in [(8, 0), (-8, 0), (0, 8), (0, -8)]:
        ys = np.clip(y_ev + dy, 0, h - 1)
        xs = np.clip(x_ev + dx, 0, w - 1)
        shifts_det.append(corr(dm, db[ys, xs]))
        shifts_hd.append(corr(hm, np.diff(b[ys, xs], axis=1)))
    return (
        corr(matched, target),
        corr(dm, detail(target, 1.5)),
        corr(hm, np.diff(target, axis=1)),
        max(shifts_det),
        max(shifts_hd),
        fit.x.round(4).tolist(),
    )


def run_pdf(pdf_path):
    import pymupdf

    raw = Path(pdf_path).read_bytes()
    if hashlib.sha256(raw).hexdigest() != PDF_DIGEST:
        raise ValueError("Unexpected publisher PDF")
    doc = pymupdf.open(stream=raw, filetype="pdf")

    def stitch(xrefs):
        parts = []
        for ref in xrefs:
            pix = pymupdf.Pixmap(doc, ref)
            if pix.colorspace and pix.colorspace.name != "DeviceRGB":
                pix = pymupdf.Pixmap(pymupdf.csRGB, pix)
            parts.append(np.frombuffer(pix.samples, np.uint8).reshape(pix.height, pix.width, 3).astype(float))
        return np.vstack(parts)

    f1 = stitch(FIG1_XREFS)
    f3 = stitch(FIG3_XREFS)
    s5 = stitch(SUPP5_XREFS)

    c1 = {n: f1[y0:y1, x0:x1] for n, (y0, y1, x0, x1) in FIG1D}
    c3 = {n: f3[y0:y1, x0:x1] for n, (y0, y1, x0, x1) in FIG3C}
    cs = {n: s5[y0:y1, x0:x1] for n, (y0, y1, x0, x1) in SUPP5}

    print("FIG 1D vs FIG 3C (same protein):")
    for n, _ in FIG1D:
        r, rd, rh, sd, sh, fit = compare(c1[n], c3[n])
        print(" ", n, "raw=", r, "detail=", rd, "hdiff=", rh, "shift_det=", sd, "shift_hd=", sh)

    print("CONTROL FIG 1D vs SUPP 5 (same protein):")
    for n, _ in FIG1D:
        r, rd, rh, sd, sh, fit = compare(c1[n], cs[n])
        print(" ", n, "raw=", r, "detail=", rd, "hdiff=", rh, "shift_det=", sd, "shift_hd=", sh)


def load_rgb_image(path, size):
    try:
        from PIL import Image

        return np.asarray(Image.open(path).convert("RGB"), dtype=float)
    except ImportError:
        raw = subprocess.check_output(
            ["ffmpeg", "-loglevel", "error", "-i", str(path), "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]
        )
        w, h = size
        return np.frombuffer(raw, np.uint8).reshape(h, w, 3).astype(float)


def run_source():
    src_path = Path(__file__).with_name("source.jpg")
    raw = src_path.read_bytes()
    if hashlib.sha256(raw).hexdigest() != SOURCE_DIGEST:
        raise ValueError("Unexpected source.jpg")
    rgb = load_rgb_image(src_path, SOURCE_SIZE)
    mid = rgb.shape[1] // 2
    a = rgb[:, :mid].mean(axis=2)
    b = rgb[:, mid:].mean(axis=2)
    h, w = b.shape
    my, mx = 6, 12
    y_ev, x_ev = np.mgrid[my : h - my, w // 2 + 8 : w - mx]
    m = a[y_ev, x_ev]
    t = b[y_ev, x_ev]
    dm = detail(m, 2.0)
    db = detail(b, 2.0)
    hm = np.diff(m, axis=1)
    sh_d, sh_h = [], []
    for dx, dy in [(16, 0), (-16, 0), (0, 16), (0, -16)]:
        ys = np.clip(y_ev + dy, 0, h - 1)
        xs = np.clip(x_ev + dx, 0, w - 1)
        sh_d.append(corr(dm, db[ys, xs]))
        sh_h.append(corr(hm, np.diff(b[ys, xs], axis=1)))
    print(
        "source.jpg 1D P16 vs 3C P16",
        "raw=", corr(m, t),
        "detail=", corr(dm, detail(t, 2.0)),
        "hdiff=", corr(hm, np.diff(t, axis=1)),
        "shift_det=", max(sh_d),
        "shift_hd=", max(sh_h),
    )


if __name__ == "__main__":
    if len(sys.argv) > 1:
        run_pdf(sys.argv[1])
    else:
        run_source()
