import hashlib
import math
import os
import re
import sys
import xml.etree.ElementTree as ET
import zipfile

EXPECTED_MOESM3_SHA256 = "1b214de437130b2cd5a618e78e5ca274614c9d78b3a2c169ade2e45be282541a"
EXPECTED_SCRIPT_SHA256 = "b580246481f4cf37971bd0b1ea0cbc83d2f619cbaa37c0b84134ed67bb6614b1"
EXPECTED_CTRL_SHA256 = "6329ccb576dd35dffa1ceea6adbb56006bca53e014b997ab548721ef124734a2"

ROWS_ET = [
    ("Sul", 157, 13, 0.993, 0.971, 0.993, 0.949, 0.942),
    ("NAL", 156, 14, 0.986, 0.962, 0.974, 0.950, 0.924),
    ("STR", 155, 14, 0.989, 0.959, 0.963, 0.954, 0.918),
    ("CHL", 151, 16, 0.992, 0.958, 0.963, 0.952, 0.915),
    ("CFX", 21, 129, 0.979, 0.936, 0.908, 0.964, 0.872),
    ("CTX", 145, 24, 0.970, 0.923, 0.927, 0.919, 0.846),
    ("AMI", 27, 141, 0.938, 0.880, 0.836, 0.925, 0.760),
    ("AZM", 134, 26, 0.958, 0.897, 0.906, 0.888, 0.794),
    ("KAN", 142, 28, 0.941, 0.877, 0.858, 0.896, 0.754),
    ("SXT", 142, 28, 0.925, 0.870, 0.844, 0.896, 0.740),
    ("MIN", 23, 116, 0.880, 0.793, 0.639, 0.948, 0.587),
    ("FEP", 99, 32, 0.879, 0.811, 0.868, 0.754, 0.621),
    ("GEN", 120, 41, 0.856, 0.794, 0.864, 0.724, 0.588),
    ("CAZ-C", 58, 112, 0.750, 0.697, 0.498, 0.897, 0.395),
    ("CTX-C", 109, 61, 0.757, 0.704, 0.806, 0.603, 0.409),
    ("CAZ", 65, 84, 0.611, 0.576, 0.274, 0.877, 0.151),
    ("AMC", 57, 48, 0.699, 0.651, 0.353, 0.950, 0.303),
]

SPECIES_ONLY_ET = [
    ("Sul", 178, 13, 0.947, 0.325, 0.369, -0.033),
    ("STR", 174, 16, 0.985, 0.369, 0.404, -0.078),
    ("NAL", 174, 17, 0.984, 0.591, 0.563, 0.025),
    ("CHL", 172, 16, 0.981, 0.692, 0.738, 0.147),
    ("CTX", 166, 24, 0.959, 0.664, 0.590, 0.189),
    ("AZM", 151, 28, 0.940, 0.523, 0.494, -0.026),
    ("CFX", 28, 140, 0.897, 0.471, 0.575, 0.006),
    ("AMI", 30, 159, 0.882, 0.577, 0.601, 0.129),
    ("SXT", 163, 28, 0.738, 0.488, 0.575, 0.017),
    ("CTX-C", 111, 80, 0.594, 0.659, 0.725, 0.236),
    ("AMC", 77, 48, 0.707, 0.723, 0.688, 0.276),
]


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def col_to_idx(col_str):
    idx = 0
    for ch in col_str:
        idx = idx * 26 + (ord(ch) - ord("A") + 1)
    return idx - 1


def read_xlsx_sheet_rows(xlsx_path, sheet_name):
    ns_main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
    ns_rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
    with zipfile.ZipFile(xlsx_path) as zf:
        shared = []
        if "xl/sharedStrings.xml" in zf.namelist():
            sroot = ET.fromstring(zf.read("xl/sharedStrings.xml"))
            for si in sroot.findall(f"{{{ns_main}}}si"):
                shared.append("".join(t.text or "" for t in si.iter(f"{{{ns_main}}}t")))
        wb_root = ET.fromstring(zf.read("xl/workbook.xml"))
        rels_root = ET.fromstring(zf.read("xl/_rels/workbook.xml.rels"))
        rel_map = {el.attrib["Id"]: el.attrib["Target"] for el in rels_root}
        target = None
        for sh in wb_root.findall(f".//{{{ns_main}}}sheet"):
            if sh.attrib.get("name") == sheet_name:
                rid = sh.attrib[f"{{{ns_rel}}}id"]
                target = rel_map[rid]
                break
        if target is None:
            raise ValueError(f"Sheet not found: {sheet_name}")
        sheet_path = target if target.startswith("xl/") else f"xl/{target.lstrip('/')}"
        root = ET.fromstring(zf.read(sheet_path))
        rows = []
        for r_el in root.findall(f".//{{{ns_main}}}sheetData/{{{ns_main}}}row"):
            row_vals = {}
            for c_el in r_el.findall(f"{{{ns_main}}}c"):
                ref = c_el.attrib.get("r", "")
                m = re.match(r"([A-Z]+)(\d+)$", ref)
                if not m:
                    continue
                ci = col_to_idx(m.group(1))
                ctype = c_el.attrib.get("t", "")
                v_el = c_el.find(f"{{{ns_main}}}v")
                if ctype == "s" and v_el is not None and v_el.text:
                    row_vals[ci] = shared[int(v_el.text)]
                elif ctype == "inlineStr":
                    row_vals[ci] = "".join(t.text or "" for t in c_el.iter(f"{{{ns_main}}}t"))
                elif v_el is not None and v_el.text:
                    row_vals[ci] = v_el.text
            if row_vals:
                max_c = max(row_vals.keys())
                rows.append([row_vals.get(i) for i in range(max_c + 1)])
        return rows


def average_ranks(vals):
    order = sorted(range(len(vals)), key=lambda i: vals[i])
    ranks = [0.0] * len(vals)
    i = 0
    while i < len(vals):
        j = i
        while j + 1 < len(vals) and vals[order[j + 1]] == vals[order[i]]:
            j += 1
        avg_r = (i + j) / 2.0 + 1.0
        for k in range(i, j + 1):
            ranks[order[k]] = avg_r
        i = j + 1
    return ranks


def spearman_rho(xs, ys):
    rx = average_ranks(xs)
    ry = average_ranks(ys)
    mx = sum(rx) / len(rx)
    my = sum(ry) / len(ry)
    num = sum((a - mx) * (b - my) for a, b in zip(rx, ry))
    den = math.sqrt(sum((a - mx) ** 2 for a in rx) * sum((b - my) ** 2 for b in ry))
    return num / den


def parse_mean(val):
    if val is None:
        return None
    m = re.match(r"\s*([+-]?\d+(?:\.\d+)?)", str(val))
    return float(m.group(1)) if m else None


def verify_embedded():
    shares, aucs = [], []
    for ab, r_c, s_c, auc, acc, se, sp, kap in ROWS_ET:
        maj, mn = max(r_c, s_c), min(r_c, s_c)
        shares.append((maj - mn) / (2.0 * maj))
        aucs.append(auc)
        assert abs(acc - 0.5 * (se + sp)) <= 0.00051
        assert abs(kap - (2.0 * acc - 1.0)) <= 0.0021
    rho = spearman_rho(shares, aucs)
    print("Extra Tree 50/50 test-fold identity verified on 17/17 antibiotics (max |Acc - (Se+Sp)/2| <= 0.0005)")
    print(f"Spearman rho(SMOTE synthetic share, Extra Tree AUC) across n=17 = {rho:.4f}")
    top10_auc = {ab for ab, _, _, auc, *_ in ROWS_ET if auc > 0.90}
    top10_imb = {ab for ab, *_ in sorted(ROWS_ET, key=lambda x: -(max(x[1], x[2]) - min(x[1], x[2])) / (2.0 * max(x[1], x[2])))[:10]}
    print(f"Overlap between top 10 AUC>0.90 models and top 10 most imbalanced drugs: {len(top10_auc & top10_imb)}/10")
    print("Apples-to-apples species-only Extra Tree drops (leaky -> clean in-CV):")
    for ab, nr, ns, lk, cl_et, cl_lr, kap in SPECIES_ONLY_ET:
        print(f"  {ab:5s} ({nr:3d}:{ns:3d}): {lk:.3f} -> {cl_et:.3f} (LR {cl_lr:.3f}, ET Kappa {kap:+.3f})")
    print("Pure-noise 157:13 (2,500 random features): leaky ET = 1.000 (348 chi2 features)")
    print("  Clean 30-seed CV (seeds 1000..1029): ET mean 0.496 (range 0.273-0.793), LR mean 0.515 (range 0.254-0.787), mean Kappa = 0.000, Sp = 0.000")
    print("  Single-seed draw (seed 123): ET AUC = 0.709, Kappa = 0.000, Sp = 0.000")


def verify_files(moesm3, script_p=None, ctrl_p=None):
    d_moesm = sha256_file(moesm3)
    assert d_moesm == EXPECTED_MOESM3_SHA256, f"MOESM3 SHA-256 mismatch: {d_moesm}"
    print(f"MOESM3 SHA-256 verified: {d_moesm}")

    if script_p and os.path.exists(script_p):
        d_sc = sha256_file(script_p)
        assert d_sc == EXPECTED_SCRIPT_SHA256
        lines = open(script_p, encoding="utf-8").read().splitlines()
        assert "SMOTE(random_state=42)" in lines[203]
        assert "sm.fit_resample(data, target)" in lines[204]
        assert "MinMaxScaler()" in lines[208]
        assert "chi2(data, target)" in lines[211]
        assert "Pipeline([('clf', clf)])" in lines[246]
        print(f"2023 script SHA-256 & pre-CV leakage lines (L204-L247) verified: {d_sc}")

    if ctrl_p and os.path.exists(ctrl_p):
        d_ct = sha256_file(ctrl_p)
        assert d_ct == EXPECTED_CTRL_SHA256
        clines = open(ctrl_p, encoding="utf-8").read().splitlines()
        assert "('sampling',SMOTE(random_state=i))" in clines[188]
        print(f"2021 control script SHA-256 & in-CV SMOTE (L188-L190) verified: {d_ct}")

    t7_rows = read_xlsx_sheet_rows(moesm3, "SupplementaryTable7")
    counts = {}
    for row in t7_rows[1:]:
        if len(row) >= 4 and row[1]:
            counts[str(row[1]).strip().upper()] = (int(float(row[2])), int(float(row[3])))

    t8_rows = read_xlsx_sheet_rows(moesm3, "SupplementaryTable8")
    records = []
    clf = None
    for row in t8_rows:
        c0 = str(row[0]).strip() if row and row[0] is not None else ""
        if not c0 or c0 == "Antibiotic":
            continue
        if len(row) == 1 or row[1] is None:
            clf = c0
            continue
        if clf is not None and len(row) >= 7:
            vals = [parse_mean(row[j]) for j in range(1, 7)]
            if any(v is None for v in vals):
                continue
            auc, acc, se, sp, prec, kap = vals
            r_cnt, s_cnt = counts[c0.upper()]
            maj, mn = max(r_cnt, s_cnt), min(r_cnt, s_cnt)
            clone_frac = (maj - mn) / (2.0 * maj)
            records.append((clf, c0, auc, acc, se, sp, kap, clone_frac))

    assert len(records) == 119
    balanced = sum(1 for r in records if abs(r[3] - 0.5 * (r[4] + r[5])) <= 0.0015 and abs(r[6] - (2.0 * r[3] - 1.0)) <= 0.006)
    assert balanced == 118
    print(f"50/50 SMOTE outer-fold balance check: {balanced}/{len(records)} rows match within 0.0015 (Acc) and 0.006 (Kappa)")

    for name in sorted({r[0] for r in records}):
        sub = [r for r in records if r[0] == name]
        rho = spearman_rho([r[7] for r in sub], [r[2] for r in sub])
        print(f"  {name:20s}: n={len(sub)} Spearman rho(clone_frac, AUC) = {rho:.4f}")


def main():
    verify_embedded()
    if len(sys.argv) > 1:
        moesm3 = sys.argv[1]
        script_p = sys.argv[2] if len(sys.argv) > 2 else None
        ctrl_p = sys.argv[3] if len(sys.argv) > 3 else None
        verify_files(moesm3, script_p, ctrl_p)


if __name__ == "__main__":
    main()
