import hashlib
import io
import math
import os
import re
import sys
import urllib.request
import xml.etree.ElementTree as ET
import zipfile

NS = {
    "m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
    "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
}

FILE_NAME = "41467_2025_60596_MOESM22_ESM.xlsx"
URL = "https://static-content.springer.com/esm/art%3A10.1038%2Fs41467-025-60596-6/MediaObjects/41467_2025_60596_MOESM22_ESM.xlsx"
EXPECTED_SHA256 = "cae79e1988e5009054576f36a3d782b344df49656e5a4eecdd972c303fbaa992"


def load_bytes(local_arg):
    if local_arg:
        candidates = [local_arg]
        if os.path.isdir(local_arg):
            candidates = [os.path.join(local_arg, FILE_NAME)]
        for path in candidates:
            if os.path.isfile(path):
                data = open(path, "rb").read()
                actual = hashlib.sha256(data).hexdigest()
                assert actual == EXPECTED_SHA256, f"SHA mismatch: {actual}"
                return data
    req = urllib.request.Request(URL, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=45) as resp:
        data = resp.read()
    actual = hashlib.sha256(data).hexdigest()
    assert actual == EXPECTED_SHA256, f"SHA mismatch: {actual}"
    return data


def col_row(ref):
    m = re.match(r"([A-Z]+)(\d+)", ref)
    c = 0
    for ch in m.group(1):
        c = c * 26 + (ord(ch) - 64)
    return c, int(m.group(2))


def parse_xlsx(data):
    sheets = {}
    formulas = {}
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        sst = []
        if "xl/sharedStrings.xml" in z.namelist():
            root = ET.fromstring(z.read("xl/sharedStrings.xml"))
            for si in root.findall("m:si", NS):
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
            sroot = ET.fromstring(z.read(tgt))
            cells = {}
            fcells = {}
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
                    fcells[(r, c)] = fel.text or ""
            sheets[name] = cells
            formulas[name] = fcells
    return sheets, formulas


def pearson(xs, ys):
    n = len(xs)
    mx = sum(xs) / n
    my = sum(ys) / n
    num = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
    dx = math.sqrt(sum((x - mx) ** 2 for x in xs))
    dy = math.sqrt(sum((y - my) ** 2 for y in ys))
    return num / (dx * dy)


def ranks(xs):
    order = sorted(range(len(xs)), key=lambda i: xs[i])
    out = [0.0] * len(xs)
    i = 0
    while i < len(xs):
        j = i
        while j + 1 < len(xs) and xs[order[j + 1]] == xs[order[i]]:
            j += 1
        avg_r = (i + j) / 2.0 + 1.0
        for k in range(i, j + 1):
            out[order[k]] = avg_r
        i = j + 1
    return out


def spearman(xs, ys):
    return pearson(ranks(xs), ranks(ys))


def welch_t_df(xs, ys):
    nx, ny = len(xs), len(ys)
    mx, my = sum(xs) / nx, sum(ys) / ny
    vx = sum((x - mx) ** 2 for x in xs) / (nx - 1)
    vy = sum((y - my) ** 2 for y in ys) / (ny - 1)
    se2 = vx / nx + vy / ny
    t_val = (mx - my) / math.sqrt(se2)
    df = (se2 ** 2) / (((vx / nx) ** 2) / (nx - 1) + ((vy / ny) ** 2) / (ny - 1))
    return t_val, df


def dp_count(v):
    s = f"{v:.10f}".rstrip("0")
    return len(s.split(".")[1]) if "." in s else 0


def main():
    local_arg = sys.argv[1] if len(sys.argv) > 1 else None
    data = load_bytes(local_arg)
    print(f"Verified SHA-256: {FILE_NAME} = {EXPECTED_SHA256}")
    sheets, formulas = parse_xlsx(data)
    total_formulas = sum(len(v) for v in formulas.values())
    s8 = sheets["Fig. 8c"]

    cols = {}
    for c in range(1, 25):
        hdr = s8.get((2, c))
        if isinstance(hdr, str) and hdr.strip():
            vals = [s8[(r, c)] for r in range(3, 350) if (r, c) in s8 and isinstance(s8[(r, c)], float)]
            if vals:
                cols[hdr.strip()] = vals

    affected_names = ["M2_DB", "M3_OAR", "M4_OAR", "M1_DB", "M3_DB", "M4_DB"]
    total_affected = sum(len(cols[k]) for k in affected_names)
    print(f"Total XML formulas across 27 sheets: {total_formulas}")
    print(f"Total cells across 6 locked Fig. 8c drug columns: {total_affected}")

    pairs = [
        ("M2_low DB", "M2_DB"),
        ("M3_DMSO", "M3_OAR"),
        ("M4_DMSO", "M4_OAR"),
        ("M1_low DB", "M1_DB"),
        ("M3_low DB", "M3_DB"),
        ("M4_low DB", "M4_DB"),
        ("M1_DMSO", "M1_OAR"),
        ("M2_DMSO", "M2_OAR"),
        ("M1_DMSO", "M1_LY"),
        ("M2_DMSO", "M2_LY"),
        ("M3_DMSO", "M3_LY"),
        ("M4_DMSO", "M4_LY"),
    ]
    corrs = {}
    for a, b in pairs:
        va, vb = cols[a], cols[b]
        n = min(len(va), len(vb))
        r = pearson(va[:n], vb[:n])
        rho = spearman(va[:n], vb[:n])
        corrs[(a, b)] = (n, r, rho)
        print(f"  {a} ({len(va)}) vs {b} ({len(vb)}): n={n}, Pearson r={r:.8f}, Spearman rho={rho:.8f}")

    xa, xb = cols["M2_low DB"], cols["M2_DB"]
    k = sum(x * y for x, y in zip(xa, xb)) / sum(x * x for x in xa)
    max_err = max(abs(y - k * x) for x, y in zip(xa, xb))
    exact_4dp = sum(1 for x, y in zip(xa, xb) if abs(y - round(k * x, 4)) < 1e-9)
    inv = sum(1 for i in range(len(xa) - 1) if (xa[i + 1] - xa[i]) * (xb[i + 1] - xb[i]) < 0)
    print(f"M2_DB scalar fit: k={k:.6f}, max|b-k*a|={max_err:.6f}, exact 4dp={exact_4dp}/188, adjacent rank inversions={inv}/187")

    m4_dmso = cols["M4_DMSO"]
    mean_301 = sum(m4_dmso[:301]) / 301.0
    mean_303 = sum(m4_dmso[:303]) / 303.0
    m1_low = cols["M1_low DB"]
    mean_84 = sum(m1_low[:84]) / 84.0
    m4_oar_5dp = sum(1 for v in cols["M4_OAR"] if dp_count(v) == 5)
    t_m2, df_m2 = welch_t_df(cols["M2_DMSO"], cols["M2_OAR"])
    t_m1, df_m1 = welch_t_df(cols["M1_LY"], cols["M1_low DB"])

    print(f"M4_DMSO tail rows 302..304: {m4_dmso[301:]} (mean 1..301 = {mean_301:.4f}, mean 1..303 = {mean_303:.4f})")
    print(f"M1_low DB tail row 85: {m1_low[84]} (mean 1..84 = {mean_84:.4f})")
    print(f"M4_OAR 5-decimal rows: {m4_oar_5dp}/301")
    print(f"Welch t checks: M2 DMSO vs OAR t={t_m2:.4f} (df={df_m2:.2f}); M1 LY vs low DB t={t_m1:.4f} (df={df_m1:.2f})")

    assert total_formulas == 0
    assert total_affected == 1384
    assert abs(corrs[("M2_low DB", "M2_DB")][1] - 0.99999988) < 1e-6
    assert inv == 0 and exact_4dp == 183
    assert abs(m4_dmso[302] - round(mean_301, 4)) < 1e-9
    assert abs(m4_dmso[303] - round(mean_303, 4)) < 1e-9
    assert abs(m1_low[84] - round(mean_84, 4)) < 1e-9
    assert m4_oar_5dp == 240
    assert abs(corrs[("M2_DMSO", "M2_OAR")][1]) < 0.02


if __name__ == "__main__":
    main()
