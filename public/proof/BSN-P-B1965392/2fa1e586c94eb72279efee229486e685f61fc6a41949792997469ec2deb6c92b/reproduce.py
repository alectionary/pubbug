from pathlib import Path
import hashlib, io, subprocess
import numpy as np
import openpyxl, pymupdf

here = Path(__file__).resolve().parent


def read(name, url, sha):
    path = here / name
    b = (
        path.read_bytes()
        if path.exists()
        else subprocess.check_output(["curl", "-fsSL", "--max-time", "35", url])
    )
    if hashlib.sha256(b).hexdigest() != sha:
        raise ValueError(name)
    return b


url = "https://static-content.springer.com/esm/art%3A10.1038%2Fs41467-019-"
y = read(
    "yang.pdf",
    "https://www.nature.com/articles/s41467-019-08653-9.pdf",
    "039c31c66d831fff89cc35433c47e9ef816012e002bf0d938f38da155cd5898c",
)
z = read(
    "zhu-supplement.pdf",
    url + "11599-7/MediaObjects/41467_2019_11599_MOESM1_ESM.pdf",
    "68972f05c62efbe867e94426679fd4208e9673a6bae01fe0f00612ee8530ca50",
)
wy = read(
    "yang.xlsx",
    url + "08653-9/MediaObjects/41467_2019_8653_MOESM3_ESM.xlsx",
    "859793a2d0a61731fa25ab95de224ff7e08202add6c680554181008c2f398f1a",
)
wz = read(
    "zhu.xlsx",
    url + "11599-7/MediaObjects/41467_2019_11599_MOESM7_ESM.xlsx",
    "40755d61037ad46faf39b05eec1731780c1bf01cfd40f799149f5dd85f9bbfc9",
)


def table(b, s, start, end):
    sheet = openpyxl.load_workbook(io.BytesIO(b), read_only=True, data_only=False)[s]
    return np.array(
        list(
            sheet.iter_rows(
                min_row=4, max_row=604, min_col=start, max_col=end, values_only=True
            )
        ),
        float,
    ).T


ey, sy = table(wy, "Figure 1", 34, 35)
t = table(wz, "Supplementary Fig. 21", 3, 14)
assert np.all(np.isfinite(sy)) and np.array_equal(sy, t[1])
print(
    "matching workbook values",
    len(sy),
    "max energy offset residual",
    max(abs(ey - t[0] - 346)),
)
d = pymupdf.open(stream=y, filetype="pdf")[2].get_drawings()
(line,) = [
    v["items"]
    for v in d
    if 190 < v["rect"].x0 < 191 and 292 < v["rect"].x1 < 293 and len(v["items"]) > 400
]
assert all(a[0] == "l" for a in line)
yp = np.array([tuple(line[0][1])] + [tuple(a[-1]) for a in line])
assert np.all(np.diff(yp[:, 0]) < 0)
zy = pymupdf.open(stream=z, filetype="pdf")[23].get_drawings()
pts = [
    ((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2)
    for item in zy
    if len(item["items"]) == 4
    and (r := item["rect"]).width > 2.4
    and r.width < 2.6
    and all(q[0] == "c" for q in item["items"])
]
assert len(pts) == 6 * 482
zs = [
    np.array(
        sorted((x, y) for x, y in pts if 75 + 93.56 * k < y < 75 + 93.56 * (k + 1))
    )
    for k in range(6)
]
assert all(len(p) == 482 and np.all(np.diff(p[:, 0]) > 0) for p in zs)


def corr(v, w):
    return float(np.corrcoef(v, w)[0, 1])


def scan(v, w):
    out = []
    for direction in (1, -1):
        a = np.lib.stride_tricks.sliding_window_view(
            np.diff(w[::direction]), len(v) - 1
        )
        a = a - a.mean(axis=1, keepdims=True)
        b = np.diff(v) - np.diff(v).mean()
        scores = (a * b).sum(axis=1) / np.sqrt((a * a).sum(axis=1) * (b * b).sum())
        out.extend((float(score), direction, i) for i, score in enumerate(scores))
    return sorted(out, reverse=True)


def compare(p, v):
    b = np.polyfit(v, -p[:, 1], 1)
    return corr(v, -p[:, 1]), max(abs(np.polyval(b, v) + p[:, 1]))


a = -yp[:, 1]
b = -zs[0][:, 1]
print(
    "Yang PDF vs AI, best two change correlations",
    scan(a, sy)[:2],
    compare(yp, sy[2:504]),
)
print(
    "Zhu PDF vs D, best two change correlations",
    scan(b, sy)[:2],
    compare(zs[0], sy[42:524]),
)
assert scan(a, sy)[0][1:] == (1, 2) and scan(b, sy)[0][1:] == (1, 42)
print(
    "direct graph comparison",
    len(a[40:]),
    corr(a[40:], b[:462]),
    corr(np.diff(a[40:]), np.diff(b[:462])),
)
print("one point off", corr(np.diff(a[40:]), np.diff(b[1:463])))
for i, p in enumerate(zs):
    v = -p[:, 1]
    print(
        "Zhu",
        i + 1,
        "own column",
        scan(v, t[2 * i + 1])[0],
        "best 462-point comparison with Yang",
        max(scan(v[j : j + 462], a)[0] for j in range(21)),
    )
print(
    "same direction",
    sum(np.diff(a[40:]) * np.diff(b[:462]) > 0),
    "flat steps in Yang and Zhu respectively",
    sum(np.diff(a[40:]) == 0),
    sum(np.diff(b[:462]) == 0),
)
print("opposing changes", sum(np.diff(a[40:]) * np.diff(b[:462]) < 0))
delta = np.diff(a[40:]) * np.diff(b[:462])
print("ties in either graph", sum(delta == 0))
print("exact matches after shifting one row", sum(sy[1:] == t[1, :-1]))
assert len(sy) == len(set(sy)) == 601 and np.all(ey - t[0] == 346)
assert (sum(delta > 0), sum(delta == 0), sum(delta < 0)) == (457, 4, 0)
