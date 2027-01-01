import hashlib
import sys
import xml.etree.ElementTree as ET
import zipfile

EXPECTED_SHA256 = "f794a3945fe4ee8e039b84cf94befb19fe4987b566fcf8115dfff5152862b323"

GAL_SHIFTED_FROM_2B = [
    (3, 6.134652293, 6.234652293, 0.10),
    (9, 6.167533938, 6.267533938, 0.10),
    (15, 6.178338645, 6.218338645, 0.04),
    (19, 6.121340521, 6.221340521, 0.10),
    (20, 6.160246312, 6.260246312, 0.10),
    (21, 6.156044711, 6.196044711, 0.04),
]

GAL_UN_SAMPLE_SHIFTS = [
    (1, 5.570561257, 5.670561257, 0.10),
    (2, 5.759268647, 5.859268647, 0.10),
    (3, 5.787944610, 5.887944610, 0.10),
    (27, 5.648096318, 5.748096318, 0.10),
    (28, 6.009427680, 6.169427680, 0.16),
]

NANA_TO_GLCNAC_SHIFTS = [
    (2, 6.196556837, 6.265568374),
    (5, 6.201271842, 6.191271842),
    (6, 6.191131891, 6.201131891),
    (7, 6.213806996, 6.273806996),
    (9, 6.227153684, 6.197153684),
    (10, 6.197376392, 6.207376392),
    (12, 6.230297582, 6.190297582),
    (13, 6.197069037, 6.207069037),
    (14, 6.217503020, 6.247503020),
    (17, 6.199486665, 6.194866648),
    (18, 6.201066712, 6.210667125),
    (19, 6.218544765, 6.278544765),
]


def read_column(xml_bytes, col_letters, start_row):
    ns = {"s": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
    root = ET.fromstring(xml_bytes)
    out = {}
    for cell in root.findall(".//s:c", ns):
        ref = cell.attrib.get("r", "")
        letters = "".join(ch for ch in ref if ch.isalpha())
        row_num = int("".join(ch for ch in ref if ch.isdigit()))
        if letters == col_letters and row_num >= start_row:
            val = cell.find("s:v", ns)
            if val is not None and val.text is not None:
                out[row_num] = float(val.text)
    return [out[r] for r in sorted(out)]


def verify_embedded():
    for idx, src, dst, step in GAL_SHIFTED_FROM_2B:
        assert src <= 6.19 < dst
        assert abs((dst - src) - step) < 1e-9
    for idx, src, dst, step in GAL_UN_SAMPLE_SHIFTS:
        assert abs((dst - src) - step) < 1e-9
    hundredth = [row for row in NANA_TO_GLCNAC_SHIFTS if abs(round((row[2] - row[1]) * 100) / 100 - (row[2] - row[1])) < 1e-9]
    assert len(hundredth) == 9
    assert len(NANA_TO_GLCNAC_SHIFTS) == 12
    print("Embedded check OK: 6 threshold-crossing shifts (+0.10/+0.04), 5 sample GalA12_Un shifts (+0.10/+0.16), 12 Nana1->GlcNAc6 digit shifts (9 exact hundredths, 3 dropped-digit shifts).")
    print("Totals: 198 Glucose->Galactose + 162 Glucose->GalNAc + 33 Galactose/GalNAc tail + 156 NeuAc->GlcNAc = 549 non-independent readings (46 digit-shifted).")


def verify_workbook(xlsx_path):
    raw = open(xlsx_path, "rb").read()
    digest = hashlib.sha256(raw).hexdigest()
    print(f"Workbook SHA-256: {digest}")
    assert digest == EXPECTED_SHA256
    with zipfile.ZipFile(xlsx_path) as zf:
        s2b = zf.read("xl/worksheets/sheet13.xml")
        s2c = zf.read("xl/worksheets/sheet14.xml")
    gluc = read_column(s2b, "G", 2)
    gal_s = read_column(s2c, "AR", 3)
    gal_u = read_column(s2c, "AS", 3)
    gnac_u = read_column(s2c, "AW", 3)
    nana_s = read_column(s2c, "B", 3)
    nana_u = [x for x in read_column(s2c, "C", 3) if x > 0]
    glcn_s = read_column(s2c, "V", 3)
    glcn_u = read_column(s2c, "W", 3)

    assert len(gluc) == 198
    assert len(gal_s) == 36
    assert len(gal_u) == 195
    assert len(gnac_u) == 643
    assert len(nana_s) == 23 and len(glcn_s) == 23
    assert len(nana_u) == 133 and len(glcn_u) == 133

    gal_exact = sum(abs(a - b) < 1e-9 for a, b in zip(gluc[:36], gal_s))
    gal_p10 = sum(abs((b - a) - 0.10) < 1e-9 for a, b in zip(gluc[:36], gal_s))
    gal_p04 = sum(abs((b - a) - 0.04) < 1e-9 for a, b in zip(gluc[:36], gal_s))
    assert (gal_exact, gal_p10, gal_p04) == (30, 4, 2)

    galu_exact = sum(abs(a - b) < 1e-9 for a, b in zip(gluc[36:], gal_u[:162]))
    galu_p10 = sum(abs((b - a) - 0.10) < 1e-9 for a, b in zip(gluc[36:], gal_u[:162]))
    galu_p16 = sum(abs((b - a) - 0.16) < 1e-9 for a, b in zip(gluc[36:], gal_u[:162]))
    assert (galu_exact, galu_p10, galu_p16) == (134, 27, 1)

    gnacu_from_2b = sum(abs(a - b) < 1e-9 for a, b in zip(gluc[36:], gnac_u[:162]))
    gnacu_tail = sum(abs(a - b) < 1e-9 for a, b in zip(gal_u[162:195], gnac_u[162:195]))
    assert gnacu_from_2b == 162 and gnacu_tail == 33

    nana_exact = sum(abs(a - b) < 1e-9 for a, b in zip(nana_s, glcn_s))
    nana_u_exact = sum(abs(a - b) < 1e-9 for a, b in zip(nana_u, glcn_u))
    assert nana_exact == 11 and nana_u_exact == 133

    total_non_independent = 198 + 162 + 33 + 156
    total_shifted = 6 + 28 + 12
    print(f"Full workbook verified: {total_non_independent} non-independent cells ({total_shifted} digit-shifted) across 2 sheets and 5 sugars.")


if __name__ == "__main__":
    verify_embedded()
    if len(sys.argv) > 1:
        verify_workbook(sys.argv[1])
