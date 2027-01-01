import hashlib
import math
import re
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

URL = "https://static-content.springer.com/esm/art%3A10.1038%2Fs41551-022-00965-4/MediaObjects/41551_2022_965_MOESM4_ESM.xlsx"
EXPECTED_SHA256 = "c78dcf6e17c627621d38b2924f41b1daf9fcd7280b968bbfd764a9a426f4e037"
LOCAL = Path("41551_2022_965_MOESM4_ESM.xlsx")
NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
R_NS = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"


def fetch():
    if not LOCAL.exists():
        req = urllib.request.Request(URL, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=60) as resp:
            LOCAL.write_bytes(resp.read())
    digest = hashlib.sha256(LOCAL.read_bytes()).hexdigest()
    assert digest == EXPECTED_SHA256, f"SHA-256 mismatch: {digest}"
    print(f"Verified SHA-256: {digest}")
    return LOCAL


def load_sheets(path, names):
    out = {}
    with zipfile.ZipFile(path) as zf:
        wb = ET.fromstring(zf.read("xl/workbook.xml"))
        rels = ET.fromstring(zf.read("xl/_rels/workbook.xml.rels"))
        rid_map = {r.attrib["Id"]: r.attrib["Target"] for r in rels}
        for sheet in wb.findall(".//m:sheet", NS):
            name = sheet.attrib["name"]
            if name not in names:
                continue
            target = rid_map[sheet.attrib[R_NS]]
            if not target.startswith("xl/"):
                target = "xl/" + target.lstrip("/")
            root = ET.fromstring(zf.read(target))
            rows = {}
            formulas = 0
            for cell in root.findall(".//m:c", NS):
                if cell.find("m:f", NS) is not None:
                    formulas += 1
                v = cell.find("m:v", NS)
                if v is None or v.text is None or cell.attrib.get("t") in ("s", "str", "b", "e"):
                    continue
                m = re.match(r"([A-Z]+)(\d+)", cell.attrib["r"])
                rows.setdefault(int(m.group(2)), {})[m.group(1)] = float(v.text)
            out[name] = (target, formulas, rows)
    return out


def corr(xs, ys):
    n = len(xs)
    mx = sum(xs) / n
    my = sum(ys) / n
    num = sum((a - mx) * (b - my) for a, b in zip(xs, ys))
    dx = math.sqrt(sum((a - mx) ** 2 for a in xs))
    dy = math.sqrt(sum((b - my) ** 2 for b in ys))
    return num / (dx * dy)


def d2_corr(xs, ys):
    d2x = [xs[i + 2] - 2.0 * xs[i + 1] + xs[i] for i in range(len(xs) - 2)]
    d2y = [ys[i + 2] - 2.0 * ys[i + 1] + ys[i] for i in range(len(ys) - 2)]
    return corr(d2x, d2y)


def main():
    path = fetch()
    sheets = load_sheets(path, {"Supplementary Fig 22c", "Supplementary Fig 22b", "Supplementary Fig 7a"})

    tgt22c, f22c, s22c = sheets["Supplementary Fig 22c"]
    rows_bd = [r for r in sorted(s22c) if "A" in s22c[r] and "B" in s22c[r] and "D" in s22c[r]]
    rows_bcd = [r for r in rows_bd if "C" in s22c[r]]
    r1 = [s22c[r]["B"] for r in rows_bd]
    r3 = [s22c[r]["D"] for r in rows_bd]
    r1_ov = [s22c[r]["B"] for r in rows_bcd]
    r2_ov = [s22c[r]["C"] for r in rows_bcd]
    res = [abs(c - (25.0 + 1.25 * (a - 25.0))) for a, c in zip(r1, r3)]
    max_res = max(res)
    rmse = math.sqrt(sum(e * e for e in res) / len(res))
    nz_steps = 0
    match_steps = 0
    for i in range(len(r1) - 1):
        da = r1[i + 1] - r1[i]
        dc = r3[i + 1] - r3[i]
        if da != 0.0:
            nz_steps += 1
            if da * dc > 0.0:
                match_steps += 1
    ov_nz = 0
    ov_m12 = 0
    for i in range(len(r1_ov) - 1):
        da = r1_ov[i + 1] - r1_ov[i]
        db = r2_ov[i + 1] - r2_ov[i]
        if da != 0.0:
            ov_nz += 1
            if da * db > 0.0:
                ov_m12 += 1
    assert f22c == 0
    assert len(rows_bd) == 15805
    assert max_res <= 5.01e-6
    assert match_steps == nz_steps == 15796
    print(f"Sup Fig 22c ({tgt22c}): n={len(rows_bd)}, max_res={max_res:.2e} C, rmse={rmse:.2e} C")
    print(f"  10-ms step signs Rep1 vs Rep3: {match_steps}/{nz_steps} (100.00%), d2_corr={d2_corr(r1, r3):.10f}")
    print(f"  10-ms step signs Rep1 vs Rep2 (n={len(rows_bcd)}): {ov_m12}/{ov_nz} ({100.0 * ov_m12 / ov_nz:.1f}%), d2_corr={d2_corr(r1_ov, r2_ov):.4f}")

    tgt22b, _, s22b = sheets["Supplementary Fig 22b"]
    rows_22b = [r for r in sorted(s22b) if all(c in s22b[r] for c in ("A", "B", "C", "D"))]
    b1 = [s22b[r]["B"] for r in rows_22b]
    b2 = [s22b[r]["C"] for r in rows_22b]
    b3 = [s22b[r]["D"] for r in rows_22b]
    b_nz = sum(1 for i in range(len(b1) - 1) if b1[i + 1] != b1[i])
    b_m12 = sum(1 for i in range(len(b1) - 1) if (b1[i + 1] - b1[i]) * (b2[i + 1] - b2[i]) > 0.0)
    print(f"Sup Fig 22b control ({tgt22b}): n={len(rows_22b)}, maxT=[{max(b1):.2f}, {max(b2):.2f}, {max(b3):.2f}] C, step12={100.0 * b_m12 / b_nz:.1f}%")

    tgt7a, _, s7a = sheets["Supplementary Fig 7a"]
    rows_7a = [r for r in sorted(s7a) if "A" in s7a[r]]
    assert len(rows_7a) == 70
    assert all(s7a[r]["B"] == s7a[r]["E"] == s7a[r]["H"] for r in rows_7a)
    assert all(s7a[r]["C"] == s7a[r]["F"] == s7a[r]["I"] for r in rows_7a)
    assert any(s7a[r]["K"] != s7a[r]["B"] for r in rows_7a)
    diams = [s7a[r]["A"] for r in rows_7a]
    def wmean(col):
        vals = [s7a[r][col] for r in rows_7a]
        return sum(d * v for d, v in zip(diams, vals)) / sum(vals)
    print(f"Sup Fig 7a ({tgt7a}): 70/70 bins exact Rep1 (B==E==H, mean {wmean('B'):.2f} nm) and Rep2 (C==F==I, mean {wmean('C'):.2f} nm)")
    print(f"  Rep3 means: PBS={wmean('D'):.2f} nm, 10% serum={wmean('G'):.2f} nm, 37 C={wmean('J'):.2f} nm")
    print(f"  After 2 weeks control: Rep1={wmean('K'):.2f} nm, Rep2={wmean('L'):.2f} nm, Rep3={wmean('M'):.2f} nm")


if __name__ == "__main__":
    main()
