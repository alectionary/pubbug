#!/usr/bin/env python3
import hashlib
import io
import re
import urllib.request
import xml.etree.ElementTree as ET
import zipfile

URL = "https://dm5migu4zj3pb.cloudfront.net/manuscripts/162000/162479/JCI162479.sdval.xlsx"
EXPECTED_SHA256 = "dd89d98c6f3defc19ad2f5847946dfc253696fbb8d19f1fd4a1ddb25d7ada677"

LEFT_SHEETS = ["Fig 2B", "Fig 2C", "Fig 2L", "Fig 3F", "Fig 3G", "Fig 3H", "Fig 3I", "Fig 3L"]
RIGHT_SHEETS = ["Fig 4C", "Fig 4D", "Fig 4E", "Fig 4F", "Fig 4G", "Fig 4I", "Fig 5B", "Fig 5G", "Fig 5H", "Fig 7A"]
EXTRA_SHEETS = ["Fig 5A"]
ALL_SUSPECT = LEFT_SHEETS + RIGHT_SHEETS + EXTRA_SHEETS
CONTROLS = ["Fig 9C", "Fig 2A", "Fig 1O", "Fig 1K"]

NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
REL_NS = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"


def fetch(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "bunsen-reproduce/1.0"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        return resp.read()


def read_xlsx(raw: bytes):
    zf = zipfile.ZipFile(io.BytesIO(raw))
    rels = {}
    for rel in ET.fromstring(zf.read("xl/_rels/workbook.xml.rels")):
        rels[rel.attrib["Id"]] = rel.attrib["Target"].lstrip("/")
    wb = ET.fromstring(zf.read("xl/workbook.xml"))
    sheets = {}
    formula_count = 0
    for sh in wb.iter(f"{NS}sheet"):
        name = sh.attrib["name"]
        target = rels[sh.attrib[f"{REL_NS}id"]]
        if not target.startswith("xl/"):
            target = "xl/" + target
        cells = {}
        for c in ET.fromstring(zf.read(target)).iter(f"{NS}c"):
            ref = c.attrib["r"]
            t = c.attrib.get("t")
            if c.find(f"{NS}f") is not None:
                formula_count += 1
            v_el = c.find(f"{NS}v")
            if v_el is not None and v_el.text is not None and t not in ("s", "str", "b", "e"):
                cells[ref] = float(v_el.text)
        sheets[name] = cells
    return sheets, formula_count


def tail_digits(cells: dict[str, float]):
    counts = [0] * 10
    adj = 0
    pairs = 0
    n_cells = 0
    for v in cells.values():
        s = repr(float(v))
        if "e" in s.lower() or "." not in s:
            continue
        frac = s.split(".")[1]
        if len(frac) < 3:
            continue
        n_cells += 1
        for ch in frac[1:]:
            counts[int(ch)] += 1
        for a, b in zip(frac, frac[1:]):
            pairs += 1
            if abs(int(a) - int(b)) == 1:
                adj += 1
    total = sum(counts)
    exp = total / 10.0
    chi2 = sum((c - exp) ** 2 / exp for c in counts) if total else 0.0
    return n_cells, total, counts, chi2, adj, pairs


def main() -> None:
    raw = fetch(URL)
    digest = hashlib.sha256(raw).hexdigest()
    print(f"Workbook SHA-256: {digest}")
    assert digest == EXPECTED_SHA256, digest

    sheets, formulas = read_xlsx(raw)
    print(f"Sheets: {len(sheets)} | Formulas: {formulas}")
    assert len(sheets) == 44 and formulas == 0

    tot_cells = 0
    tot_digits = 0
    tot_counts = [0] * 10
    tot_adj = 0
    tot_pairs = 0
    for name in ALL_SUSPECT:
        cells, n, counts, chi2, adj, pairs = tail_digits(sheets[name])
        tot_cells += cells
        tot_digits += n
        tot_counts = [a + b for a, b in zip(tot_counts, counts)]
        tot_adj += adj
        tot_pairs += pairs

    exp = tot_digits / 10.0
    pooled_chi2 = sum((c - exp) ** 2 / exp for c in tot_counts)
    adj_rate = tot_adj / tot_pairs
    print(
        f"19 suspect sheets pooled: {tot_cells} cells, {tot_digits} tail digits, "
        f"chi2={pooled_chi2:.1f}, adjacent-key steps={tot_adj}/{tot_pairs} ({adj_rate*100:.1f}% vs 18.0%)"
    )
    assert tot_cells == 656 and tot_digits == 3042 and pooled_chi2 > 730.0 and adj_rate > 0.47

    examples = [
        ("Fig 4F", "C6", 0.987654),
        ("Fig 4D", "C7", 1.098712),
        ("Fig 2L", "K11", 0.9123454),
        ("Fig 3L", "C15", 0.54321),
        ("Fig 4I", "F5", 14.789283),
        ("Fig 5H", "C6", 3.23434),
        ("Fig 7A", "C11", 0.9987653277),
    ]
    for sheet, cell, expected in examples:
        val = sheets[sheet][cell]
        assert val == expected, (sheet, cell, val, expected)
    print("Verbatim number-row cells verified:", ", ".join(f"{s}!{c}={v}" for s, c, v in examples))

    for name in CONTROLS:
        cells, n, counts, chi2, adj, pairs = tail_digits(sheets[name])
        rate = (adj / pairs * 100.0) if pairs else 0.0
        print(f"Clean control {name}: {cells} cells, {n} tail digits, chi2={chi2:.1f}, adj={rate:.1f}%")
        assert chi2 < 15.0
    print("ALL BAHN ET AL. (2023) JCI CHECKS PASSED.")


if __name__ == "__main__":
    main()
