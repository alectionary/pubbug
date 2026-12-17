#!/usr/bin/env python3
import hashlib
import io
import re
import urllib.request
import xml.etree.ElementTree as ET
import zipfile

URL = "https://static-content.springer.com/esm/art%3A10.1038%2Fs42003-021-02466-7/MediaObjects/42003_2021_2466_MOESM4_ESM.xlsx"
EXPECTED_SHA256 = "7c01077963408c0a3f7acd739a460a3183974f98cb906c141e96884e1c96ba87"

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


def read_xlsx(raw: bytes):
    zf = zipfile.ZipFile(io.BytesIO(raw))
    rels = {}
    for rel in ET.fromstring(zf.read("xl/_rels/workbook.xml.rels")):
        rels[rel.attrib["Id"]] = rel.attrib["Target"].lstrip("/")
    wb = ET.fromstring(zf.read("xl/workbook.xml"))
    sheets = {}
    grids = {}
    formula_count = 0
    for sh in wb.iter(f"{NS}sheet"):
        name = sh.attrib["name"]
        target = rels[sh.attrib[f"{REL_NS}id"]]
        if not target.startswith("xl/"):
            target = "xl/" + target
        cols: dict[int, list[tuple[int, float]]] = {}
        grid: dict[int, dict[int, float]] = {}
        for c in ET.fromstring(zf.read(target)).iter(f"{NS}c"):
            r, col = col_to_idx(c.attrib["r"])
            t = c.attrib.get("t")
            if c.find(f"{NS}f") is not None:
                formula_count += 1
            v_el = c.find(f"{NS}v")
            if v_el is not None and v_el.text is not None and t not in ("s", "str", "b", "e"):
                val = float(v_el.text)
                cols.setdefault(col, []).append((r, val))
                grid.setdefault(r, {})[col] = val
        sheets[name] = {k: [v for _, v in sorted(vals)] for k, vals in cols.items()}
        grids[name] = grid
    return sheets, grids, formula_count


def ratio_stats(a: list[float], b: list[float]):
    ratios = [x / y for x, y in zip(a, b) if abs(y) > 1e-9]
    mean_r = sum(ratios) / len(ratios)
    max_rel = max(abs(r - mean_r) / abs(mean_r) for r in ratios)
    return len(ratios), mean_r, max_rel


def excel_round(x: float) -> int:
    return int(x + 0.5)


def main() -> None:
    raw = fetch(URL)
    digest = hashlib.sha256(raw).hexdigest()
    print(f"Workbook SHA-256: {digest}")
    assert digest == EXPECTED_SHA256, digest

    sheets, grids, formulas = read_xlsx(raw)
    print(f"Sheets: {len(sheets)} | Formulas: {formulas}")
    assert len(sheets) == 63 and formulas == 0

    checks = [
        ("Fig S7c vs Fig 2f Vehicle (ThT)", "Fig S7c", 2, "Fig 2f", 2, 0.87654323, 1e-6),
        ("Fig S7c vs Fig 2f IAPP fibrils (ThT)", "Fig S7c", 3, "Fig 2f", 3, 1.12345677, 1e-6),
        ("Fig S7d vs Fig 2g Vehicle (ANS)", "Fig S7d", 2, "Fig 2g", 2, 0.87654323, 1e-6),
        ("Fig S7d vs Fig 2g IAPP fibrils (ANS)", "Fig S7d", 3, "Fig 2g", 3, 1.12345677, 1e-6),
        ("Fig 4f-IAPP 0h vs Fig 2f N21Q fibrils", "Fig 4f-IAPP", 3, "Fig 2f", 4, 0.76543200, 1e-6),
        ("Fig 4f-IAPP 12h vs Fig 2f IAPP fibrils", "Fig 4f-IAPP", 7, "Fig 2f", 3, 0.86543200, 1e-6),
        ("Fig 4f-IAPP 120h vs 96h", "Fig 4f-IAPP", 11, "Fig 4f-IAPP", 10, 0.98765400, 1e-6),
        ("Fig 4f-IAPP 2h vs Fig 2f N21Q fibrils", "Fig 4f-IAPP", 4, "Fig 2f", 4, 1.00000000, 1e-9),
        ("Fig 4e-IAPP 48h vs Fig 2e N21Q fibrils", "Fig 4e-IAPP", 8, "Fig 2e", 3, 1.00000000, 1e-9),
        ("Fig 4e-IAPP 12h vs 6h", "Fig 4e-IAPP", 6, "Fig 4e-IAPP", 5, 1.23224544, 1e-5),
        ("Fig 4e-N21Q 12h vs 6h (same factor!)", "Fig 4e-N21Q", 6, "Fig 4e-N21Q", 5, 1.23224543, 1e-5),
        ("Fig 5c-FCN23 IAPP 20h vs 12h", "Fig 5c-FCN23 IAPP", 9, "Fig 5c-FCN23 IAPP", 7, 0.89000000, 1e-5),
        ("Fig 5c-FCN23 IAPP 24h vs 16h (0.89^2)", "Fig 5c-FCN23 IAPP", 10, "Fig 5c-FCN23 IAPP", 8, 0.79210000, 1e-5),
        ("Fig 5c-FCN23 IAPP 48h vs 24h", "Fig 5c-FCN23 IAPP", 11, "Fig 5c-FCN23 IAPP", 10, 0.80000000, 1e-5),
        ("Fig 7a-ThT 2.5% seeds vs 2.0% seeds", "Fig 7a-ThT", 8, "Fig 7a-ThT", 7, 1.00000000, 1e-9),
        ("Fig S20a ThT 0.5% seeds vs N21Q", "Fig S20a", 4, "Fig S20a", 3, 1.11375239, 1e-5),
        ("Fig S20b ANS 0.5% seeds vs N21Q", "Fig S20b", 4, "Fig S20b", 3, 1.11375238, 1e-5),
    ]
    for label, s1, c1, s2, c2, expected_r, tol in checks:
        v1 = sheets[s1][c1]
        v2 = sheets[s2][c2]
        n, mean_r, max_rel = ratio_stats(v1, v2)
        print(f"{label}: n={n}, ratio={mean_r:.8f}, max_rel_err={max_rel:.2e}")
        assert n >= 95 and abs(mean_r - expected_r) < tol and max_rel < 5e-6

    g1d = grids["Fig 1d"]
    for rb, rd, exp in [(2, 5, 1.231730), (3, 6, 1.231730), (4, 7, 1.231730), (2, 8, 1.012317), (3, 9, 1.012317), (4, 10, 1.012317)]:
        ratios = [g1d[rd][c] / g1d[rb][c] for c in (2, 3, 4)]
        assert max(abs(r - exp) for r in ratios) < 1e-5, (rb, rd, ratios)
    print("Fig 1d Caspase-3 Vehicle: 6/9 timepoints = 1.231730x & 1.012317x of 1h-2h (18/18 cells)")

    g1c, gs7b = grids["Fig 1c"], grids["Fig S7b"]
    r2 = [gs7b[3][c] / g1c[3][c] for c in (2, 3, 4, 5, 6, 7)]
    r5 = [gs7b[4][c] / g1c[4][c] for c in (5, 6, 7)]
    r10 = [gs7b[5][c] / g1c[5][c] for c in (5, 6, 7)]
    assert max(abs(r - 0.98765435) for r in r2) < 1e-6
    assert max(abs(r - 0.76545679) for r in r5) < 1e-6
    assert max(abs(r - 0.59876543) for r in r10) < 1e-6
    print("Fig S7b cell viability vs Fig 1c: 2uM=0.98765435x (6/6), 5uM=0.76545679x (3/3), 10uM=0.59876543x (3/3)")

    g6a = grids["Fig 6a"]
    n_6a = sum(
        1
        for r in range(3, 23)
        if int(g6a[r][6]) == excel_round(0.9 * g6a[r][5]) and int(g6a[r][7]) == excel_round(1.1 * g6a[r][5])
    )
    assert n_6a == 17, n_6a
    print(f"Fig 6a LUV membrane leakage N21Q: {n_6a}/20 timepoints match round(0.9x) & round(1.1x)")

    g6b = grids["Fig 6b"]
    for rd, cols, exp in [(9, (2, 3, 4, 5, 6, 7, 8, 9), 1.110763), (10, (2, 3, 4, 5, 6, 7, 8), 1.329023), (11, (2, 3, 4, 5, 6, 7, 8), 1.434182)]:
        ratios = [g6b[rd][c] / g6b[8][c] for c in cols]
        assert max(abs(r - exp) for r in ratios) < 2e-6, (rd, ratios)
    assert all(abs(g6b[r][2] / g6b[r][5] - 0.9) < 1e-5 for r in range(2, 12))
    assert all(abs(g6b[r][8] / g6b[r][2] - 1.25) < 1e-5 for r in range(2, 8))
    print("Fig 6b LDH cell rupture: 3.5h/4h/6h = 1.110763x / 1.329023x / 1.434182x of 3h across IAPP & N21Q")

    gs16a = grids["Fig S16a"]
    diffs = []
    n21q_scaled = 0
    for rm, ro in [(2, 10), (3, 11), (4, 12), (5, 13)]:
        for c in range(2, 8):
            if c in gs16a[rm] and c in gs16a[ro]:
                d = gs16a[rm][c] - gs16a[ro][c]
                assert abs(d - round(d)) < 1e-5 and int(round(d)) in (20, 30, 40, 50, 60)
                diffs.append(int(round(d)))
                if abs(gs16a[ro][c + 6] / gs16a[ro][c] - 0.4135432) < 1e-5:
                    n21q_scaled += 1
    assert len(diffs) == 21 and n21q_scaled == 18
    print("Fig S16a cell viability: 21/21 IAPP oligomer = monomer minus exact {20..60}; 18/21 N21Q = 0.4135432x")

    print("ALL NGUYEN ET AL. (2021) COMMUN. BIOL. SPECTRA + CELL-TOXICITY CHECKS PASSED.")


if __name__ == "__main__":
    main()
