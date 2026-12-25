import hashlib
import subprocess
import sys
from pathlib import Path

import numpy as np
from scipy.ndimage import gaussian_filter, map_coordinates
from scipy.optimize import least_squares

PDF_DIGEST = "930b772aedbd1db4150a3bc69a06025e77a5abdc4847729402b11910c175e9bf"
SOURCE_DIGEST = "f1c4d7afa4363cc9baef5fadf4e3a0dcb0ed245f4f136acf0a1567f1388d2605"
SOURCE_SIZE = (1200, 196)

PAIRS_MKN45 = [
    ("2A MKN-45 EZH2", 112, (113, 174, 704, 890)),
    ("2A MKN-45 beta-actin", 112, (193, 252, 704, 890)),
    ("3D MKN-45 EZH2", 118, (1115, 1146, 412, 532)),
    ("3D MKN-45 beta-actin", 118, (1356, 1387, 412, 532)),
    ("4A OE EZH2", 169, (87, 127, 126, 273)),
    ("4A OE beta-actin", 169, (316, 356, 126, 273)),
]

PAIRS_6LINES = [
    ("2A 6lines EZH2", 112, (117, 177, 100, 592)),
    ("2A 6lines beta-actin", 112, (197, 257, 100, 592)),
    ("4B 6lines EZH2", 169, (124, 176, 700, 1149)),
    ("4B 6lines beta-actin", 169, (292, 345, 700, 1149)),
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

    my, mx = max(2, h // 12), max(4, w // 24)
    y_fit, x_fit = np.mgrid[my : h - my, mx : w // 2]
    y_ev, x_ev = np.mgrid[my : h - my, w // 2 + 2 : w - mx]

    def loss(z):
        return (norm(sample(z, y_fit, x_fit)) - norm(b[y_fit, x_fit])).ravel()

    fit = least_squares(
        loss,
        [0.0, 0.0, sx0, sy0],
        bounds=([-14, -12, sx0 * 0.72, sy0 * 0.65], [14, 12, sx0 * 1.28, sy0 * 1.35]),
        max_nfev=80,
    )
    matched = sample(fit.x, y_ev, x_ev)
    target = b[y_ev, x_ev]
    dm = detail(matched, 1.5)
    db = detail(b, 1.5)
    hm = np.diff(matched, axis=1)
    sh_d, sh_h = [], []
    for dx, dy in [(8, 0), (-8, 0), (0, 6), (0, -6)]:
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
    )


def run_pdf(pdf_path):
    import pymupdf

    raw = Path(pdf_path).read_bytes()
    if hashlib.sha256(raw).hexdigest() != PDF_DIGEST:
        raise ValueError("Unexpected publisher PDF")
    doc = pymupdf.open(stream=raw, filetype="pdf")
    cache = {}

    def crop(xref, box):
        if xref not in cache:
            pix = pymupdf.Pixmap(doc, xref)
            if pix.colorspace and pix.colorspace.name != "DeviceRGB":
                pix = pymupdf.Pixmap(pymupdf.csRGB, pix)
            cache[xref] = np.frombuffer(pix.samples, np.uint8).reshape(pix.height, pix.width, 3).astype(float)
        y0, y1, x0, x1 = box
        return cache[xref][y0:y1, x0:x1]

    mkn = [(n, crop(x, b)) for n, x, b in PAIRS_MKN45]
    results = []
    for i in range(len(mkn)):
        for j in range(i + 1, len(mkn)):
            r, rd, rh, sd, sh = compare(mkn[i][1], mkn[j][1])
            results.append((rd, r, rh, sd, sh, mkn[i][0], mkn[j][0]))
    results.sort(reverse=True)
    for row in results:
        print(row[5], "vs", row[6], "raw=", row[1], "detail=", row[0], "hdiff=", row[2], "shift_hd=", row[4])

    six = [(n, crop(x, b)) for n, x, b in PAIRS_6LINES]
    for a_idx, b_idx in [(0, 2), (1, 3)]:
        r, rd, rh, sd, sh = compare(six[a_idx][1], six[b_idx][1])
        print("6LINES", six[a_idx][0], "vs", six[b_idx][0], "raw=", r, "detail=", rd, "hdiff=", rh, "shift_hd=", sh)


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
    my, mx = 8, 16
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
        "source.jpg 2A EZH2 vs 3D EZH2",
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
