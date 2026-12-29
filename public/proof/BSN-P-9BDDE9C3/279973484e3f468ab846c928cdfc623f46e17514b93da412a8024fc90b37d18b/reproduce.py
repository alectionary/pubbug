import hashlib
import math
import statistics
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

URL = "https://pmc-oa-opendata.s3.amazonaws.com/PMC9325692.1/41467_2022_32050_MOESM5_ESM.xlsx"
FILE = Path("41467_2022_32050_MOESM5_ESM.xlsx")
EXPECTED_SHA256 = "a9af1c5d6c7ec55109757cca63cbc70f07c3cef2e83465cec2a70cf5358a889f"
NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
REL_NS = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"


def col_to_idx(col):
    n = 0
    for ch in col:
        n = n * 26 + (ord(ch) - 64)
    return n


def split_ref(ref):
    i = 0
    while i < len(ref) and ref[i].isalpha():
        i += 1
    return int(ref[i:]), col_to_idx(ref[:i])


def load_workbook_sheets(path, names):
    with zipfile.ZipFile(path) as zf:
        shared = []
        if "xl/sharedStrings.xml" in zf.namelist():
            root = ET.fromstring(zf.read("xl/sharedStrings.xml"))
            for si in root.findall(f"{NS}si"):
                shared.append("".join(t.text or "" for t in si.iter(f"{NS}t")))
        rels = {}
        rel_root = ET.fromstring(zf.read("xl/_rels/workbook.xml.rels"))
        for rel in rel_root:
            rels[rel.attrib["Id"]] = rel.attrib["Target"]
        wb_root = ET.fromstring(zf.read("xl/workbook.xml"))
        sheet_paths = {}
        for sh in wb_root.findall(f".//{NS}sheet"):
            name = sh.attrib["name"]
            if name in names:
                target = rels[sh.attrib[f"{REL_NS}id"]].lstrip("/")
                sheet_paths[name] = target if target.startswith("xl/") else f"xl/{target}"
        out = {}
        formulas = {}
        for name, spath in sheet_paths.items():
            grid = {}
            fcount = 0
            sroot = ET.fromstring(zf.read(spath))
            for c in sroot.findall(f".//{NS}c"):
                ref = c.attrib.get("r")
                if not ref:
                    continue
                if c.find(f"{NS}f") is not None:
                    fcount += 1
                v = c.find(f"{NS}v")
                if v is None or v.text is None:
                    continue
                t = c.attrib.get("t")
                val = shared[int(v.text)] if t == "s" else (v.text if t == "str" else float(v.text))
                grid[split_ref(ref)] = val
            out[name] = grid
            formulas[name] = fcount
        return out, formulas


def betai(x, a, b):
    steps = 40000
    coef = math.gamma(a) * math.gamma(b) / math.gamma(a + b)
    h = x / steps
    f = lambda u: (u ** (a - 1)) * ((1 - u) ** (b - 1))
    s = 0.5 * (f(1e-12) + f(x)) + sum(f(k * h) for k in range(1, steps))
    return s * h / coef


def ttest_eq(a, b):
    n1, n2 = len(a), len(b)
    v1, v2 = statistics.variance(a), statistics.variance(b)
    sp = math.sqrt(((n1 - 1) * v1 + (n2 - 1) * v2) / (n1 + n2 - 2))
    t = (statistics.mean(a) - statistics.mean(b)) / (sp * math.sqrt(1 / n1 + 1 / n2))
    df = n1 + n2 - 2
    return t, df, betai(df / (df + t * t), df / 2, 0.5)


def ttest_welch(a, b):
    n1, n2 = len(a), len(b)
    v1, v2 = statistics.variance(a), statistics.variance(b)
    se = math.sqrt(v1 / n1 + v2 / n2)
    t = (statistics.mean(a) - statistics.mean(b)) / se
    df = (v1 / n1 + v2 / n2) ** 2 / ((v1 / n1) ** 2 / (n1 - 1) + (v2 / n2) ** 2 / (n2 - 1))
    return t, df, betai(df / (df + t * t), df / 2, 0.5)


def main():
    if not FILE.exists():
        urllib.request.urlretrieve(URL, FILE)
    digest = hashlib.sha256(FILE.read_bytes()).hexdigest()
    print(f"SHA-256: {digest}")
    assert digest == EXPECTED_SHA256
    sheets, formulas = load_workbook_sheets(FILE, {"Fig. 4f", "Fig. 4g", "Fig. 6b", "Fig. 6c", "Fig. 6g", "Fig. 6i"})
    for s in ("Fig. 4f", "Fig. 6b", "Fig. 6g", "Fig. 6i"):
        assert formulas[s] == 0
    g4f, g6b, g6g = sheets["Fig. 4f"], sheets["Fig. 6b"], sheets["Fig. 6g"]
    mapping = [
        (2, g4f, 2), (3, g6g, 5), (4, g4f, 4), (5, g6g, 6), (6, g4f, 6),
        (7, g4f, 7), (8, g4f, 8), (9, g4f, 9), (10, g6g, 10), (11, g6g, 11),
        (12, g4f, 12), (13, g4f, 13), (14, g4f, 14), (15, g4f, 15), (16, g4f, 16),
        (17, g6g, 17), (18, g6g, 18), (19, g6g, 19), (20, g6g, 20), (21, g6g, 21),
    ]
    exact = 0
    shifts = []
    for c6b, src, csrc in mapping:
        for r in range(3, 17):
            diff = round(g6b[(r, c6b)] - src[(r, csrc)], 6)
            if abs(diff) < 1e-9:
                exact += 1
            else:
                shifts.append((r, c6b, diff))
    print(f"Exact matches across 280 Fig. 6b cells: {exact}/280; differing cells: {len(shifts)}")
    assert exact == 271 and len(shifts) == 9
    ctrl_shifts = [d for _, c, d in shifts if c < 17]
    trt_shifts = [d for _, c, d in shifts if c >= 17]
    print("Control/comparator shifts:", ctrl_shifts)
    print("Treatment shifts:", trt_shifts)
    assert sorted(ctrl_shifts) == [30.0, 50.0, 100.0, 200.0]
    assert sorted(trt_shifts) == [-200.0, -90.0, -50.0, -50.0, -20.0]
    sd_raw = statistics.stdev([g4f[(16, c)] for c in range(12, 17)])
    sd_pub = statistics.stdev([g6b[(16, c)] for c in range(12, 17)])
    print(f"PGD7 Day 27 SD: {sd_raw:.2f} -> {sd_pub:.2f} mm3 ({(sd_pub - sd_raw) / sd_raw * 100:.1f}%)")
    assert abs(sd_raw - 44.95) < 0.02 and abs(sd_pub - 16.96) < 0.02
    pgd_6b = [statistics.mean([g6b[(r, c)] for c in range(12, 17)]) for r in range(3, 17)]
    ped_6b = [statistics.mean([g6b[(r, c)] for c in range(17, 22)]) for r in range(3, 17)]
    pgd_raw = [statistics.mean([g4f[(r, c)] for c in range(12, 17)]) for r in range(3, 17)]
    ped_raw = [statistics.mean([g6g[(r, c)] for c in range(17, 22)]) for r in range(3, 17)]
    t_pub, df_pub, p_pub = ttest_eq(pgd_6b, ped_6b)
    t_raw, df_raw, p_raw = ttest_eq(pgd_raw, ped_raw)
    print(f"14-mean t-test published Fig. 6b: t={t_pub:.4f}, df={df_pub}, P={p_pub:.6f}")
    print(f"14-mean t-test unshifted 4f/6g:   t={t_raw:.4f}, df={df_raw}, P={p_raw:.6f}")
    assert abs(p_pub - 0.049203) < 1e-4 and abs(p_raw - 0.068596) < 1e-4
    _, _, p_d27_eq = ttest_eq([g4f[(16, c)] for c in range(12, 17)], [g6g[(16, c)] for c in range(17, 22)])
    _, _, p_d27_w = ttest_welch([g4f[(16, c)] for c in range(12, 17)], [g6g[(16, c)] for c in range(17, 22)])
    print(f"Day 27 raw endpoint t-test: equal-var P={p_d27_eq:.4f}, Welch P={p_d27_w:.4f}")
    assert abs(p_d27_eq - 0.0211) < 5e-4 and abs(p_d27_w - 0.0378) < 5e-4
    surv_4g = [int(sheets["Fig. 4g"][(r, 1)]) for r in range(3, 25) if sheets["Fig. 4g"].get((r, 4)) == 1.0]
    surv_6c = [int(sheets["Fig. 6c"][(r, 1)]) for r in range(3, 25) if sheets["Fig. 6c"].get((r, 4)) == 1.0]
    print("PGD7 survival days (4g vs 6c):", surv_4g, surv_6c)
    assert surv_4g == surv_6c == [37, 39, 39, 41, 41]
    print("ALL CHECKS PASSED")


if __name__ == "__main__":
    main()
