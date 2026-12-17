#!/usr/bin/env python3
import hashlib
import io
import re
import urllib.request
import xml.etree.ElementTree as ET
import zipfile

URL = "https://static-content.springer.com/esm/art%3A10.1038%2Fs41467-025-57139-4/MediaObjects/41467_2025_57139_MOESM4_ESM.xlsx"
EXPECTED_SHA256 = "2a10cae4e4a1bad783e95d5b904f29c5f5241d57a68b1f183564ae64594fc647"

NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
REL_NS = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"


def fetch(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "bunsen-reproduce/1.0"})
    with urllib.request.urlopen(req, timeout=60) as resp:
        return resp.read()


def col_to_idx(letters: str) -> int:
    col = 0
    for ch in letters:
        col = col * 26 + (ord(ch) - 64)
    return col


def ref_to_rc(ref: str) -> tuple[int, int]:
    m = re.match(r"([A-Z]+)(\d+)", ref)
    return int(m.group(2)), col_to_idx(m.group(1))


def read_sheets(raw: bytes, wanted: set[str]):
    zf = zipfile.ZipFile(io.BytesIO(raw))
    rels = {
        rel.attrib["Id"]: rel.attrib["Target"].lstrip("/")
        for rel in ET.fromstring(zf.read("xl/_rels/workbook.xml.rels"))
    }
    wb = ET.fromstring(zf.read("xl/workbook.xml"))
    grids = {}
    formula_counts = {}
    for sh in wb.iter(f"{NS}sheet"):
        name = sh.attrib["name"]
        if name not in wanted:
            continue
        target = rels[sh.attrib[f"{REL_NS}id"]]
        if not target.startswith("xl/"):
            target = "xl/" + target
        grid = {}
        f_cnt = 0
        for c in ET.fromstring(zf.read(target)).iter(f"{NS}c"):
            r, col = ref_to_rc(c.attrib["r"])
            t = c.attrib.get("t")
            if c.find(f"{NS}f") is not None:
                f_cnt += 1
            v_el = c.find(f"{NS}v")
            if v_el is not None and v_el.text is not None and t not in ("s", "str", "b", "e"):
                grid[(r, col)] = float(v_el.text)
        grids[name] = grid
        formula_counts[name] = f_cnt
    return grids, formula_counts


def col_vec(grid, col_letters: str, r1: int, r2: int) -> list[float]:
    c = col_to_idx(col_letters)
    return [grid[(r, c)] for r in range(r1, r2 + 1) if (r, c) in grid]


def check_ratio(label: str, a: list[float], b: list[float], expected_r: float, tol: float):
    assert len(a) == len(b) and len(a) >= 260, (label, len(a), len(b))
    ratios = [y / x for x, y in zip(a, b) if abs(x) > 0.2]
    med = sorted(ratios)[len(ratios) // 2]
    max_err = max(abs(y - med * x) for x, y in zip(a, b))
    print(f"{label}: n={len(a)}, ratio={med:.6f} (1/ratio={1/med:.6f}), max_err={max_err:.2e}")
    assert abs(med - expected_r) < 1e-5 and max_err < tol, (label, med, max_err)


def main() -> None:
    raw = fetch(URL)
    digest = hashlib.sha256(raw).hexdigest()
    print(f"Workbook SHA-256: {digest}")
    assert digest == EXPECTED_SHA256, digest

    grids, fcounts = read_sheets(raw, {"Figure 3", "Figure 4", "Figure S17"})
    assert fcounts["Figure 3"] == 0 and fcounts["Figure 4"] == 0
    print(f"Formulas in Figure 3 & Figure 4: {fcounts['Figure 3']} & {fcounts['Figure 4']}")

    g4 = grids["Figure 4"]
    fatigue_pairs = [
        ("Fig. 4l 1,000 -> 100,000 cycles", "BH", "BI", "BP", "BQ", 1.0, 1e-12),
        ("Fig. 4l 5,000 -> 500,000 cycles", "BJ", "BK", "BR", "BS", 1.0 / 1.018, 2e-5),
        ("Fig. 4l 10,000 -> 700,000 cycles", "BL", "BM", "BT", "BU", 1.0 / 1.018, 2e-5),
        ("Fig. 4l 50,000 -> 1,000,000 cycles", "BN", "BO", "BV", "BW", 1.0 / 1.020075, 2e-5),
    ]
    for label, e1, p1, e2, p2, exp_r, tol in fatigue_pairs:
        ev1, ev2 = col_vec(g4, e1, 4, 404), col_vec(g4, e2, 4, 404)
        pv1, pv2 = col_vec(g4, p1, 4, 404), col_vec(g4, p2, 4, 404)
        max_de = max(abs(x - y) for x, y in zip(ev1, ev2))
        print(f"{label} E-field ({e1} vs {e2}): n={len(ev1)}, max|dE|={max_de:.2e}")
        assert max_de == 0.0, (label, max_de)
        check_ratio(f"{label} P-curve ({p1} -> {p2})", pv1, pv2, exp_r, tol)

    early_controls = [("1 vs 10", "BB", "BD"), ("10 vs 100", "BD", "BF"), ("100 vs 1k", "BF", "BH"), ("1k vs 5k", "BH", "BJ"), ("5k vs 10k", "BJ", "BL"), ("10k vs 50k", "BL", "BN")]
    for lbl, ea, eb in early_controls:
        va, vb = col_vec(g4, ea, 4, 404), col_vec(g4, eb, 4, 404)
        max_de = max(abs(x - y) for x, y in zip(va, vb))
        assert max_de > 0.08, (lbl, max_de)
        print(f"Control early-cycle E-field jitter {lbl} ({ea} vs {eb}): max|dE|={max_de:.4f} kV/cm")

    check_ratio(
        "Fig. 4k 200 C -> Fig. 4l 1 cycle P (AZ -> BC)",
        col_vec(g4, "AZ", 4, 404),
        col_vec(g4, "BC", 4, 404),
        1.073352,
        2e-5,
    )

    g3 = grids["Figure 3"]
    check_ratio("Fig. 3b I-E 620 -> 670 kV/cm (AA -> AC)", col_vec(g3, "AA", 4, 404), col_vec(g3, "AC", 4, 404), 1.05, 2e-5)
    check_ratio("Fig. 3h I-t 255 -> 300 kV/cm (BZ -> CA)", col_vec(g3, "BZ", 4, 404), col_vec(g3, "CA", 4, 404), 1.15, 3e-5)
    check_ratio("Fig. 3h WD 210 -> 300 kV/cm (CH -> CJ)", col_vec(g3, "CH", 4, 265), col_vec(g3, "CJ", 4, 265), 1.668196, 3e-5)

    print("ALL CHECKS PASSED")


if __name__ == "__main__":
    main()
