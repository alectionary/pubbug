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

FILE_NAME = "41467_2021_24511_MOESM3_ESM.xlsx"
EXPECTED_SHA = "38a0f5d626673fbe9b634330e696e82046c3c7d8fc2451c03e5c89b1aac79c1b"
URLS = [
    "https://static-content.springer.com/esm/art%3A10.1038%2Fs41467-021-24511-z/MediaObjects/41467_2021_24511_MOESM3_ESM.xlsx",
    "https://pmc-oa-opendata.s3.amazonaws.com/PMC8257585.1/41467_2021_24511_MOESM3_ESM.xlsx",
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


def parse_sheet(data, target_names):
    out = {}
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        wb = ET.fromstring(z.read("xl/workbook.xml"))
        rels = ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))
        rmap = {el.attrib["Id"]: el.attrib["Target"] for el in rels}
        for sh in wb.findall(".//m:sheet", NS):
            name = sh.attrib["name"]
            if name not in target_names:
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


def affine_stats(x, y):
    n = len(x)
    mx = sum(x) / n
    my = sum(y) / n
    m = sum((a - mx) * (b - my) for a, b in zip(x, y)) / sum((a - mx) ** 2 for a in x)
    b = my - m * mx
    max_res = max(abs(yv - (m * xv + b)) for xv, yv in zip(x, y))
    dx = [x[i + 1] - x[i] for i in range(n - 1)]
    dy = [y[i + 1] - y[i] for i in range(n - 1)]
    sx = [1 if d > 0 else (-1 if d < 0 else 0) for d in dx]
    sy = [1 if d > 0 else (-1 if d < 0 else 0) for d in dy]
    fl_x = sum(1 for i in range(len(sx) - 1) if sx[i] * sx[i + 1] < 0)
    fl_y = sum(1 for i in range(len(sy) - 1) if sy[i] * sy[i + 1] < 0)
    same_fl = sum(
        1 for i in range(len(sx) - 1) if sx[i] * sx[i + 1] < 0 and sy[i] * sy[i + 1] < 0 and sx[i] == sy[i]
    )
    return m, b, max_res, pearson(dx, dy), fl_x, fl_y, same_fl


def main():
    local_path = sys.argv[1] if len(sys.argv) > 1 else None
    data = load_bytes(local_path)
    print(f"Verified SHA-256: {FILE_NAME} = {EXPECTED_SHA}")
    sheets = parse_sheet(data, {"Figure 5c", "Figure S9", "Figure 3a"})
    c5 = sheets["Figure 5c"]
    c9 = sheets["Figure S9"]
    c3 = sheets["Figure 3a"]

    zis = [c5[(r, 9)] for r in range(7, 3008)]
    sv_zis = [c5[(r, 10)] for r in range(7, 3008)]
    comp_5c = [c5[(r, 11)] for r in range(7, 3008)]

    m05 = [c9[(r, 9)] for r in range(4, 3005)]
    m10 = [c9[(r, 10)] for r in range(4, 3005)]
    m30 = [c9[(r, 11)] for r in range(4, 3005)]
    m50 = [c9[(r, 12)] for r in range(4, 3005)]
    m70 = [c9[(r, 13)] for r in range(4, 3005)]

    max_dup = max(abs(a - b) for a, b in zip(comp_5c, m50))
    print(f"Fig. 5c Sv-ZIS/MoSe2 vs Fig. S9 5.0MoSe2 exact max diff: {max_dup:.3e} (n={len(zis)})")

    for label, x, y in [
        ("ZIS -> Fig. 5c Sv-ZIS/MoSe2 (5.0MoSe2)", zis, comp_5c),
        ("ZIS -> Fig. S9 3.0MoSe2", zis, m30),
        ("Fig. S9 3.0MoSe2 -> 5.0MoSe2", m30, m50),
    ]:
        m, b, res, rd, fx, fy, sf = affine_stats(x, y)
        print(f"  {label}: m={m:.6f}, b={b:.6f}, max|res|={res:.2e}, r_diff={rd:.8f}, flips={sf}/{fx}")

    for label, y in [
        ("Control Fig. 5c Sv-ZIS", sv_zis),
        ("Control Fig. S9 0.5MoSe2", m05),
        ("Control Fig. S9 1.0MoSe2", m10),
        ("Control Fig. S9 7.0MoSe2", m70),
    ]:
        _, _, _, rd, fx, fy, sf = affine_stats(zis, y)
        print(f"  {label} vs ZIS: r_diff={rd:.4f}, shared_flips={sf}/{fx} (y flips={fy})")

    neg_zis = sum(1 for v in zis if v < 0)
    neg_comp = sum(1 for v in comp_5c if v < 0)
    print(f"Negative photocurrent points: ZIS={neg_zis}/3001 (min={min(zis):.5f}), Sv-ZIS/MoSe2={neg_comp}/3001 (min={min(comp_5c):.5f})")

    xps_sv = [c3[(r, 10)] for r in range(5, 1366)]
    xps_comp = [c3[(r, 13)] for r in range(5, 1366)]
    be_sv = [c3[(r, 9)] for r in range(5, 1366)]
    be_comp = [c3[(r, 12)] for r in range(5, 1366)]
    exact_200k = sum(1 for a, b in zip(xps_sv, xps_comp) if a - b == 200000.0)
    exact_be = sum(1 for a, b in zip(be_sv, be_comp) if abs((a - b) - 0.08) < 1e-9)
    neg_xps = sum(1 for v in xps_comp if v < 0)
    print(f"Fig. 3a XPS survey SV-ZIS minus SV-ZIS/MoSe2 == 200000: {exact_200k}/1361; BE shift == 0.08 eV: {exact_be}/1361; negative counts: {neg_xps}/1361")

    assert max_dup == 0.0
    assert neg_zis == 0 and neg_comp == 717
    assert exact_200k == 1361 and exact_be == 1361 and neg_xps == 458


if __name__ == "__main__":
    main()
