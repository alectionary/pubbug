import hashlib
import subprocess
import sys
from pathlib import Path

import numpy as np
from scipy.ndimage import gaussian_filter, map_coordinates
from scipy.optimize import least_squares

PDF_DIGEST = "fcd07d12fb20449e80cd60da4a6bf468c1a81a56faee758b6fe69d0a62de0ccc"
SOURCE_DIGEST = "68095887766f2a6380feddcc64d93c6dafda7f9639d0130a941b639717bfb3bc"
SOURCE_SIZE = (1280, 64)

FIG4_BOXES = [
    ("4C KLF10", (269, 301, 1571, 1888)),
    ("4C GAPDH", (325, 357, 1571, 1888)),
    ("4D KLF10", (791, 823, 209, 530)),
    ("4D GAPDH", (832, 864, 209, 530)),
]

FIG5_NAMES = ["UVRAG", "Bax", "Bad", "Bcl-2", "g-H2AX", "p-DNApkcs"]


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
        bounds=([-12, -8, sx0 * 0.85, sy0 * 0.85], [12, 8, sx0 * 1.15, sy0 * 1.15]),
        max_nfev=60,
    )
    matched = sample(fit.x, y_ev, x_ev)
    target = b[y_ev, x_ev]
    dm = detail(matched, 1.5)
    db = detail(b, 1.5)
    hm = np.diff(matched, axis=1)
    shifts_det = []
    shifts_hd = []
    for dx, dy in [(8, 0), (-8, 0), (0, 6), (0, -6)]:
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


def find_boxes(arr, xl, xr, y0, y1):
    inner = arr[y0:y1, xl:xr].mean(axis=2)
    ys = np.where((inner < 160).mean(axis=1) > 0.75)[0] + y0
    groups = []
    for y in ys:
        if not groups or y > groups[-1][-1] + 2:
            groups.append([int(y)])
        else:
            groups[-1].append(int(y))
    centers = [int(round(np.mean(g))) for g in groups]
    out = []
    for k in range(0, len(centers) - 1, 2):
        if 25 <= centers[k + 1] - centers[k] <= 60:
            out.append(arr[centers[k] + 4 : centers[k + 1] - 4, xl + 4 : xr - 4])
    return out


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

    f4 = raster(490)
    f5 = raster(499)
    blots = [(name, f4[y0:y1, x0:x1]) for name, (y0, y1, x0, x1) in FIG4_BOXES]
    for name, arr in zip(FIG5_NAMES, find_boxes(f5, 187, 574, 570, 970)):
        blots.append((f"5C {name}", arr))
    for name, arr in zip(FIG5_NAMES, find_boxes(f5, 1432, 1886, 1100, 1515)):
        blots.append((f"5F {name}", arr))

    results = []
    for i in range(len(blots)):
        for j in range(i + 1, len(blots)):
            r, rd, rh, sh_d, sh_h, fit = compare(blots[i][1], blots[j][1])
            results.append((rd, r, rh, sh_d, sh_h, blots[i][0], blots[j][0], fit))
    results.sort(reverse=True)
    for row in results[:10]:
        print(row[5], "vs", row[6], "raw=", row[1], "detail=", row[0], "hdiff=", row[2], "shift_det=", row[3], "shift_hd=", row[4], "fit=", row[7])
    for row in results:
        if row[5] == "4C GAPDH" and row[6] == "4D GAPDH":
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
    my, mx = 6, 12
    y_ev, x_ev = np.mgrid[my : h - my, w // 2 + 8 : w - mx]
    m = a[y_ev, x_ev]
    t = b[y_ev, x_ev]
    dm = detail(m, 2.0)
    db = detail(b, 2.0)
    hm = np.diff(m, axis=1)
    sh_d = []
    sh_h = []
    for dx, dy in [(16, 0), (-16, 0), (0, 12), (0, -12)]:
        ys = np.clip(y_ev + dy, 0, h - 1)
        xs = np.clip(x_ev + dx, 0, w - 1)
        sh_d.append(corr(dm, db[ys, xs]))
        sh_h.append(corr(hm, np.diff(b[ys, xs], axis=1)))
    print(
        "source.jpg 4C KLF10 vs 4D KLF10",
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
