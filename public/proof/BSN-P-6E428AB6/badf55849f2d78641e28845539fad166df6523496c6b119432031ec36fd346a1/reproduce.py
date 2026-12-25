import hashlib
import subprocess
import sys
from pathlib import Path

import numpy as np
from scipy.ndimage import gaussian_filter, map_coordinates
from scipy.optimize import least_squares

PDF_DIGEST = "6a42791bee8dbd2ba4a0ff907f3df87887bb1397d0e26892dcf3fbec5026904d"
SOURCE_DIGEST = "ec62802bb4ffd0672f104b5d4f1967365e4113b70daad94033a82942c8265c72"
SOURCE_SIZE = (1200, 106)

ROWS_1C = [
    ("E-cadherin", (440, 475)),
    ("N-cadherin", (484, 528)),
    ("Vimentin", (535, 579)),
    ("Snail", (588, 631)),
    ("Zeb1", (646, 688)),
    ("TWIST", (703, 746)),
    ("VEGF", (757, 799)),
    ("GAPDH", (814, 857)),
]

ROWS_2CL = [
    ("A549 ATM", (843, 894)),
    ("A549 E-cadherin", (905, 962)),
    ("A549 N-cadherin", (972, 1026)),
    ("A549 Vimentin", (1035, 1092)),
    ("A549 Snail", (1108, 1163)),
    ("A549 Zeb1", (1175, 1229)),
    ("A549 Twist", (1248, 1307)),
    ("A549 VEGF", (1323, 1386)),
    ("A549 GAPDH", (1403, 1455)),
]

ROWS_2CR = [
    ("H157 ATM", (840, 885)),
    ("H157 E-cadherin", (906, 962)),
    ("H157 N-cadherin", (972, 1025)),
    ("H157 Vimentin", (1035, 1091)),
    ("H157 Snail", (1108, 1149)),
    ("H157 Zeb1", (1175, 1235)),
    ("H157 Twist", (1249, 1309)),
    ("H157 VEGF", (1323, 1382)),
    ("H157 GAPDH", (1403, 1455)),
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
        bounds=([-18, -18, sx0 * 0.75, sy0 * 0.5], [18, 18, sx0 * 1.25, sy0 * 1.8]),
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


def crop_tight(arr, y0, y1, xs0, xs1):
    sub = arr[y0 + 3 : y1 - 3, xs0:xs1].mean(axis=2)
    cols = np.where((sub < 248).mean(axis=0) > 0.5)[0]
    xa, xb = xs0 + int(cols[0]) + 3, xs0 + int(cols[-1]) - 3
    return arr[y0 + 3 : y1 - 3, xa:xb]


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

    f1 = raster(78)
    f2 = raster(108)
    left = [(name, crop_tight(f1, y0, y1, 0, 420)) for name, (y0, y1) in ROWS_1C]
    right = [(name, crop_tight(f2, y0, y1, 80, 425)) for name, (y0, y1) in ROWS_2CL]
    right += [(name, crop_tight(f2, y0, y1, 425, 770)) for name, (y0, y1) in ROWS_2CR]

    results = []
    for n1, a in left:
        for n2, b in right:
            r, rd, rh, sh_d, sh_h, fit = compare(a, b)
            results.append((rd, r, rh, sh_d, sh_h, f"1C {n1}", f"2C {n2}", fit))
    results.sort(reverse=True)
    for row in results[:10]:
        print(row[5], "vs", row[6], "raw=", row[1], "detail=", row[0], "hdiff=", row[2], "shift_det=", row[3], "shift_hd=", row[4], "fit=", row[7])
    for row in results:
        if row[5] == "1C GAPDH" and row[6] == "2C A549 GAPDH":
            print("CONTROL", row[5], "vs", row[6], "raw=", row[1], "detail=", row[0], "hdiff=", row[2])


def load_rgb_image(path, size):
    try:
        from PIL import Image

        return np.asarray(Image.open(path).convert("RGB"), dtype=float)
    except ImportError:
        raw = subprocess.check_output(
            [
                "ffmpeg",
                "-loglevel",
                "error",
                "-i",
                str(path),
                "-f",
                "rawvideo",
                "-pix_fmt",
                "rgb24",
                "-",
            ]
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
    sh_d = []
    sh_h = []
    for dx, dy in [(16, 0), (-16, 0), (0, 16), (0, -16)]:
        ys = np.clip(y_ev + dy, 0, h - 1)
        xs = np.clip(x_ev + dx, 0, w - 1)
        sh_d.append(corr(dm, db[ys, xs]))
        sh_h.append(corr(hm, np.diff(b[ys, xs], axis=1)))
    print(
        "source.jpg 1C VEGF vs 2C A549 Twist",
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
