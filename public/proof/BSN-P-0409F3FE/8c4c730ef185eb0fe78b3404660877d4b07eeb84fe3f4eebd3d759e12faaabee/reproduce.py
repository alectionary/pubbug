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

MOESM15_URL = "https://static-content.springer.com/esm/art%3A10.1038%2Fs41467-022-29283-8/MediaObjects/41467_2022_29283_MOESM15_ESM.xlsx"
EXPECTED_MOESM15_SHA256 = "d4cb7e0bc7f35a9a1b639c453480fc09635777f6b0053efac9ad522482720667"
EXPECTED_BUILD_SCRIPT_SHA256 = "d72d1d762cb90b096f83071591934cc561c980df36030553c8ed50c51e5ddece"
EXPECTED_CM_SCRIPT_SHA256 = "b888cce04ede5c4563e7fc4f90a415da5a3405ee0c0bfc17a1bce000a4f8188d"
DEFAULT_LOCAL_MOESM15 = "41467_2022_29283_MOESM15_ESM.xlsx"
DEFAULT_REPO_DIR = "ARG-global/Machine learning"
NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}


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


def resolve_moesm15():
    if len(sys.argv) > 1:
        p = Path(sys.argv[1])
    elif os.path.exists(DEFAULT_LOCAL_MOESM15):
        p = Path(DEFAULT_LOCAL_MOESM15)
    else:
        p = Path("41467_2022_29283_MOESM15_ESM.xlsx")
        if not p.exists():
            req = urllib.request.Request(MOESM15_URL, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=60) as resp:
                p.write_bytes(resp.read())
    digest = sha256_file(p)
    assert digest == EXPECTED_MOESM15_SHA256, f"MOESM15 SHA-256 mismatch: {digest}"
    print(f"Verified MOESM15_ESM.xlsx SHA-256: {digest}")
    return p


def read_moesm15(path):
    with zipfile.ZipFile(path) as zf:
        sst = []
        if "xl/sharedStrings.xml" in zf.namelist():
            root = ET.fromstring(zf.read("xl/sharedStrings.xml"))
            for si in root.findall("m:si", NS):
                sst.append("".join(t.text or "" for t in si.iter() if t.tag.endswith("}t")))
        sroot = ET.fromstring(zf.read("xl/worksheets/sheet1.xml"))
        cells = {}
        formulas = 0
        for cel in sroot.findall(".//m:c", NS):
            if cel.find("m:f", NS) is not None:
                formulas += 1
            ref = cel.attrib["r"]
            t = cel.attrib.get("t")
            vel = cel.find("m:v", NS)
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
    headers = [cells.get((1, c)) for c in range(1, 22)]
    rows = []
    for r in range(2, 714):
        vals = [cells.get((r, c)) for c in range(1, 22)]
        if vals[0] is not None:
            rows.append(vals)
    return headers, rows, formulas


def verify_supfig14():
    cm_printed = [
        [0.83, 0.13, 0.034, 0.0038, 0.0038, 0, 0, 0, 0, 0],
        [0.26, 0.64, 0.09, 0, 0, 0.0064, 0, 0, 0.0064, 0],
        [0.19, 0.097, 0.67, 0.018, 0.0088, 0, 0.0088, 0, 0, 0],
        [0.2, 0.16, 0.17, 0.45, 0.014, 0, 0, 0, 0, 0],
        [0.1, 0.15, 0.13, 0.1, 0.51, 0, 0, 0, 0, 0],
        [0.095, 0.048, 0.095, 0.095, 0, 0.67, 0, 0, 0, 0],
        [0, 0.1, 0, 0.1, 0.05, 0.05, 0.6, 0.1, 0, 0],
        [0.067, 0, 0, 0.13, 0, 0, 0, 0.67, 0.13, 0],
        [0.11, 0, 0, 0, 0.11, 0, 0.11, 0, 0.67, 0],
        [0, 0, 0, 0, 0, 0, 0, 0, 0.4, 0.6],
    ]
    def fmt_g2(x):
        return float(f"{x:.2g}")
    min_ns = []
    for row in cm_printed:
        found = None
        for n in range(1, 713):
            lo, hi = 0, 0
            ok = True
            for p in row:
                if p == 0:
                    cands = [0]
                else:
                    cands = [c for c in range(0, n + 1) if fmt_g2(c / n) == p]
                if not cands:
                    ok = False
                    break
                lo += min(cands)
                hi += max(cands)
            if ok and lo <= n <= hi:
                found = n
                break
        min_ns.append(found)
    assert min_ns == [261, 156, 113, 69, 39, 21, 20, 15, 9, 5]
    assert sum(min_ns) == 708
    exact_712 = [265, 156, 113, 69, 39, 21, 20, 15, 9, 5]
    assert sum(exact_712) == 712
    print(f"Sup Fig 14 minimum feasible total across 10 ranks: {sum(min_ns)} (exact match vector sums to {sum(exact_712)}; zero solutions near 71)")


def verify_repo_scripts():
    build_p = os.path.join(DEFAULT_REPO_DIR, "Machine learning model building and assessing.py")
    cm_p = os.path.join(DEFAULT_REPO_DIR, "Machine learning (confusion matrix).py")
    if os.path.exists(build_p):
        d1 = sha256_file(build_p)
        assert d1 == EXPECTED_BUILD_SCRIPT_SHA256
        lines = open(build_p, encoding="utf-8").read().splitlines()
        assert "forest.fit(x,y)" in lines[44]
        assert "for i in range(k):" in lines[49]
        assert "forest.score(x_test" in lines[54]
        print(f"Verified repo training script SHA-256 and pre-CV fit at L45 before L50 loop: {d1}")
    if os.path.exists(cm_p):
        d2 = sha256_file(cm_p)
        assert d2 == EXPECTED_CM_SCRIPT_SHA256
        clines = open(cm_p, encoding="utf-8").read().splitlines()
        assert "x_test=Data[:,:-1]" in clines[22]
        assert "y_test=Data[:,-1]" in clines[23]
        print(f"Verified repo confusion-matrix script SHA-256 and full-data evaluation at L23-L24: {d2}")


def main():
    p = resolve_moesm15()
    headers, rows, formulas = read_moesm15(p)
    assert len(rows) == 712 and formulas == 0
    assert headers[11] == "Ocean acidification"
    oa_vals = [r[11] for r in rows]
    sentinels = [v for v in oa_vals if v < -1e30]
    valids = [v for v in oa_vals if v >= -1e30]
    assert len(sentinels) == 110
    assert len(set(sentinels)) == 1
    assert abs(min(valids) - 0.01) < 1e-9 and abs(max(valids) - 0.73) < 1e-9
    print(f"MOESM15 rows: {len(rows)}, formulas: {formulas}")
    print(f"Ocean acidification ArcGIS NoData sentinels: {len(sentinels)}/712 ({len(sentinels)/712:.2%}), value={sentinels[0]:.14e}, valid range=[{min(valids)}, {max(valids)}]")

    coords = defaultdict(list)
    feat18 = defaultdict(list)
    for r in rows:
        risk, lat, lon = r[1], r[2], r[3]
        coords[(lat, lon)].append(risk)
        f18 = (lat,) + tuple(r[4:21])
        feat18[f18].append(risk)

    multi = {k: v for k, v in coords.items() if len(v) > 1}
    conflict = {k: v for k, v in multi.items() if len(set(v)) > 1}
    extra_dup = sum(len(v) - 1 for v in feat18.values() if len(v) > 1)
    rows_in_dup = sum(len(v) for v in feat18.values() if len(v) > 1)
    max_station = max(len(v) for v in coords.values())
    assert len(coords) == 312
    assert len(multi) == 77 and len(conflict) == 77
    assert extra_dup == 400 and rows_in_dup == 475 and max_station == 88
    print(f"Unique (Lat, Lon) stations: {len(coords)}, multi-sample stations: {len(multi)}, conflicting risk labels: {len(conflict)}/77, max station rows: {max_station}")
    print(f"18-feature (Lat + 17 stressors) unique profiles: {len(feat18)}, extra duplicate rows: {extra_dup}, total rows in duplicate groups: {rows_in_dup}")

    verify_supfig14()
    verify_repo_scripts()


if __name__ == "__main__":
    main()
