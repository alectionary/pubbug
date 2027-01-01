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


def main():
    base = "/Users/donncha/Library/CloudStorage/GoogleDrive-dnncha@gmail.com/My Drive/colab-storage/bunsen-forensics/dec31-neon-swarm/hostile-10-bioinfo-code/downloads"
    moesm3 = sys.argv[1] if len(sys.argv) > 1 else os.path.join(base, "c1_s43016/moesm/43016_2023_814_MOESM3_ESM.xlsx")
    script_p = os.path.join(base, "github/tan0101__Commercial_MGS2023/Scripits/classification_script.py")
    ctrl_p = os.path.join(base, "github/tan0101__Saureus-mSytems-2021/Scripts/classification_kmers.py")

    d_moesm = sha256_file(moesm3)
    assert d_moesm == EXPECTED_MOESM3_SHA256, f"MOESM3 SHA-256 mismatch: {d_moesm}"
    print(f"MOESM3 SHA-256 verified: {d_moesm}")

    if os.path.exists(script_p):
        d_sc = sha256_file(script_p)
        assert d_sc == EXPECTED_SCRIPT_SHA256
        lines = open(script_p, encoding="utf-8").read().splitlines()
        assert "SMOTE(random_state=42)" in lines[203]
        assert "sm.fit_resample(data, target)" in lines[204]
        assert "MinMaxScaler()" in lines[208]
        assert "chi2(data, target)" in lines[211]
        assert "Pipeline([('clf', clf)])" in lines[246]
        print(f"2023 script SHA-256 & pre-CV leakage lines (L204-L247) verified: {d_sc}")

    if os.path.exists(ctrl_p):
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


if __name__ == "__main__":
    main()
