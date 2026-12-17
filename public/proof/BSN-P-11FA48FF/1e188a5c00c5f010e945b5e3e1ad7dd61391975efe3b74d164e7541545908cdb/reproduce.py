import hashlib
import math
import sys
from pathlib import Path
import cv2
import numpy as np
import pymupdf

PDF_HASH = "5f4dffb44155ae9717b37041e8cd6c0b990142b91f0277c4c2d3a28d128e3deb"


def resolve_pdf(arg):
    candidates = [
        Path(arg) if arg else None,
        Path("7214160.pdf"),
        Path(__file__).resolve().parents[2] / "7214160.pdf",
    ]
    for path in candidates:
        if path and path.is_file():
            return path
    raise FileNotFoundError("7214160.pdf not found")


def load_rgb(doc, page_index, expected_size=None):
    images = doc[page_index].get_images()
    if expected_size:
        xref = next(i[0] for i in images if i[2:4] == expected_size)
    else:
        xref = images[0][0]
    pix = pymupdf.Pixmap(doc, xref)
    return np.frombuffer(pix.samples, dtype=np.uint8).reshape(
        pix.height, pix.width, pix.n
    )[:, :, :3]


def main():
    pdf_path = resolve_pdf(sys.argv[1] if len(sys.argv) > 1 else None)
    data = pdf_path.read_bytes()
    digest = hashlib.sha256(data).hexdigest()
    assert digest == PDF_HASH, f"Hash mismatch: {digest}"
    doc = pymupdf.open(stream=data, filetype="pdf")

    rgb6 = load_rgb(doc, 8, (1382, 1382))
    gray6 = rgb6.astype(np.float64).mean(axis=2)
    p1_rgb = rgb6[123:238, 267:433].astype(np.float64)
    p3_rgb = rgb6[7:122, 771:937].astype(np.float64)
    p1_g = gray6[123:238, 267:433]
    p3_g = gray6[7:122, 771:937]

    r_mean = float(np.corrcoef(p1_g.ravel(), p3_g.ravel())[0, 1])
    r_channels = [
        float(np.corrcoef(p1_rgb[:, :, c].ravel(), p3_rgb[:, :, c].ravel())[0, 1])
        for c in range(3)
    ]
    diff_g = np.abs(p1_g - p3_g)
    diff_rgb = np.abs(p1_rgb - p3_rgb)
    mae_g = float(diff_g.mean())
    rmse_g = math.sqrt(float(((p1_g - p3_g) ** 2).mean()))
    exact_rgb_count = int((diff_rgb.max(axis=2) == 0).sum())
    exact_g_rate = float((diff_g == 0).mean())

    print(f"PDF: {pdf_path.name} SHA-256: {digest}")
    print("Figure 6A (PDF page 9, 1382x1382 raster)")
    print("  Window 1 (Panel 1 bottom-right): x=267..433, y=123..238 (166x115 px)")
    print("  Window 3 (Panel 3 upper-left):   x=771..937, y=7..122 (dx=+504, dy=-116)")
    print(f"  Mean RGB Pearson r: {r_mean:.6f}")
    print(
        f"  Channel Pearson r:  R={r_channels[0]:.6f}, G={r_channels[1]:.6f}, B={r_channels[2]:.6f}"
    )
    print(
        f"  Brightness diff:    Panel 1 mean={p1_g.mean():.2f}, Panel 3 mean={p3_g.mean():.2f}, MAE={mae_g:.2f}, RMSE={rmse_g:.2f}"
    )
    print(
        f"  Identical pixels:   RGB exact={exact_rgb_count}/{p1_g.size} ({100 * exact_rgb_count / p1_g.size:.4f}%), gray exact={100 * exact_g_rate:.4f}%"
    )
    assert r_mean > 0.95

    controls = [
        ("Shift +5 px right", 7, 776),
        ("Shift +20 px right", 7, 791),
        ("Shift +5 px down", 12, 771),
        ("Shift +20 px down", 27, 771),
        ("Panel 2 (dx=+184)", 7, 451),
        ("Panel 4 (dx=+819)", 7, 1086),
    ]
    print("  Negative controls:")
    for label, y2, x2 in controls:
        other = gray6[y2 : y2 + 115, x2 : x2 + 166]
        rc = float(np.corrcoef(p1_g.ravel(), other.ravel())[0, 1])
        print(f"    {label:20s}: r = {rc:.6f}")

    cv2.setNumThreads(1)
    rgb2 = load_rgb(doc, 4)
    rgb4 = load_rgb(doc, 6)
    a = rgb2[10:395, 945:1460].mean(axis=2).astype(np.uint8)
    b = rgb4[10:440, 45:625].mean(axis=2).astype(np.uint8)
    sift = cv2.SIFT_create()
    kp1, des1 = sift.detectAndCompute(a, None)
    kp2, des2 = sift.detectAndCompute(b, None)
    good = [
        m
        for m, n in cv2.BFMatcher().knnMatch(des1, des2, k=2)
        if m.distance < 0.65 * n.distance
    ]
    src = np.float32([kp1[m.queryIdx].pt for m in good])
    dst = np.float32([kp2[m.trainIdx].pt for m in good])
    mat, mask = cv2.estimateAffinePartial2D(src, dst, ransacReprojThreshold=2)
    scale = math.hypot(float(mat[0, 0]), float(mat[1, 0]))
    angle = math.degrees(math.atan2(float(mat[1, 0]), float(mat[0, 0])))
    aligned = cv2.warpAffine(
        b, mat, (a.shape[1], a.shape[0]), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP
    )
    valid = aligned > 0
    r_24 = float(np.corrcoef(a[valid], aligned[valid])[0, 1])
    diff_24 = np.abs(a[valid].astype(np.float64) - aligned[valid].astype(np.float64))
    print("Figure 2B vs Figure 4A (PDF pages 5 and 7)")
    print(
        f"  RANSAC inliers:     {int(mask.sum())}/{len(good)} | scale={scale:.4f} | rotation={angle:.2f} deg"
    )
    print(
        f"  Overlap coverage:   {100 * float(valid.mean()):.2f}% | Pearson r={r_24:.6f} | gray MAE={float(diff_24.mean()):.2f}"
    )
    assert int(mask.sum()) > 600 and r_24 > 0.91


if __name__ == "__main__":
    main()
