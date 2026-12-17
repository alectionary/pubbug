#!/usr/bin/env python3
import hashlib
import io
import re
import urllib.request
import xml.etree.ElementTree as ET
import zipfile

URL_MOESM6 = "https://static-content.springer.com/esm/art%3A10.1038%2Fs42003-023-04412-1/MediaObjects/42003_2023_4412_MOESM6_ESM.xlsx"
SHA_MOESM6 = "7448d858920e4f9ea6b87d78bc29b1f72d4e0b8a18101851039e1a51b174d3b1"
URL_MOESM7 = "https://static-content.springer.com/esm/art%3A10.1038%2Fs42003-023-04412-1/MediaObjects/42003_2023_4412_MOESM7_ESM.xlsx"
SHA_MOESM7 = "6177d02e80330ce76c7b7002f5ed86e4139c4c07826eb5db4f23037518a0828b"

NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
REL_NS = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"


def fetch(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "bunsen-reproduce/1.0"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        return resp.read()


def col_to_idx(ref: str) -> tuple[int, int]:
    m = re.match(r"([A-Z]+)(\d+)", ref)
    col = 0
    for ch in m.group(1):
        col = col * 26 + (ord(ch) - 64)
    return int(m.group(2)), col


def read_xlsx(raw: bytes) -> dict[str, dict[tuple[int, int], tuple[str | None, float | str | None]]]:
    zf = zipfile.ZipFile(io.BytesIO(raw))
    sst = []
    if "xl/sharedStrings.xml" in zf.namelist():
        root = ET.fromstring(zf.read("xl/sharedStrings.xml"))
        for si in root.findall(f"{NS}si"):
            sst.append("".join(t.text or "" for t in si.iter(f"{NS}t")))
    rels = {}
    rroot = ET.fromstring(zf.read("xl/_rels/workbook.xml.rels"))
    for rel in rroot:
        rels[rel.attrib["Id"]] = rel.attrib["Target"].lstrip("/")
    wb = ET.fromstring(zf.read("xl/workbook.xml"))
    sheets = {}
    for sh in wb.iter(f"{NS}sheet"):
        name = sh.attrib["name"]
        target = rels[sh.attrib[f"{REL_NS}id"]]
        if not target.startswith("xl/"):
            target = "xl/" + target
        cells = {}
        sroot = ET.fromstring(zf.read(target))
        for c in sroot.iter(f"{NS}c"):
            r, col = col_to_idx(c.attrib["r"])
            t = c.attrib.get("t")
            f_el = c.find(f"{NS}f")
            v_el = c.find(f"{NS}v")
            formula = None
            if f_el is not None:
                formula = (f_el.text, f_el.attrib.get("t"), f_el.attrib.get("ref"), f_el.attrib.get("si"))
            val = None
            if v_el is not None and v_el.text is not None:
                if t == "s":
                    val = sst[int(v_el.text)]
                elif t in ("str", "b"):
                    val = v_el.text
                else:
                    val = float(v_el.text)
            cells[(r, col)] = (formula, val)
        sheets[name] = cells
    return sheets


def main() -> None:
    raw6 = fetch(URL_MOESM6)
    h6 = hashlib.sha256(raw6).hexdigest()
    print(f"MOESM6 SHA-256: {h6}")
    assert h6 == SHA_MOESM6, h6

    raw7 = fetch(URL_MOESM7)
    h7 = hashlib.sha256(raw7).hexdigest()
    print(f"MOESM7 SHA-256: {h7}")
    assert h7 == SHA_MOESM7, h7

    s7 = read_xlsx(raw7)
    ws5a = s7["Figure 5A"]
    live_blocks = [
        ("lpxD14+PPEF", 8, "H", "I", "J"),
        ("MG1655+PPEF", 14, "N", "O", "P"),
        ("lpxC1272+BPVF", 32, "AF", "AG", "AH"),
        ("MG1655+BPVF", 44, "AR", "AS", "AT"),
    ]
    live_count = 0
    for name, c0, col_letter, c1_let, c2_let in live_blocks:
        m1 = ws5a[(3, c0 + 1)][0]
        m2 = ws5a[(3, c0 + 2)][0]
        assert m1[0] == f"{col_letter}3*0.9" and m1[2] == f"{c1_let}3:{c1_let}31", (name, m1)
        assert m2[0] == f"{col_letter}3*1.2" and m2[2] == f"{c2_let}3:{c2_let}31", (name, m2)
        si1, si2 = m1[3], m2[3]
        for r in range(3, 32):
            f1 = ws5a[(r, c0 + 1)][0]
            f2 = ws5a[(r, c0 + 2)][0]
            assert f1 is not None and f1[1] == "shared" and f1[3] == si1, (name, r, f1)
            assert f2 is not None and f2[1] == "shared" and f2[3] == si2, (name, r, f2)
            live_count += 2
    print(f"Figure 5A live dragged formulas verified: {live_count} cells (=H3*0.9, =H3*1.2, =N3*0.9, =N3*1.2, =AF3*0.9, =AF3*1.2, =AR3*0.9, =AR3*1.2)")

    all_starts = [2, 8, 14, 20, 26, 32, 38, 44]
    triplet_ok = 0
    max_5a_err = 0.0
    for c0 in all_starts:
        for r in range(3, 32):
            x, y, z = (float(ws5a[(r, c0 + k)][1]) for k in range(3))
            err = max(abs(y / x - 0.9), abs(z / x - 1.2))
            max_5a_err = max(max_5a_err, err)
            assert err < 1e-6, (c0, r, x, y, z)
            triplet_ok += 1
    print(f"Figure 5A [x, 0.9x, 1.2x] triplets verified: {triplet_ok}/232 (max rel err={max_5a_err:.2e})")

    strain_pairs = [(2, 32), (8, 38), (14, 44), (20, 26)]
    ppef_bpvf_ok = 0
    max_pb_err = 0.0
    for cp, cb in strain_pairs:
        for r in range(3, 32):
            vp = float(ws5a[(r, cp)][1])
            vb = float(ws5a[(r, cb)][1])
            err = abs(vp / vb - 1.2)
            max_pb_err = max(max_pb_err, err)
            assert err < 1e-5, (cp, cb, r, vp, vb)
            ppef_bpvf_ok += 1
    print(f"Figure 5A PPEF/BPVF = 1.200000 verified: {ppef_bpvf_ok}/116 time points (max err={max_pb_err:.2e})")

    ws5b = s7["Figure 5B"]
    b_starts = [2, 8, 14, 20]
    expected_sets = [
        (1.0, 5.0 / 6.0, 25.0 / 24.0),
        (1.0, 5.0 / 6.0, 25.0 / 24.0),
        (5.0 / 6.0, 1.0, 25.0 / 24.0),
        (25.0 / 24.0, 1.0, 5.0 / 6.0),
    ]
    b_ok = 0
    for idx, c0 in enumerate(b_starts):
        target = expected_sets[idx]
        for r in range(3, 30):
            vals = [float(ws5b[(r, c0 + k)][1]) for k in range(3)]
            base = vals[0] / target[0]
            errs = [abs(vals[k] / base - target[k]) for k in range(3)]
            assert max(errs) < 1e-5, (idx, r, vals, errs)
            b_ok += 1
    print(f"Figure 5B rational triplets [1, 5/6, 25/24] verified: {b_ok}/108")

    ws5c = s7["Figure 5C"]
    c_pairs = [(30, 2), (37, 9), (44, 16), (51, 23)]
    c_ok = 0
    max_5c_err = 0.0
    for cp, cb in c_pairs:
        for r in range(4, 31):
            for k in range(4):
                vp = float(ws5c[(r, cp + k)][1])
                vb = float(ws5c[(r, cb + k)][1])
                err = abs(vp / vb - 1.6)
                max_5c_err = max(max_5c_err, err)
                assert err < 1e-12, (cp, cb, r, k, vp, vb)
                c_ok += 1
    print(f"Figure 5C PPEF = 1.600000 x BPVF verified: {c_ok}/432 paired cells (max err={max_5c_err:.2e})")

    s6 = read_xlsx(raw6)
    ws4b = s6["Figure 4B"]
    len_ratios = [
        ("Control", 8, 1.05, 95),
        ("1.5hr", 16, 1.0609, 100),
        ("3.0hr", 24, 1.05, 100),
        ("4.5hr", 32, 1.093512, 100),
    ]
    for label, col, target_r, min_hits in len_ratios:
        hits = 0
        for i in range(100):
            vp = float(ws4b[(4 + i, col)][1])
            vb = float(ws4b[(112 + i, col)][1])
            if abs(vp / vb - target_r) < 5e-4:
                hits += 1
        print(f"Figure 4B Length PPEF/BPVF ({label}): {hits}/100 match {target_r}")
        assert hits >= min_hits

    int_len_hits = 0
    for i in range(100):
        c_val = float(ws4b[(4 + i, 8)][1])
        p_val = float(ws4b[(4 + i, 16)][1])
        diff = p_val - c_val
        if abs(diff - round(diff)) < 1e-6 and round(diff) >= 0:
            int_len_hits += 1
    area_hits = sum(
        1 for i in range(100)
        if abs(float(ws4b[(4 + i, 11)][1]) / float(ws4b[(4 + i, 3)][1]) - 1.06) < 1e-4
    )
    print(f"Figure 4B PPEF 1.5hr vs Control: Area x1.06={area_hits}/100, Length +exact int (0..n)={int_len_hits}/100")
    assert area_hits == 100 and int_len_hits == 87
    print("ALL MAURYA ET AL. (2023) COMMUN. BIOL. CHECKS PASSED.")


if __name__ == "__main__":
    main()
