import hashlib
import subprocess
import sys
from pathlib import Path

import numpy as np
from scipy.ndimage import gaussian_filter, map_coordinates
from scipy.optimize import least_squares

PDF_DIGEST = "b35d6cce4a8c91b49ac12c31ca99a8c6f3e0c3af5726f188ec246513c03ef2c2"
SOURCE_DIGEST = "6d44a37a96cf8b4657588441fb13e0cb6bde863f230ec573fb229d7c986740b2"
SOURCE_SIZE = (1200, 98)

FIG3A = [
    ("3A p-IkB-a", (158, 255, 215, 762)),
    ("3A IkB-a", (269, 368, 215, 762)),
    ("3A beta-actin", (382, 471, 218, 761)),
]

FIG4B = [
    ("4B Nrf2", (771, 832, 181, 592)),
    ("4B p-AKT", (847, 912, 181, 592)),
    ("4B AKT", (922, 985, 181, 592)),
    ("4B beta-actin", (996, 1058, 181, 592)),
]

FIG5A = [
    ("5A TLR4", (203, 293, 193, 761)),
    ("5A TRAF6", (304, 393, 193, 761)),
    ("5A p-JNK", (404, 494, 193, 761)),
    ("5A JNK", (506, 594, 193, 761)),
    ("5A p-ERK", (606, 696, 193, 761)),
    ("5A ERK", (708, 797, 193, 761)),
    ("5A p-P38", (809, 898, 193, 761)),
    ("5A P38", (910, 999, 193, 761)),
    ("5A beta-actin", (1012, 1095, 193, 761)),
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

    my, mx = 4, 8
    y_fit, x_fit = np.mgrid[my : h - my, mx : w // 2]
    y_ev, x_ev = np.mgrid[my : h - my, w // 2 + 4 : w - mx]

    def loss(z):
        return (norm(sample(z, y_fit, x_fit)) - norm(b[y_fit, x_fit])).ravel()

    fit = least_squares(
        loss,
        [0.0, 0.0, sx0, sy0],
        bounds=([-20, -18, sx0 * 0.72, sy0 * 0.65], [20, 18, sx0 * 1.28, sy0 * 1.35]),
        max_nfev=80,
    )
    matched = sample(fit.x, y_ev, x_ev)
    target = b[y_ev, x_ev]
    dm = detail(matched, 1.5)
    db = detail(b, 1.5)
    hm = np.diff(matched, axis=1)
    sh_d, sh_h = [], []
    for dx, dy in [(8, 0), (-8, 0), (0, 8), (0, -8)]:
        ys = np.clip(y_ev + dy, 0, h - 1)
        xs = np.clip(x_ev + dx, 0, w - 1)
        sh_d.append(corr(dm, db[ys, xs]))
        sh_h.append(corr(hm, np.diff(b[ys, xs], axis=1)))
    return (
        corr(matched, target),
        corr(dm, detail(target, 1.5)),
        corr(hm, np.diff(target, axis=1)),
        max(sh_d),
        max(sh_h),
        fit.x.round(4).tolist(),
    )


def run_pdf(pdf_path):
    import pymupdf

    raw = Path(pdf_path).read_bytes()
    if hashlib.sha256(raw).hexdigest() != PDF_DIGEST:
        raise ValueError("Unexpected publisher PDF")
    doc = pymupdf.open(stream=raw, filetype="pdf")

    def raster(ref):
        pix = pymupdf.Pixmap(doc, ref)
        if pix.colorspace and pix.colorspace.name != "DeviceRGB":
            pix = pymupdf.Pixmap(pymupdf.csRGB, pix)
        return np.frombuffer(pix.samples, np.uint8).reshape(pix.height, pix.width, 3).astype(float)

    f3 = raster(109)
    f4 = raster(133)
    f5 = raster(142)
    strips = [(n, f3[y0:y1, x0:x1]) for n, (y0, y1, x0, x1) in FIG3A]
    strips += [(n, f4[y0:y1, x0:x1]) for n, (y0, y1, x0, x1) in FIG4B]
    strips += [(n, f5[y0:y1, x0:x1]) for n, (y0, y1, x0, x1) in FIG5A]

    results = []
    for i in range(len(strips)):
        for j in range(i + 1, len(strips)):
            n1, a = strips[i]
            n2, b = strips[j]
            r, rd, rh, sd, sh, fit = compare(a, b)
            results.append((rd, r, rh, sd, sh, n1, n2, fit))
    results.sort(reverse=True)
    for row in results[:8]:
        print(row[5], "vs", row[6], "raw=", row[1], "detail=", row[0], "hdiff=", row[2], "shift_hd=", row[4])
    for row in results:
        if row[5] == "3A beta-actin" and row[6] == "4B beta-actin":
            print("CONTROL", row[5], "vs", row[6], "raw=", row[1], "detail=", row[0], "hdiff=", row[2])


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
        "source.jpg 3A beta-actin vs 5A beta-actin",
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
