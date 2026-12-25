import hashlib
import subprocess
import sys
from pathlib import Path

import numpy as np
from scipy.ndimage import gaussian_filter, map_coordinates
from scipy.optimize import least_squares

PDF_DIGEST = "7df6e9183a39af98cd04a01e46ba6a602efbafee5c945f974e49fcb0961aaa3b"
SOURCE_DIGEST = "1dc88d69461c8fcaf85b0822b2294376ec6a0abd57ba8a33c190219686fec0ac"
SOURCE_SIZE = (1200, 92)

FIG1B_MHCC = [
    ("1b MHCC97L MCUR1", (411, 468, 1556, 1928)),
    ("1b MHCC97L ZO-1", (488, 545, 1556, 1928)),
    ("1b MHCC97L E-cadherin", (563, 620, 1556, 1928)),
    ("1b MHCC97L N-cadherin", (639, 695, 1556, 1928)),
    ("1b MHCC97L vimentin", (714, 771, 1556, 1928)),
    ("1b MHCC97L Snail", (789, 846, 1556, 1928)),
    ("1b MHCC97L Slug", (866, 921, 1556, 1928)),
    ("1b MHCC97L beta-actin", (941, 998, 1556, 1928)),
]

FIG4A_BEL = [
    ("4a BEL7402 Cyt MCUR1", (262, 317, 282, 640)),
    ("4a BEL7402 Cyt Nrf2", (339, 392, 282, 640)),
    ("4a BEL7402 Cyt Histone", (412, 466, 282, 641)),
    ("4a BEL7402 Cyt beta-actin", (484, 538, 282, 640)),
    ("4a BEL7402 Nuc Nrf2", (558, 612, 282, 640)),
    ("4a BEL7402 Nuc Histone", (628, 682, 282, 641)),
    ("4a BEL7402 Nuc beta-actin", (699, 754, 282, 640)),
]

FIG4B_MHCC = [
    ("4b MHCC97L Cyt MCUR1", (245, 299, 977, 1335)),
    ("4b MHCC97L Cyt Nrf2", (319, 373, 977, 1336)),
    ("4b MHCC97L Cyt Histone", (391, 444, 977, 1336)),
    ("4b MHCC97L Cyt beta-actin", (464, 518, 977, 1336)),
    ("4b MHCC97L Nuc Nrf2", (534, 589, 977, 1336)),
    ("4b MHCC97L Nuc Histone", (608, 662, 977, 1336)),
    ("4b MHCC97L Nuc beta-actin", (681, 735, 977, 1336)),
]

FIG6A_MHCC = [
    ("6a MHCC97L Cyt MCUR1", (173, 214, 158, 434)),
    ("6a MHCC97L Cyt Nrf2", (230, 271, 158, 434)),
    ("6a MHCC97L Cyt Notch1", (286, 327, 158, 434)),
    ("6a MHCC97L Cyt Histone", (342, 383, 159, 434)),
    ("6a MHCC97L Cyt beta-actin", (399, 440, 158, 434)),
    ("6a MHCC97L Nuc Nrf2", (455, 496, 158, 434)),
    ("6a MHCC97L Nuc NICD1", (511, 551, 158, 434)),
    ("6a MHCC97L Nuc Histone", (568, 609, 158, 434)),
    ("6a MHCC97L Nuc beta-actin", (624, 665, 159, 434)),
]


def norm(a):
    s = a.std()
    return (a - a.mean()) / (s if s > 1e-8 else 1.0)


def corr(a, b):
    return round(float((norm(a) * norm(b)).mean()), 4)


def detail(a, sigma=1.5):
    return a - gaussian_filter(a, sigma)


def compare(a, b, rot180=False):
    a = a.mean(axis=2) if a.ndim == 3 else a
    b = b.mean(axis=2) if b.ndim == 3 else b
    if rot180:
        b = b[::-1, ::-1]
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

    def raster(ref):
        pix = pymupdf.Pixmap(doc, ref)
        if pix.colorspace and pix.colorspace.name != "DeviceRGB":
            pix = pymupdf.Pixmap(pymupdf.csRGB, pix)
        return np.frombuffer(pix.samples, np.uint8).reshape(pix.height, pix.width, 3).astype(float)

    f1 = raster(69)
    f4 = raster(141)
    f6 = raster(157)
    s1b = [(n, f1[y0:y1, x0:x1]) for n, (y0, y1, x0, x1) in FIG1B_MHCC]
    s4a = [(n, f4[y0:y1, x0:x1]) for n, (y0, y1, x0, x1) in FIG4A_BEL]
    s4b = [(n, f4[y0:y1, x0:x1]) for n, (y0, y1, x0, x1) in FIG4B_MHCC]
    s6a = [(n, f6[y0:y1, x0:x1]) for n, (y0, y1, x0, x1) in FIG6A_MHCC]

    rows_1b_4b = []
    for n1, a in s1b:
        for n2, b in s4b:
            for rot in (False, True):
                r, rd, rh, sd, sh, fit = compare(a, b, rot180=rot)
                rows_1b_4b.append((rd, r, rh, sd, sh, n1, n2, "rot180" if rot else "0deg", fit))
    rows_1b_4b.sort(reverse=True)
    print("TOP Fig1b x Fig4b:")
    for row in rows_1b_4b[:5]:
        print(row[5], "vs", row[6], row[7], "raw=", row[1], "detail=", row[0], "hdiff=", row[2], "shift_hd=", row[4])

    rows_4a_6a = []
    for n1, a in s4a:
        for n2, b in s6a:
            r, rd, rh, sd, sh, fit = compare(a, b, rot180=False)
            rows_4a_6a.append((rd, r, rh, sd, sh, n1, n2, "0deg", fit))
    rows_4a_6a.sort(reverse=True)
    print("TOP Fig4a x Fig6a:")
    for row in rows_4a_6a[:5]:
        print(row[5], "vs", row[6], row[7], "raw=", row[1], "detail=", row[0], "hdiff=", row[2], "shift_hd=", row[4])

    for row in rows_1b_4b:
        if row[5] == "1b MHCC97L beta-actin" and row[6] == "4b MHCC97L Cyt beta-actin" and row[7] == "0deg":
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
        "source.jpg 1b Slug vs 4b Histone (180deg)",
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
