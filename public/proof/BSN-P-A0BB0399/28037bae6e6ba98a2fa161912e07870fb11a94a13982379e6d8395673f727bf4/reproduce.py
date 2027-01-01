from __future__ import annotations

import hashlib
import io
import math
import re
import sys
import urllib.request
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET

EXPECTED_SHA256 = "b019419cb22664b8ebf332f7b3a2b30f38bec15cd3d1aa4bf3fee00ab7aa037e"
SPRINGER_URL = "https://static-content.springer.com/esm/art%3A10.1038%2Fs41467-024-45473-y/MediaObjects/41467_2024_45473_MOESM4_ESM.xlsx"
PMC_URL = "https://pmc-oa-opendata.s3.amazonaws.com/PMC10883948.1/41467_2024_45473_MOESM4_ESM.xlsx"

NS = {
    "m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
    "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
}


def load_workbook_bytes() -> bytes:
    if len(sys.argv) > 1:
        data = Path(sys.argv[1]).read_bytes()
    else:
        local = Path("41467_2024_45473_MOESM4_ESM.xlsx")
        if local.exists():
            data = local.read_bytes()
        else:
            data = b""
            for url in (SPRINGER_URL, PMC_URL):
                req = urllib.request.Request(url, headers={"User-Agent": "BunsenReproducer/1.0"})
                try:
                    with urllib.request.urlopen(req, timeout=60) as resp:
                        data = resp.read()
                    if data:
                        break
                except Exception:
                    continue
    digest = hashlib.sha256(data).hexdigest()
    assert digest == EXPECTED_SHA256, f"SHA-256 mismatch: {digest}"
    return data


def col_row(ref: str) -> tuple[int, int]:
    m = re.match(r"([A-Z]+)(\d+)", ref)
    assert m is not None
    c = 0
    for ch in m.group(1):
        c = c * 26 + (ord(ch) - 64)
    return c, int(m.group(2))


def parse_xlsx(data: bytes) -> dict[str, dict[tuple[int, int], object]]:
    sheets: dict[str, dict[tuple[int, int], object]] = {}
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        sst: list[str] = []
        if "xl/sharedStrings.xml" in z.namelist():
            sroot = ET.fromstring(z.read("xl/sharedStrings.xml"))
            for si in sroot.findall("m:si", NS):
                sst.append("".join(t.text or "" for t in si.iter() if t.tag.endswith("}t")))
        wb = ET.fromstring(z.read("xl/workbook.xml"))
        rels = ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))
        rmap = {el.attrib["Id"]: el.attrib["Target"] for el in rels}
        for sh in wb.findall(".//m:sheet", NS):
            name = sh.attrib["name"]
            rid = sh.attrib["{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"]
            tgt = rmap[rid].lstrip("/")
            if not tgt.startswith("xl/"):
                tgt = "xl/" + tgt
            root = ET.fromstring(z.read(tgt))
            cells: dict[tuple[int, int], object] = {}
            for cel in root.findall(".//m:c", NS):
                ref = cel.attrib["r"]
                t = cel.attrib.get("t")
                vel = cel.find("m:v", NS)
                val: object | None = None
                if t == "s" and vel is not None and vel.text is not None:
                    val = sst[int(vel.text)]
                elif vel is not None and vel.text is not None:
                    try:
                        val = float(vel.text)
                    except ValueError:
                        val = vel.text
                if val is not None:
                    c, r = col_row(ref)
                    cells[(r, c)] = val
            sheets[name] = cells
    return sheets


def tf(v: object) -> float:
    if isinstance(v, (int, float)):
        return float(v)
    return float(str(v).strip())


def main() -> None:
    raw = load_workbook_bytes()
    sheets = parse_xlsx(raw)
    assert len(sheets) == 19
    print(f"Verified official VoR workbook SHA-256: {EXPECTED_SHA256} ({len(raw)} bytes, 19 sheets)")

    bw_blocks = [
        ("Fig.1", "Fig.1b", 3, 4, 3),
        ("Fig.2", "Fig.2b", 2, 3, 3),
        ("Fig.4", "Fig.4g", 17, 18, 2),
        ("Fig.7", "Fig.7d", 22, 23, 4),
        ("Supplementary Fig.1", "Supp. Fig.1b", 1, 2, 3),
        ("Supplementary Fig.4", "Supp. Fig.4d", 93, 94, 3),
        ("Supplementary Fig.9", "Supp. Fig.9b", 1, 2, 2),
    ]

    exact_gap = 0
    near_gap = 0
    total_pairs = 0
    sym_mid_002 = 0
    sym_mid_010 = 0
    sym_total = 0
    fig1_m4_mean = 0

    for sn, plbl, hr, r0, ng in bw_blocks:
        cells = sheets[sn]
        for g in range(ng):
            c = 3 + g * 5
            gaps = []
            for d in range(1, 8):
                vals = [tf(cells[(r0 + d, c + k)]) for k in range(5)]
                gaps.append(round(vals[4] - vals[3], 4))
                m123 = sum(vals[:3]) / 3.0
                mid45 = (vals[3] + vals[4]) / 2.0
                if sn == "Fig.1":
                    if abs(vals[3] - m123) <= 0.015:
                        fig1_m4_mean += 1
                elif sn != "Supplementary Fig.4":
                    sym_total += 1
                    if abs(mid45 - m123) <= 0.025:
                        sym_mid_002 += 1
                    if abs(mid45 - m123) <= 0.105:
                        sym_mid_010 += 1
            mode_g = sorted(gaps, key=lambda x: gaps.count(x))[-1]
            exact_gap += sum(1 for x in gaps if abs(x - mode_g) < 1e-6)
            near_gap += sum(1 for x in gaps if abs(x - mode_g) <= 0.100001)
            total_pairs += 7

    assert total_pairs == 140
    assert exact_gap == 100
    assert near_gap == 132
    assert fig1_m4_mean == 18
    assert sym_total == 98 and sym_mid_002 == 67 and sym_mid_010 == 93
    print(f"M4/M5 constant gap across 20 groups (140 pairs): {exact_gap}/140 exact, {near_gap}/140 within +-0.10")
    print(f"Fig.1b M4 matches mean(M1..M3) within 0.015: {fig1_m4_mean}/21 days (M5 = M4 + 0.80)")
    print(f"Symmetric midpoint |(M4+M5)/2 - mean(M1..M3)| across 14 groups: {sym_mid_002}/98 <= 0.025, {sym_mid_010}/98 <= 0.105")

    def get_grp(sn: str, r0: int, g_idx: int) -> list[list[float]]:
        cells = sheets[sn]
        return [[tf(cells[(r0 + d, 3 + g_idx * 5 + k)]) for d in range(1, 8)] for k in range(5)]

    cross_checks = [
        ("Fig.1b DSS+LiPg -> Fig.7d WT(DSS+Pg)", ("Fig.1", 4, 1), ("Fig.7", 23, 0), [(0, 0), (1, 1), (2, 2)], 16),
        ("Fig.1b DSS+DePg -> Fig.7d KO(DSS+Pg)", ("Fig.1", 4, 2), ("Fig.7", 23, 2), [(0, 1), (1, 2)], 11),
        ("Fig.2b FMT(DSS+PBS) -> Fig.4g DSS+PBS", ("Fig.2", 3, 0), ("Fig.4", 18, 0), [(0, 0), (1, 1), (2, 2)], 18),
        ("Fig.4g DSS+PBS -> Fig.7d WT(DSS+Pg+LA)", ("Fig.4", 18, 0), ("Fig.7", 23, 1), [(0, 0), (1, 1), (2, 2)], 20),
        ("Fig.7d KO(DSS+Pg+LA) -> Supp. Fig.9b ABX(DSS+PBS)", ("Fig.7", 23, 3), ("Supplementary Fig.9", 2, 0), [(0, 0), (1, 1), (2, 2)], 20),
    ]
    for label, a_spec, b_spec, cmap, expected_exact in cross_checks:
        ga = get_grp(*a_spec)
        gb = get_grp(*b_spec)
        exact_non_int = 0
        total_non_int = 0
        for ca, cb in cmap:
            for a, b in zip(ga[ca], gb[cb]):
                if abs(a - round(a)) > 1e-4:
                    total_non_int += 1
                    diff = b - a
                    if abs(diff - round(diff)) < 1e-5:
                        exact_non_int += 1
        assert exact_non_int == total_non_int == expected_exact, (label, exact_non_int, total_non_int)
        print(f"Cross-experiment integer shift {label}: {exact_non_int}/{total_non_int} non-integer cells preserve exact decimals")

    dai_pairs = [
        ("Fig.2c FMT(DSS+PBS) vs Fig.4h DSS+PBS", ("Fig.2", 26, 0), ("Fig.4", 42, 0), 20),
        ("Fig.7e KO(DSS+Pg+LA) vs Supp. Fig.9c ABX(DSS+PBS)", ("Fig.7", 46, 3), ("Supplementary Fig.9", 24, 0), 19),
        ("Fig.1c DSS+LiPg vs Fig.7e WT(DSS+Pg)", ("Fig.1", 27, 1), ("Fig.7", 46, 0), 18),
        ("Fig.2c FMT(DSS+PBS) vs Fig.7e WT(DSS+Pg+LA)", ("Fig.2", 26, 0), ("Fig.7", 46, 1), 18),
        ("Fig.1c DSS+DePg vs Fig.7e KO(DSS+Pg)", ("Fig.1", 27, 2), ("Fig.7", 46, 2), 17),
    ]
    for label, a_spec, b_spec, expected_eq in dai_pairs:
        ga = get_grp(*a_spec)
        gb = get_grp(*b_spec)
        eq = sum(1 for k in range(3) for d in range(7) if ga[k][d] == gb[k][d])
        assert eq == expected_eq, (label, eq)
        print(f"Cross-experiment DAI match {label}: {eq}/21 M1..M3 scores identical")

    summary_checks = [
        ("Fig.1", 4, 16, 3),
        ("Fig.2", 3, 15, 3),
        ("Fig.4", 18, 31, 2),
        ("Fig.7", 23, 36, 4),
        ("Supplementary Fig.1", 2, 14, 3),
        ("Supplementary Fig.4", 94, 106, 3),
        ("Supplementary Fig.9", 2, 14, 2),
    ]
    for sn, r0, sr0, ng in summary_checks:
        cells = sheets[sn]
        for d in range(1, 8):
            for g in range(ng):
                vals = [tf(cells[(r0 + d, 3 + g * 5 + k)]) for k in range(5)]
                mean = sum(vals) / 5.0
                sem = math.sqrt(sum((x - mean) ** 2 for x in vals) / 4.0) / math.sqrt(5.0)
                rep_m = tf(cells[(sr0 + d, 3 + g * 3)])
                rep_s = tf(cells[(sr0 + d, 3 + g * 3 + 1)])
                assert abs(mean - rep_m) < 0.002 and abs(sem - rep_s) < 0.002
    print("All 7 summary Mean/SEM tables match 5-mouse raw columns (including M4 and M5) to within 0.002")


if __name__ == "__main__":
    main()
