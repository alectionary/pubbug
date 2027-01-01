import hashlib
import io
import math
import os
import re
import sys
import urllib.request
import xml.etree.ElementTree as ET
import zipfile

NS = {
    "m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
    "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
}

FILE_NAME = "41467_2024_44725_MOESM3_ESM.xlsx"
EXPECTED_SHA = "b4ea5605bd12a6d1e5cba70709d0575130ff3768a28e2bfe9334383edb05df22"
URLS = [
    "https://static-content.springer.com/esm/art%3A10.1038%2Fs41467-024-44725-1/MediaObjects/41467_2024_44725_MOESM3_ESM.xlsx",
    "https://pmc-oa-opendata.s3.amazonaws.com/PMC10771526.1/41467_2024_44725_MOESM3_ESM.xlsx",
]


def load_bytes(local_path):
    if local_path and os.path.isfile(local_path):
        data = open(local_path, "rb").read()
        actual = hashlib.sha256(data).hexdigest()
        assert actual == EXPECTED_SHA, f"SHA mismatch: {actual}"
        return data
    last_err = None
    for url in URLS:
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=30) as resp:
                data = resp.read()
            actual = hashlib.sha256(data).hexdigest()
            assert actual == EXPECTED_SHA, f"SHA mismatch: {actual}"
            return data
        except Exception as exc:
            last_err = exc
    raise RuntimeError(f"Download failed: {last_err}")


def col_row(ref):
    m = re.match(r"([A-Z]+)(\d+)", ref)
    c = 0
    for ch in m.group(1):
        c = c * 26 + (ord(ch) - 64)
    return c, int(m.group(2))


def parse_sheets(data, targets):
    out = {}
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        wb = ET.fromstring(z.read("xl/workbook.xml"))
        rels = ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))
        rmap = {el.attrib["Id"]: el.attrib["Target"] for el in rels}
        for sh in wb.findall(".//m:sheet", NS):
            name = sh.attrib["name"]
            if name not in targets:
                continue
            rid = sh.attrib["{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"]
            tgt = rmap[rid].lstrip("/")
            if not tgt.startswith("xl/"):
                tgt = "xl/" + tgt
            sroot = ET.fromstring(z.read(tgt))
            cells = {}
            for cel in sroot.findall(".//m:c", NS):
                if cel.attrib.get("t") == "s":
                    continue
                vel = cel.find("m:v", NS)
                if vel is None or vel.text is None:
                    continue
                try:
                    val = float(vel.text)
                except ValueError:
                    continue
                c, r = col_row(cel.attrib["r"])
                cells[(r, c)] = val
            out[name] = cells
    return out


def pearson(x, y):
    n = len(x)
    mx = sum(x) / n
    my = sum(y) / n
    num = sum((a - mx) * (b - my) for a, b in zip(x, y))
    den = math.sqrt(sum((a - mx) ** 2 for a in x) * sum((b - my) ** 2 for b in y))
    return num / den if den else 0.0


def diff1(v):
    return [v[i + 1] - v[i] for i in range(len(v) - 1)]


def diff2(v):
    return [v[i + 2] - 2 * v[i + 1] + v[i] for i in range(len(v) - 2)]


def flips(v):
    d = diff1(v)
    s = [1 if x > 0 else (-1 if x < 0 else 0) for x in d]
    return {i: s[i] for i in range(len(s) - 1) if s[i] * s[i + 1] < 0}


def affine_stats(x, y):
    n = len(x)
    mx = sum(x) / n
    my = sum(y) / n
    m = sum((a - mx) * (b - my) for a, b in zip(x, y)) / sum((a - mx) ** 2 for a in x)
    b = my - m * mx
    max_res = max(abs(yv - (m * xv + b)) for xv, yv in zip(x, y))
    d2r = pearson(diff2(x), diff2(y))
    fx, fy = flips(x), flips(y)
    sh_x = sum(1 for k, v in fx.items() if fy.get(k) == v)
    sh_y = sum(1 for k, v in fy.items() if fx.get(k) == v)
    return m, b, max_res, d2r, len(fx), len(fy), sh_x, sh_y


def col_series(cells, col):
    rows = sorted(r for r, c in cells if c == col)
    return [cells[(r, col)] for r in rows]


def main():
    local_path = sys.argv[1] if len(sys.argv) > 1 else None
    data = load_bytes(local_path)
    print(f"Verified SHA-256: {FILE_NAME} = {EXPECTED_SHA}")
    sheets = parse_sheets(data, {"Figure 2b", "Figure 3e", "Figure 4b", "Figure5a", "Figure 5b"})

    c2b = sheets["Figure 2b"]
    b2b = col_series(c2b, 2)
    cc2b = col_series(c2b, 3)
    d2b = col_series(c2b, 4)
    m_c, b_c, r_c, d2_c, fx_c, fy_c, sh_c, _ = affine_stats(b2b, cc2b)
    m_d, b_d, r_d, d2_d, fx_d, fy_d, _, sh_dy = affine_stats(b2b, d2b)
    r5_d = sum(1 for xv, yv in zip(b2b, d2b) if abs(round(m_d * xv + b_d, 5) - yv) < 1e-9)
    print(f"Fig. 2b ESR (n={len(b2b)}):")
    print(f"  D-ZIS vs D-O-ZIS: m={m_c:.6f}, b={b_c:.2e}, max|res|={r_c:.2e}, d2_r={d2_c:.6f}, flips={sh_c}/{fx_c}")
    print(f"  ZIS vs D-O-ZIS:   m={m_d:.6f}, b={b_d:.6f}, max|res|={r_d:.2e}, d2_r={d2_d:.6f}, 5-dec exact={r5_d}/{len(b2b)}, flips={sh_dy}/{fy_d}")
    assert len(b2b) == 850 and sh_c == 299 and sh_dy == 270 and r5_d == 847

    c5a = sheets["Figure5a"]
    j5a = col_series(c5a, 10)
    l5a = col_series(c5a, 12)
    n5a = col_series(c5a, 14)
    m_jl, _, r_jl, d2_jl, fx_jl, _, sh_jl, _ = affine_stats(j5a, l5a)
    m_ln, _, r_ln, d2_ln, fx_ln, _, sh_ln, _ = affine_stats(l5a, n5a)
    m_jn, _, r_jn, d2_jn, fx_jn, _, sh_jn, _ = affine_stats(j5a, n5a)
    print(f"Fig. 5a HER Raman (n={len(j5a)}):")
    print(f"  L vs J: m={m_jl:.6f}, max|res|={r_jl:.2e}, d2_r={d2_jl:.6f}, flips={sh_jl}/{fx_jl}")
    print(f"  N vs L: m={m_ln:.10f} (50/49={50/49:.10f}), max|res|={r_ln:.2e}, d2_r={d2_ln:.6f}, flips={sh_ln}/{fx_ln}")
    print(f"  N vs J: m={m_jn:.6f}, max|res|={r_jn:.2e}, d2_r={d2_jn:.6f}, flips={sh_jn}/{fx_jn}")
    for lbl, col_idx in [("Control B", 2), ("Control D", 4), ("Control F", 6), ("Control H", 8)]:
        ctrl = col_series(c5a, col_idx)[: len(j5a)]
        _, _, _, d2_ctrl, fx_ctrl, _, sh_ctrl, _ = affine_stats(ctrl, j5a)
        print(f"  {lbl} vs J: d2_r={d2_ctrl:.4f}, shared_flips={sh_ctrl}/{fx_ctrl}")
    assert len(j5a) == 1336 and sh_jl == 310 and sh_ln == 310 and abs(m_ln - 50.0 / 49.0) < 1e-8

    c5b = sheets["Figure 5b"]
    xa5b = col_series(c5b, 1)
    b5b = col_series(c5b, 2)
    d5b = col_series(c5b, 4)
    f5b = col_series(c5b, 6)
    idx13 = [i for i, x in enumerate(xa5b) if 1300.0 <= x <= 2500.0]
    m_bd, b_bd, r_bd, d2_bd, fx_bd, _, sh_bd, _ = affine_stats([b5b[i] for i in idx13], [d5b[i] for i in idx13])
    m_bf, b_bf, r_bf, d2_bf, fx_bf, _, sh_bf, _ = affine_stats([b5b[i] for i in idx13], [f5b[i] for i in idx13])
    print(f"Fig. 5b OER Raman 1300-2500 cm-1 (n={len(idx13)}):")
    print(f"  D vs B: m={m_bd:.6f}, b={b_bd:.6f}, max|res|={r_bd:.2e}, d2_r={d2_bd:.6f}, flips={sh_bd}/{fx_bd}")
    print(f"  F vs B: m={m_bf:.6f}, b={b_bf:.6f}, max|res|={r_bf:.2e}, d2_r={d2_bf:.6f}, flips={sh_bf}/{fx_bf}")
    assert len(idx13) == 677 and sh_bd == 85 and sh_bf == 85

    c3e = sheets["Figure 3e"]
    ag = col_series(c3e, 33)
    ah = col_series(c3e, 34)
    aq = col_series(c3e, 43)
    ar = col_series(c3e, 44)
    x_shifts = {round(q - g, 6) for g, q in zip(ag, aq)}
    m_xps, b_xps, r_xps, d2_xps, _, _, _, _ = affine_stats(ah, ar)
    d2_zis = pearson(diff2(col_series(c3e, 2)), diff2(col_series(c3e, 8)))
    d2_dzis = pearson(diff2(col_series(c3e, 14)), diff2(col_series(c3e, 24)))
    print(f"Fig. 3e S 2p XPS (n={len(ag)}):")
    print(f"  D-O-ZIS After vs Before: BE shift={x_shifts}, m={m_xps:.8f}, max|res|={r_xps:.2e}, d2_r={d2_xps:.6f}")
    print(f"  Controls d2_r: ZIS={d2_zis:.4f}, D-ZIS={d2_dzis:.4f}")
    assert len(ag) == 131 and x_shifts == {-0.05} and abs(m_xps - 1.04832) < 1e-8

    c4b = sheets["Figure 4b"]
    a4 = col_series(c4b, 1)
    b4 = col_series(c4b, 2)
    c4 = col_series(c4b, 3)
    d4 = col_series(c4b, 4)
    f4 = col_series(c4b, 6)
    max_xerr = max(abs((c - a) + 0.03) for a, c in zip(a4, c4))
    yd = [d - b for b, d in zip(b4, d4)]
    m_cv, b_cv, r_cv, d2_cv, _, _, _, _ = affine_stats(b4, d4)
    d2_cv_ctrl = pearson(diff2(b4[: len(f4)]), diff2(f4))
    print(f"Fig. 4b Conductivity CV (n={len(a4)}):")
    print(f"  D-ZIS vs ZIS: bias shift=-0.03 V (err={max_xerr:.2e}), logI shift=[{min(yd):.6f}, {max(yd):.6f}], d2_r={d2_cv:.6f}")
    print(f"  Control D-O-ZIS (n={len(f4)}): d2_r={d2_cv_ctrl:.4f}")
    assert len(a4) == 4000 and max_xerr < 1e-12 and r_cv < 1.1e-5
    print("ALL CHECKS PASSED")


if __name__ == "__main__":
    main()
