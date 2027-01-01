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

FILES = [
    (
        "41560_2023_1218_MOESM2_ESM.xlsx",
        "https://static-content.springer.com/esm/art%3A10.1038%2Fs41560-023-01218-7/MediaObjects/41560_2023_1218_MOESM2_ESM.xlsx",
        "b85f9aaf9223d0b1d074ff4d9ecb95a485849e3b97115c7dcc938ca51afdcbc1",
    ),
    (
        "41560_2023_1218_MOESM3_ESM.xlsx",
        "https://static-content.springer.com/esm/art%3A10.1038%2Fs41560-023-01218-7/MediaObjects/41560_2023_1218_MOESM3_ESM.xlsx",
        "3deb03a905c147bb4c1b74bb8c5efe941382acecf104788712627853b5f262cc",
    ),
    (
        "41560_2023_1218_MOESM4_ESM.xlsx",
        "https://static-content.springer.com/esm/art%3A10.1038%2Fs41560-023-01218-7/MediaObjects/41560_2023_1218_MOESM4_ESM.xlsx",
        "6f8e7e97a9f151a73b5371cedfa8cfc80d10286655ee8951cf763e7a20b88c9a",
    ),
    (
        "41560_2023_1218_MOESM5_ESM.xlsx",
        "https://static-content.springer.com/esm/art%3A10.1038%2Fs41560-023-01218-7/MediaObjects/41560_2023_1218_MOESM5_ESM.xlsx",
        "22cca51a6f2db2e252433af9164fe8ee8b7ac75a1c7b48a9a7503bbf0b2cfa9a",
    ),
]


def load_bytes(name, url, expected_sha, local_dir):
    if local_dir:
        candidate = os.path.join(local_dir, name)
        if os.path.isfile(candidate):
            data = open(candidate, "rb").read()
            actual = hashlib.sha256(data).hexdigest()
            assert actual == expected_sha, f"SHA mismatch for {name}: {actual}"
            return data
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        data = resp.read()
    actual = hashlib.sha256(data).hexdigest()
    assert actual == expected_sha, f"SHA mismatch for {name}: {actual}"
    return data


def col_row(ref):
    m = re.match(r"([A-Z]+)(\d+)", ref)
    c = 0
    for ch in m.group(1):
        c = c * 26 + (ord(ch) - 64)
    return c, int(m.group(2))


def parse_xlsx(data):
    sheets = {}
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
            for cel in sroot.findall(".//m:c", NS):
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
                if val is not None:
                    c, r = col_row(ref)
                    cells[(r, c)] = val
            sheets[name] = cells
    return sheets


def order_tag(a, b, c):
    items = sorted([(a, "i"), (b, "ii"), (c, "iii")], reverse=True)
    return ">".join(x[1] for x in items)


def dp_count(v):
    s = f"{v:.8f}".rstrip("0")
    if "." not in s:
        return 0
    return len(s.split(".")[1])


def main():
    local_dir = sys.argv[1] if len(sys.argv) > 1 else None
    all_rows = []
    fig3a_run2 = []
    fig4d_triplets = []
    for name, url, sha in FILES:
        data = load_bytes(name, url, sha, local_dir)
        print(f"Verified SHA-256: {name} = {sha}")
        sheets = parse_xlsx(data)
        for sname, cells in sheets.items():
            max_r = max((r for r, _ in cells), default=0)
            max_c = max((c for _, c in cells), default=0)
            for r in range(1, max_r + 1):
                for c in range(1, max_c - 1):
                    h1 = cells.get((r, c))
                    h2 = cells.get((r, c + 1))
                    h3 = cells.get((r, c + 2))
                    if (
                        isinstance(h1, str)
                        and h1.strip() in ("\u2170", "i", "I")
                        and isinstance(h2, str)
                        and h2.strip() in ("\u2171", "ii", "II")
                        and isinstance(h3, str)
                        and h3.strip() in ("\u2172", "iii", "III")
                    ):
                        rr = r + 1
                        while rr <= max_r:
                            a = cells.get((rr, c))
                            b = cells.get((rr, c + 1))
                            cv = cells.get((rr, c + 2))
                            if not all(isinstance(v, float) for v in (a, b, cv)):
                                break
                            if not (a == b == cv):
                                sv = sorted([a, b, cv])
                                u = abs(sv[1] - (sv[0] + sv[2]) / 2.0) / ((sv[2] - sv[0]) / 2.0)
                                row_rec = {
                                    "file": name,
                                    "sheet": sname,
                                    "row": rr,
                                    "vals": (a, b, cv),
                                    "u": u,
                                    "order": order_tag(a, b, cv),
                                }
                                all_rows.append(row_rec)
                                if name == "41560_2023_1218_MOESM3_ESM.xlsx" and rr >= 18:
                                    fig3a_run2.append(row_rec)
                            rr += 1
        if name == "41560_2023_1218_MOESM4_ESM.xlsx":
            c4 = sheets["Sheet1"]
            for col in (3, 5, 6, 7, 8, 9, 10, 11, 12):
                wl = c4.get((20, col))
                vals = (c4.get((21, col)), c4.get((22, col)), c4.get((23, col)))
                if all(isinstance(v, float) for v in vals):
                    fig4d_triplets.append((wl, vals, order_tag(*vals)))

    n_tot = len(all_rows)
    n_u15 = sum(1 for x in all_rows if x["u"] <= 0.15)
    n_u10 = sum(1 for x in all_rows if x["u"] <= 0.10)
    n_u0 = sum(1 for x in all_rows if x["u"] < 1e-6)
    us = sorted(x["u"] for x in all_rows)
    med_u = us[n_tot // 2]
    main_rows = [x for x in all_rows if "MOESM2" not in x["file"]]
    main_locked = sum(1 for x in main_rows if x["order"] == "ii>i>iii")
    main_u15 = sum(1 for x in main_rows if x["u"] <= 0.15)
    fig4d_locked = sum(1 for _, _, o in fig4d_triplets if o == "ii>i>iii")
    hp_total = 0
    hp_mid = 0
    for x in all_rows:
        dps = [dp_count(v) for v in x["vals"]]
        if max(dps) >= 4 and min(dps) <= 3:
            hp_total += 1
            mid_v = sorted(x["vals"])[1]
            if all(x["vals"][k] == mid_v for k, d in enumerate(dps) if d >= 4):
                hp_mid += 1
    div19_ok = sum(
        1
        for x in fig3a_run2
        if abs(x["vals"][0] - round(x["vals"][0] * 19, 2) / 19.0) < 6e-6
    )
    p_null = (6.0 / math.pi) * math.atan(0.15 / math.sqrt(3.0))
    print(f"Horizontal H2O2/thermal/SCC triplicate rows: {n_tot} (Main H2O2 Figs. 3a/4a/4c/5c: {len(main_rows)}, Supp: {n_tot - len(main_rows)})")
    print(f"Midpoint asymmetry u <= 0.15: {n_u15}/{n_tot} ({100.0 * n_u15 / n_tot:.1f}% vs {100.0 * p_null:.1f}% Gaussian null)")
    print(f"Midpoint asymmetry u <= 0.10: {n_u10}/{n_tot}; exact midpoint u = 0: {n_u0}/{n_tot}; median u = {med_u:.5f}")
    print(f"Main-figure H2O2 triplicate rows locked ii > i > iii: {main_locked}/{len(main_rows)}; main u <= 0.15: {main_u15}/{len(main_rows)}")
    print(f"Main Fig. 4d vertical wavelength triplets (negative control) locked ii > i > iii: {fig4d_locked}/{len(fig4d_triplets)}")
    print(f"Mixed 4-to-5dp vs 3dp rows with high-precision value in middle rank: {hp_mid}/{hp_total}")
    print(f"Main Fig. 3a 2nd run replicate i = exact_2dp / 19 (5dp): {div19_ok}/{len(fig3a_run2)}")
    assert n_tot == 153 and n_u15 == 137 and len(main_rows) == 36 and main_locked == 36
    assert len(fig4d_triplets) == 9 and fig4d_locked == 0 and hp_mid == 23 and div19_ok == 9


if __name__ == "__main__":
    main()
