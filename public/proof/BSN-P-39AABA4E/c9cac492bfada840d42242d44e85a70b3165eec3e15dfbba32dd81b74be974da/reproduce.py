#!/usr/bin/env python3
import hashlib
import io
import math
import re
import urllib.request
import xml.etree.ElementTree as ET
import zipfile

URL = "https://ars.els-cdn.com/content/image/1-s2.0-S2213231725001119-mmc3.xlsx"
EXPECTED_SHA256 = "8954d020584f37600b0bd8d96f9909b32ea579c647b4e58d01dbe3d46b86a605"

NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
REL_NS = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"


def fetch(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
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
    sheets = {}
    formula_counts = {}
    for sh in wb.iter(f"{NS}sheet"):
        name = sh.attrib["name"]
        target = rels[sh.attrib[f"{REL_NS}id"]]
        if not target.startswith("xl/"):
            target = "xl/" + target
        cols = {}
        f_cnt = 0
        for c in ET.fromstring(zf.read(target)).iter(f"{NS}c"):
            r, col = ref_to_rc(c.attrib["r"])
            t = c.attrib.get("t")
            if c.find(f"{NS}f") is not None:
                f_cnt += 1
            v_el = c.find(f"{NS}v")
            if v_el is not None and v_el.text is not None and t not in ("s", "str", "b", "e"):
                cols.setdefault(col, []).append((r, float(v_el.text)))
        sheets[name] = {k: [v for _, v in sorted(vals)] for k, vals in cols.items()}
        formula_counts[name] = f_cnt
    return sheets, formula_counts


def linfit(x: list[float], y: list[float]):
    n = len(x)
    mx, my = sum(x) / n, sum(y) / n
    sxx = sum((a - mx) ** 2 for a in x)
    syy = sum((b - my) ** 2 for b in y)
    sxy = sum((a - mx) * (b - my) for a, b in zip(x, y))
    r = sxy / math.sqrt(sxx * syy)
    slope = sxy / sxx
    intercept = my - slope * mx
    max_err = max(abs(b - (slope * a + intercept)) for a, b in zip(x, y))
    return r, slope, intercept, max_err


def main() -> None:
    raw = fetch(URL)
    digest = hashlib.sha256(raw).hexdigest()
    print(f"Workbook SHA-256: {digest}")
    assert digest == EXPECTED_SHA256, digest

    sheets, fcounts = read_xlsx(raw)
    print(f"Sheets: {len(sheets)}")
    assert len(sheets) == 39

    exact_pairs = [
        ("Fig. 2D-E", "D", "G", 30, 1.10, 0.0, 1e-12, "WT P0 CT EXP.2 -> EXP.3"),
        ("Fig. 2D-E", "E", "H", 30, 1.32, 0.0, 1e-12, "WT P0 TR EXP.2 -> EXP.3"),
        ("Fig. 2D-E", "J", "S", 29, 1.0126, 0.0, 1e-2, "atfs-1 P0 CT EXP.1 -> EXP.2"),
        ("Fig. 2D-E", "K", "T", 29, 1.0125, 0.0, 1e-2, "atfs-1 P0 TR EXP.1 -> EXP.2"),
        ("Fig. 2D-E", "P", "Y", 29, 1.0000, 0.0, 1e-2, "atfs-1 F2 CT EXP.1 -> EXP.2"),
        ("Fig. 2D-E", "Q", "Z", 29, 0.9999, 0.0, 1e-2, "atfs-1 F2 TR EXP.1 -> EXP.2"),
        ("Fig. 2D-E", "AT", "BC", 30, 1.0639, 0.0, 1e-2, "dve-1 P0 CT EXP.2 -> EXP.3"),
        ("Fig. 2D-E", "AU", "BD", 30, 1.0639, 0.0, 1e-2, "dve-1 P0 TR EXP.2 -> EXP.3"),
        ("Fig. 3D", "M", "AE", 29, 1.0 / 1.45, 0.0, 1e-12, "skn-1 F1 CT EXP.1 -> EXP.3"),
        ("Fig. 3D", "N", "AF", 29, 1.0 / 1.45, 0.0, 1e-12, "skn-1 F1 TR EXP.1 -> EXP.3"),
        ("Fig. 3D", "P", "Y", 29, 1.0 / 1.45, 0.0, 1e-12, "skn-1 F2 CT EXP.1 -> EXP.2"),
        ("Fig. 3D", "Q", "Z", 29, 1.0 / 1.45, 0.0, 1e-12, "skn-1 F2 TR EXP.1 -> EXP.2"),
        ("Fig. 3E", "B", "E", 30, 0.68, 0.0, 1e-12, "WT P0 TR EXP.1 -> EXP.2"),
        ("Fig. 3E", "M", "V", 30, 1.4200, 0.0, 1e-3, "daf-16 F1 CT EXP.1 -> EXP.2"),
        ("Fig. 3E", "N", "W", 30, 1.4200, 0.0, 1e-3, "daf-16 F1 TR EXP.1 -> EXP.2"),
        ("Fig. 4D-E", "P", "AH", 30, 0.9719, 0.0, 1e-2, "set-2 F2 CT EXP.1 -> EXP.3"),
        ("Fig. 4D-E", "Q", "AI", 30, 0.9719, 0.0, 1e-2, "set-2 F2 TR EXP.1 -> EXP.3"),
        ("Supplementary Fig. 6D", "J", "P", 30, 0.9523, 0.0, 1e-2, "F1 atfs-1 CT EXP.1 -> EXP.3"),
        ("Supplementary Fig. 6D", "K", "Q", 30, 0.9524, 0.0, 1e-2, "F1 atfs-1 TR EXP.1 -> EXP.3"),
        ("Supplementary Fig. 6D", "AB", "AH", 30, 0.9741, 0.0, 1e-2, "F2 atfs-1 CT EXP.1 -> EXP.3"),
        ("Supplementary Fig. 6D", "AC", "AI", 30, 0.9739, 0.0, 1e-2, "F2 atfs-1 TR EXP.1 -> EXP.3"),
        ("Supplementary Fig. 7D", "E", "Q", 30, 3.50, -7.0, 1e-12, "F1 TR EXP.1 -> EXP.3 (3.5x - 7)"),
        ("Supplementary Fig. 8D", "AT", "AZ", 31, 0.8895, 0.0, 1e-2, "F2 skn-1 CT EXP.1 -> EXP.3"),
        ("Supplementary Fig. 8D", "AU", "BA", 32, 0.8879, 0.0, 7e-2, "F2 skn-1 TR EXP.1 -> EXP.3"),
    ]
    for sname, c1, c2, exp_n, exp_sl, exp_ic, max_tol, desc in exact_pairs:
        v1 = sheets[sname][col_to_idx(c1)]
        v2 = sheets[sname][col_to_idx(c2)]
        assert len(v1) == exp_n and len(v2) == exp_n, (sname, c1, c2, len(v1), len(v2))
        r, sl, ic, err = linfit(v1, v2)
        print(f"{sname:21s} {c1:2s}->{c2:2s} (n={exp_n}): r={r:.8f} y={sl:.6f}*x+{ic:.4f} err={err:.2e} | {desc}")
        assert r > 0.9999 and abs(sl - exp_sl) < 2e-3 and abs(ic - exp_ic) < 5e-2 and err < max_tol

    for sname in ("Fig. 2D-E", "Fig. 3D", "Fig. 3E", "Fig. 4D-E", "Supplementary Fig. 6D", "Supplementary Fig. 7D"):
        assert fcounts[sname] == 0

    ctrl_v1 = sheets["Fig. 2D-E"][col_to_idx("A")]
    ctrl_v2 = sheets["Fig. 2D-E"][col_to_idx("D")]
    n_c = min(len(ctrl_v1), len(ctrl_v2))
    r_ctrl, _, _, _ = linfit(ctrl_v1[:n_c], ctrl_v2[:n_c])
    print(f"Clean control Fig. 2D-E WT P0 CT EXP.1 vs EXP.2 (A vs D, n={n_c}): r={r_ctrl:.4f}")
    assert abs(r_ctrl) < 0.5

    print("ALL CHECKS PASSED")


if __name__ == "__main__":
    main()
