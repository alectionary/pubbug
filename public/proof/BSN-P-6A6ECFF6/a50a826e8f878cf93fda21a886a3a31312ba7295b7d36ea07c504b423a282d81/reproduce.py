#!/usr/bin/env python3
import hashlib
import io
import math
import re
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from collections import Counter

URL_M3 = "https://static-content.springer.com/esm/art%3A10.1038%2Fs42003-025-08605-8/MediaObjects/42003_2025_8605_MOESM3_ESM.xlsx"
SHA_M3 = "f2adec7bd70e455c0072aa6ec7a9c65b044a47d49f441c9ba144c2215ba7d5ef"
URL_M4 = "https://static-content.springer.com/esm/art%3A10.1038%2Fs42003-025-08605-8/MediaObjects/42003_2025_8605_MOESM4_ESM.xlsx"
SHA_M4 = "467bcf1a75272c896437aefb9f013b64e052fd2f3d3b566d1458a372f1ed3973"

NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
REL_NS = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"


def fetch(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "bunsen-reproduce/1.0"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        return resp.read()


def col_to_idx(letters: str) -> int:
    col = 0
    for ch in letters:
        col = col * 26 + (ord(ch) - 64)
    return col


def ref_to_rc(ref: str) -> tuple[int, int]:
    m = re.match(r"([A-Z]+)(\d+)", ref)
    return int(m.group(2)), col_to_idx(m.group(1))


def read_xlsx(raw: bytes):
    zf = zipfile.ZipFile(io.BytesIO(raw))
    rels = {
        rel.attrib["Id"]: rel.attrib["Target"].lstrip("/")
        for rel in ET.fromstring(zf.read("xl/_rels/workbook.xml.rels"))
    }
    wb = ET.fromstring(zf.read("xl/workbook.xml"))
    grids = {}
    lit_vals = {}
    formula_counts = {}
    for sh in wb.iter(f"{NS}sheet"):
        name = sh.attrib["name"]
        target = rels[sh.attrib[f"{REL_NS}id"]]
        if not target.startswith("xl/"):
            target = "xl/" + target
        grid = {}
        lits = []
        f_cnt = 0
        for c in ET.fromstring(zf.read(target)).iter(f"{NS}c"):
            r, col = ref_to_rc(c.attrib["r"])
            t = c.attrib.get("t")
            has_f = c.find(f"{NS}f") is not None
            if has_f:
                f_cnt += 1
            v_el = c.find(f"{NS}v")
            if v_el is not None and v_el.text is not None and t not in ("s", "str", "b", "e"):
                val = float(v_el.text)
                grid[(r, col)] = val
                if not has_f:
                    lits.append(val)
        grids[name] = grid
        lit_vals[name] = lits
        formula_counts[name] = f_cnt
    return grids, lit_vals, formula_counts


def tail_digit_stats(vals: list[float]):
    digs = []
    for v in vals:
        s = repr(v)
        if "." in s and "e" not in s.lower():
            frac = s.split(".")[1]
            if len(frac) >= 4:
                digs.extend(int(ch) for ch in frac[1:])
    cnt = Counter(digs)
    n = len(digs)
    exp = n / 10.0
    chi2 = sum((cnt[k] - exp) ** 2 / exp for k in range(10))
    left5 = sum(cnt[k] for k in (2, 3, 4, 5, 6)) / n
    return n, chi2, left5


def main() -> None:
    raw3 = fetch(URL_M3)
    h3 = hashlib.sha256(raw3).hexdigest()
    print(f"MOESM3 SHA-256: {h3}")
    assert h3 == SHA_M3, h3

    raw4 = fetch(URL_M4)
    h4 = hashlib.sha256(raw4).hexdigest()
    print(f"MOESM4 SHA-256: {h4}")
    assert h4 == SHA_M4, h4

    g3, lit3, fc3 = read_xlsx(raw3)
    g4, lit4, fc4 = read_xlsx(raw4)
    assert fc3["Fig. 4D"] == 0

    f4d = g3["Fig. 4D"]
    shifts = []
    for pair_name, src_c, dst_c in [
        ("DAT 0 WYG7 -> DAT 10 PIL13v3m", 2, 5),
        ("DAT 0 PIL13v3m -> DAT 20 WYG7", 3, 6),
        ("DAT 10 WYG7 -> DAT 20 PIL13v3m", 4, 7),
    ]:
        col_deltas = []
        for r in range(4, 14):
            a, b = f4d[(r, src_c)], f4d[(r, dst_c)]
            d = b - a
            err = abs(d - round(d))
            assert err < 1e-5, (pair_name, r, a, b, d)
            col_deltas.append(int(round(d)))
        shifts.append((pair_name, col_deltas))
        print(f"Fig. 4D {pair_name} (10/10 exact integer shifts): {col_deltas}")

    f6h = g3["Fig. 6H"]
    mid_errs = []
    shift_6h = []
    for i in range(10):
        r6 = 3 + i
        r4 = 4 + i
        w, nhx, dbl = f6h[(r6, 2)], f6h[(r6, 3)], f6h[(r6, 4)]
        mid_errs.append(abs(nhx - 0.5 * (w + dbl)))
        d = dbl - f4d[(r4, 4)]
        assert abs(d - round(d)) < 1e-5
        shift_6h.append(int(round(d)))
    assert max(mid_errs) < 1e-12
    print(f"Fig. 6H OsNHX1 = exact (WYG7 + OsPIL13-OsNHX1)/2 on 10/10 rows (max err {max(mid_errs):.2e})")
    print(f"Fig. 6H OsPIL13-OsNHX1 - Fig. 4D DAT 10 WYG7 (10/10 exact integer shifts): {shift_6h}")

    mashed = [
        ("MOESM3", lit3, "Fig. 5D-E", 0.80),
        ("MOESM3", lit3, "Fig. 5F-G", 0.90),
        ("MOESM4", lit4, "Fig. S5C", 0.90),
        ("MOESM4", lit4, "Fig. S5D", 0.90),
        ("MOESM4", lit4, "Fig. S6", 0.90),
        ("MOESM4", lit4, "Fig. S8C-E", 0.90),
        ("MOESM4", lit4, "Fig. S17B-D", 0.85),
    ]
    for book, lmap, sn, min_l5 in mashed:
        n, chi2, l5 = tail_digit_stats(lmap[sn])
        print(f"{book} {sn:11s}: n_tail_digits={n:3d}, chi2={chi2:6.1f}, {{2,3,4,5,6}}={l5*100:.1f}%")
        assert l5 >= min_l5 and chi2 > 70.0

    for sn in ("Fig. 5B-C", "Fig. 6C"):
        n, chi2, l5 = tail_digit_stats(lit3[sn])
        print(f"Clean control MOESM3 {sn:9s}: n_tail_digits={n:3d}, chi2={chi2:5.1f}, {{2,3,4,5,6}}={l5*100:.1f}%")
        assert chi2 < 10.0 and 0.45 <= l5 <= 0.55

    print("ALL CHECKS PASSED")


if __name__ == "__main__":
    main()
