import hashlib
import subprocess
import sys
from pathlib import Path

import numpy as np
from scipy.ndimage import gaussian_filter, map_coordinates
from scipy.optimize import least_squares

PDF_DIGEST = "39ea2165d03ec29c01c57a503cf06b03fba2f3803285dcda305373b63c0b53e9"
SOURCE_DIGEST = "3b817c6238d54540127e612c57c837c4e98d9acb838e57f2567fd7ab5d0f79ab"
SOURCE_SIZE = (1200, 64)

CROPS = {
    "3A HELF beta-actin": (32, (200, 240, 207, 616)),
    "3B HELF beta-actin": (32, (162, 207, 842, 1277)),
    "3C HELF beta-actin": (32, (839, 884, 202, 610)),
    "4A A549 GAPDH": (38, (183, 222, 200, 605)),
    "4B A549 GAPDH": (38, (160, 199, 900, 1263)),
    "4C A549 GAPDH": (38, (795, 830, 228, 633)),
    "5A HELF GAPDH": (44, (141, 176, 164, 529)),
    "5B A549 beta-actin": (44, (131, 188, 743, 1139)),
    "4C A549 beta-catenin chart": (38, (858, 1112, 172, 635)),
    "5A HELF Smad2/3 chart": (44, (178, 410, 114, 535)),
    "3C HELF beta-catenin chart": (32, (910, 1190, 189, 614)),
}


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
    cache = {}

    def raster(ref):
        if ref not in cache:
            pix = pymupdf.Pixmap(doc, ref)
            if pix.colorspace and pix.colorspace.name != "DeviceRGB":
                pix = pymupdf.Pixmap(pymupdf.csRGB, pix)
            cache[ref] = np.frombuffer(pix.samples, np.uint8).reshape(pix.height, pix.width, 3).astype(float)
        return cache[ref]

    crops = {name: raster(ref)[y0:y1, x0:x1] for name, (ref, (y0, y1, x0, x1)) in CROPS.items()}
    checks = [
        ("CHART HIT", "4C A549 beta-catenin chart", "5A HELF Smad2/3 chart"),
        ("BLOT HIT 1a", "4A A549 GAPDH", "5A HELF GAPDH"),
        ("BLOT HIT 1b", "4C A549 GAPDH", "5A HELF GAPDH"),
        ("BLOT HIT 2", "3B HELF beta-actin", "5B A549 beta-actin"),
        ("CONTROL GAPDH", "4A A549 GAPDH", "4B A549 GAPDH"),
        ("CONTROL ACTIN", "3A HELF beta-actin", "3B HELF beta-actin"),
        ("CONTROL CHART", "3C HELF beta-catenin chart", "4C A549 beta-catenin chart"),
    ]
    for tag, n1, n2 in checks:
        r, rd, rh, sd, sh, fit = compare(crops[n1], crops[n2])
        print(tag, n1, "vs", n2, "raw=", r, "detail=", rd, "hdiff=", rh, "shift_det=", sd, "shift_hd=", sh)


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
    my, mx = 4, 12
    y_ev, x_ev = np.mgrid[my : h - my, w // 2 + 8 : w - mx]
    m = a[y_ev, x_ev]
    t = b[y_ev, x_ev]
    dm = detail(m, 2.0)
    db = detail(b, 2.0)
    hm = np.diff(m, axis=1)
    sh_d, sh_h = [], []
    for dx, dy in [(16, 0), (-16, 0), (0, 12), (0, -12)]:
        ys = np.clip(y_ev + dy, 0, h - 1)
        xs = np.clip(x_ev + dx, 0, w - 1)
        sh_d.append(corr(dm, db[ys, xs]))
        sh_h.append(corr(hm, np.diff(b[ys, xs], axis=1)))
    print(
        "source.jpg 4C A549 GAPDH vs 5A HELF GAPDH",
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
