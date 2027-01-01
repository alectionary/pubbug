import hashlib
import math
import os
import re
import sys
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from collections import defaultdict
from pathlib import Path

SDVAL_URL = "https://df6sxcketz7bb.cloudfront.net/manuscripts/164000/164968/jci.insight.164968.sdval.xlsx"
EXPECTED_SHA256 = "524c41091cd36f7103f47cdfac3442a3886fc019f7b445f51c47d526a6383f89"
DEFAULT_LOCAL = "jci.insight.164968.sdval.xlsx"
NS = {
    "m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
    "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
}


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def col_row(ref):
    m = re.match(r"([A-Z]+)(\d+)$", ref)
    c = 0
    for ch in m.group(1):
        c = c * 26 + (ord(ch) - 64)
    return c, int(m.group(2))


def resolve_workbook():
    if len(sys.argv) > 1:
        p = Path(sys.argv[1])
    elif os.path.exists(DEFAULT_LOCAL):
        p = Path(DEFAULT_LOCAL)
    else:
        p = Path("jci.insight.164968.sdval.xlsx")
        if not p.exists():
            req = urllib.request.Request(SDVAL_URL, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=60) as resp:
                p.write_bytes(resp.read())
    digest = sha256_file(p)
    assert digest == EXPECTED_SHA256, f"Workbook SHA-256 mismatch: {digest}"
    print(f"Verified jci.insight.164968.sdval.xlsx SHA-256: {digest}")
    return p


def load_workbook(path):
    sheets = {}
    with zipfile.ZipFile(path) as zf:
        sst = []
        if "xl/sharedStrings.xml" in zf.namelist():
            root = ET.fromstring(zf.read("xl/sharedStrings.xml"))
            for si in root.findall("m:si", NS):
                sst.append("".join(t.text or "" for t in si.iter() if t.tag.endswith("}t")))
        wb = ET.fromstring(zf.read("xl/workbook.xml"))
        rels = ET.fromstring(zf.read("xl/_rels/workbook.xml.rels"))
        rmap = {el.attrib["Id"]: el.attrib["Target"] for el in rels}
        for sh in wb.findall(".//m:sheet", NS):
            name = sh.attrib["name"]
            rid = sh.attrib["{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"]
            tgt = rmap[rid].lstrip("/")
            if not tgt.startswith("xl/"):
                tgt = "xl/" + tgt
            sroot = ET.fromstring(zf.read(tgt))
            cells = {}
            formulas = {}
            shared_parents = {}
            for cel in sroot.findall(".//m:c", NS):
                ref = cel.attrib["r"]
                t = cel.attrib.get("t")
                vel = cel.find("m:v", NS)
                fel = cel.find("m:f", NS)
                val = None
                if t == "s" and vel is not None:
                    val = sst[int(vel.text)]
                elif vel is not None and vel.text is not None:
                    try:
                        val = float(vel.text)
                    except ValueError:
                        val = vel.text
                c, r = col_row(ref)
                if val is not None:
                    cells[(r, c)] = val
                if fel is not None:
                    si_attr = fel.attrib.get("si")
                    ft = fel.text or ""
                    if si_attr is not None and ft:
                        shared_parents[si_attr] = ft
                    elif si_attr is not None and not ft:
                        ft = shared_parents.get(si_attr, "")
                    formulas[(r, c)] = ft
            sheets[name] = (cells, formulas)
    return sheets


def is_int_diff(a, b, tol=1e-4):
    return abs((b - a) - round(b - a)) < tol


def student_t_two_tailed_p(t_val, df):
    x = abs(t_val)
    steps = 20000
    upper = 20.0
    if x >= upper:
        return 0.0
    h = (upper - x) / steps
    coeff = math.lgamma((df + 1) / 2.0) - math.lgamma(df / 2.0) - 0.5 * math.log(df * math.pi)
    def pdf(u):
        return math.exp(coeff - ((df + 1) / 2.0) * math.log(1.0 + (u * u) / df))
    total = pdf(x) + pdf(upper)
    for i in range(1, steps):
        total += (4.0 if i % 2 == 1 else 2.0) * pdf(x + i * h)
    tail = total * h / 3.0
    return 2.0 * tail


def main():
    p = resolve_workbook()
    sheets = load_workbook(p)
    assert len(sheets) == 15
    total_formulas = sum(len(fms) for _, fms in sheets.values())
    non_summary = [
        (sn, rc, ft)
        for sn, (_, fms) in sheets.items()
        for rc, ft in fms.items()
        if not re.match(r"^(AVERAGE|STDEVP?)\(", ft.strip(), re.I)
    ]
    assert total_formulas == 720 and len(non_summary) == 0
    print(f"Workbook sheets: {len(sheets)}, formulas: {total_formulas} (all AVERAGE/STDEVP, 0 non-summary)")

    c6, _ = sheets["Fig6"]
    cs6, _ = sheets["FigS6"]
    t6 = {round(c6[(r, 2)], 2): r for r in range(29, 500) if (r, 2) in c6 and isinstance(c6[(r, 2)], float)}
    ts6 = {round(cs6[(r, 2)], 2): r for r in range(3, 500) if (r, 2) in cs6 and isinstance(cs6[(r, 2)], float)}
    common_t = sorted(set(t6) & set(ts6))
    assert len(common_t) == 439
    spr_pairs = [
        ("12.5 nM SA vs 50 nM a-KG", 3, 5, 259, 297),
        ("25 nM SA vs 100 nM a-KG", 4, 6, 438, 439),
        ("50 nM SA vs 200 nM a-KG", 5, 7, 260, 439),
        ("100 nM SA vs 400 nM a-KG", 6, 8, 259, 439),
    ]
    tot_id, tot_int = 0, 0
    for label, col1, col2, exp_id, exp_int in spr_pairs:
        nid = sum(1 for t in common_t if abs(cs6[(ts6[t], col2)] - c6[(t6[t], col1)]) < 1e-5)
        nint = sum(1 for t in common_t if is_int_diff(c6[(t6[t], col1)], cs6[(ts6[t], col2)]))
        assert nid == exp_id and nint == exp_int
        tot_id += nid
        tot_int += nint
        print(f"  SPR {label}: identical={nid}/439, exact-int={nint}/439")
    assert tot_id == 1216 and tot_int == 1614
    ctrl1 = sum(1 for t in common_t if is_int_diff(c6[(t6[t], 7)], cs6[(ts6[t], 3)]))
    ctrl2 = sum(1 for t in common_t if is_int_diff(c6[(t6[t], 8)], cs6[(ts6[t], 4)]))
    assert ctrl1 == 1 and ctrl2 == 0
    print(f"SPR total across 4 pairs (1756 pts): identical={tot_id}, exact-int={tot_int}; unshifted controls: {ctrl1}/439 and {ctrl2}/439")

    def get_gc(sn, r1, c0):
        cells, _ = sheets[sn]
        return [cells[(r, c)] for r in range(r1, r1 + 4) for c in range(c0, c0 + 3)]

    gc_checks = [
        ("Fig2C Par-N vs Par-H", get_gc("Fig2", 14, 3), get_gc("Fig2", 14, 6), 12),
        ("Fig2C KO-N vs KO-H", get_gc("Fig2", 14, 9), get_gc("Fig2", 14, 12), 11),
        ("Fig2E OE-N vs OE-H", get_gc("Fig2", 22, 9), get_gc("Fig2", 22, 12), 12),
        ("FigS2B Vec-N vs Vec-H", get_gc("FigS2", 11, 3), get_gc("FigS2", 11, 6), 12),
        ("FigS2C Par-N vs Par-H", get_gc("FigS2", 19, 3), get_gc("FigS2", 19, 6), 12),
        ("Fig3F Par vs Fig3J Par+siNC", get_gc("Fig3", 17, 3), get_gc("Fig3", 35, 3), 12),
        ("Fig2C KO-N vs FigS3B KO", get_gc("Fig2", 14, 9), get_gc("FigS3", 11, 6), 12),
        ("Fig3J KO+siHIF1a-1 vs FigS4A KO+siHIF1a-1", get_gc("Fig3", 35, 15), get_gc("FigS4", 5, 15), 12),
    ]
    for label, a, b, exp_n in gc_checks:
        cnt = sum(1 for x, y in zip(a, b) if is_int_diff(x, y))
        assert cnt == exp_n
        print(f"  Growth curve {label}: {cnt}/12 exact-int")

    zero_sem_temps = []
    for r in range(16, 26):
        t_deg = c6[(r, 2)]
        vals = [c6[(r, c)] for c in (3, 4, 5)]
        if len(set(vals)) == 1:
            zero_sem_temps.append(int(t_deg))
    assert zero_sem_temps == [37, 41, 47, 50]
    assert is_int_diff(c6[(4, 3)], c6[(17, 3)]) and round(c6[(17, 3)] - c6[(4, 3)]) == 5
    assert is_int_diff(c6[(6, 4)], c6[(19, 3)]) and round(c6[(19, 3)] - c6[(6, 4)]) == 3
    assert is_int_diff(c6[(7, 3)], c6[(20, 3)]) and round(c6[(20, 3)] - c6[(7, 3)]) == -1
    print(f"Fig 6D CETSA Huh7 DMSO zero-SEM temperatures: {zero_sem_temps} C; HepG2-to-Huh7 exact-int shifts verified")

    c8, _ = sheets["Fig8"]
    xs = [c8[(3, c)] for c in range(3, 39)]
    ys = [c8[(4, c)] for c in range(3, 39)]
    n = len(xs)
    assert n == 36
    mx = sum(xs) / n
    my = sum(ys) / n
    r_val = sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / math.sqrt(
        sum((x - mx) ** 2 for x in xs) * sum((y - my) ** 2 for y in ys)
    )
    t_exact = r_val * math.sqrt((n - 2) / (1.0 - r_val * r_val))
    p_exact = student_t_two_tailed_p(t_exact, n - 2)
    t_printed = -0.25 * math.sqrt(34.0 / (1.0 - 0.0625))
    p_printed = student_t_two_tailed_p(t_printed, 34)
    assert abs(r_val - (-0.255448)) < 1e-5
    assert abs(p_exact - 0.132666) < 1e-4
    assert abs(p_printed - 0.141419) < 1e-4
    print(f"Fig 8B (n={n}): exact r={r_val:.4f}, t={t_exact:.4f}, two-tailed p={p_exact:.4f}; printed r=-0.25 gives p={p_printed:.4f} (contradicts p < 0.05)")

    shifted_idx = [(24, 6.0), (26, 6.0), (27, 3.7), (28, 5.0), (29, 2.8)]
    for idx, exp_d in shifted_idx:
        d = ys[idx] - xs[idx]
        assert abs(d - exp_d) < 1e-8
    print("Fig 8B patients 31, 33, 34, 35, 36 exact paired shifts (+6, +6, +3.7, +5, +2.8) verified")

    n_8d = [c8[(r, 2)] for r in range(8, 48)]
    t_8d = [c8[(r, 3)] for r in range(8, 48)]
    int_8d = sum(1 for a, b in zip(n_8d, t_8d) if is_int_diff(a, b))
    assert len(n_8d) == 40 and int_8d == 0
    for clean_sn in ("Fig1", "Fig4", "Fig5", "FigS1", "FigS5", "FigS7"):
        cells, fms = sheets[clean_sn]
        fracs = defaultdict(int)
        for (r, c), v in cells.items():
            if (r, c) in fms or not isinstance(v, float):
                continue
            s = f"{v:.10f}".rstrip("0")
            if "." in s and len(s.split(".")[1]) >= 4:
                fracs[round(v % 1.0, 5)] += 1
        assert all(cnt == 1 for cnt in fracs.values()), f"Unexpected repeat in {clean_sn}"
    print("Clean controls verified: Fig8D (0/40 exact-int) and Fig1, Fig4, Fig5, FigS1, FigS5, FigS7 (0 shared 4-dec tails)")


if __name__ == "__main__":
    main()
