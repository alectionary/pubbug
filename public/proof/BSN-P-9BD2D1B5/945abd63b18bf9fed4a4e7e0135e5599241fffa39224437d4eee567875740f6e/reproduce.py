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

FILE_NAME = "pbio.3001154.s001.xlsx"
URLS = [
    "https://journals.plos.org/plosbiology/article/file?type=supplementary&id=10.1371/journal.pbio.3001154.s001",
    "https://pmc-oa-opendata.s3.amazonaws.com/PMC8011727.1/pbio.3001154.s001.xlsx",
]
EXPECTED_SHA256 = "c0e94862eafc34b705691b7634e191592d5b056c39782a49ea45dbb0d01683d2"


def load_bytes(local_arg):
    if local_arg:
        candidates = [local_arg]
        if os.path.isdir(local_arg):
            candidates = [
                os.path.join(local_arg, FILE_NAME),
                os.path.join(local_arg, "s001.xlsx"),
            ]
        for path in candidates:
            if os.path.isfile(path):
                data = open(path, "rb").read()
                actual = hashlib.sha256(data).hexdigest()
                assert actual == EXPECTED_SHA256, f"SHA mismatch: {actual}"
                return data
    last_err = None
    for url in URLS:
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=45) as resp:
                data = resp.read()
            actual = hashlib.sha256(data).hexdigest()
            assert actual == EXPECTED_SHA256, f"SHA mismatch: {actual}"
            return data
        except Exception as err:
            last_err = err
    raise RuntimeError(f"Unable to fetch {FILE_NAME}: {last_err}")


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


def main():
    local_arg = sys.argv[1] if len(sys.argv) > 1 else None
    data = load_bytes(local_arg)
    print(f"Verified SHA-256: {FILE_NAME} = {EXPECTED_SHA256}")
    sheets, formulas = parse_xlsx(data)

    s7 = sheets["7BCD"]
    f7 = formulas["7BCD"]
    raw_formulas = sum(
        1
        for r in range(5, 55)
        for c in list(range(3, 7)) + list(range(12, 16)) + list(range(21, 25))
        if (r, c) in f7
    )
    exact_int = 0
    max_res = 0.0
    by_mouse = [0, 0, 0, 0]
    for r in range(5, 55):
        for k in range(4):
            v = s7[(r, 3 + k)]
            u = s7[(r, 12 + k)]
            d = u - v
            frac = abs(d - round(d))
            if frac < 1e-8:
                exact_int += 1
                by_mouse[k] += 1
                if frac > max_res:
                    max_res = frac
    ctrl_veh = sum(
        1
        for r in range(5, 55)
        for k in range(4)
        if abs((s7[(r, 21 + k)] - s7[(r, 3 + k)]) - round(s7[(r, 21 + k)] - s7[(r, 3 + k)])) < 1e-6
    )
    ctrl_il1 = sum(
        1
        for r in range(5, 55)
        for k in range(4)
        if abs((s7[(r, 21 + k)] - s7[(r, 12 + k)]) - round(s7[(r, 21 + k)] - s7[(r, 12 + k)])) < 1e-6
    )

    il1_avg_rows = 0
    veh_inherit_rows = 0
    max_avg_err = 0.0
    for r in range(37, 55):
        a1, a2, a3, a4 = [s7[(r, 12 + k)] for k in range(4)]
        avg = (a1 + a2 + a4) / 3.0
        err = abs(a3 - avg)
        if err < 1e-6:
            il1_avg_rows += 1
            if err > max_avg_err:
                max_avg_err = err
        v3 = s7[(r, 5)]
        dv = v3 - a3
        if abs(dv - round(dv)) < 1e-8:
            veh_inherit_rows += 1

    s5 = sheets["5CGI"]
    ctrl_m123 = [(s5[(r, 4)] + s5[(r, 5)] + s5[(r, 6)]) / 3.0 for r in range(6, 56)]
    ctrl_n4 = [s5[(r, 7)] for r in range(6, 56)]
    r_ctrl = pearson(ctrl_n4, ctrl_m123)
    mad_ctrl = sum(abs(a - b) for a, b in zip(ctrl_n4, ctrl_m123)) / len(ctrl_n4)

    rea_m123 = [(s5[(r, 13)] + s5[(r, 14)] + s5[(r, 15)]) / 3.0 for r in range(6, 56)]
    rea_n4 = [s5[(r, 16)] for r in range(6, 56)]
    r_rea = pearson(rea_n4, rea_m123)
    mad_rea = sum(abs(a - b) for a, b in zip(rea_n4, rea_m123)) / len(rea_n4)

    s5b = sheets["S5B"]
    s5b_counts = {}
    for label, hdr in [("Control", 3), ("1 hr", 15), ("7D", 27), ("9D", 39)]:
        eq = 0
        for r in range(hdr + 1, hdr + 10):
            left = [s5b[(r, c)] for c in range(3, 9)]
            right = [s5b[(r, c)] for c in range(9, 15)]
            if left == right:
                eq += 1
        s5b_counts[label] = eq

    print(f"Fig 7B raw mouse XML formulas: {raw_formulas}")
    print(f"Fig 7B ReaChR+Vehicle vs ReaChR+IL-1ra exact-integer diffs: {exact_int}/200 (by mouse: {by_mouse}, max residual {max_res:.3e})")
    print(f"Fig 7B Control+IL-1ra clean control exact-integer diffs: {ctrl_veh}/200 vs Vehicle, {ctrl_il1}/200 vs IL-1ra")
    print(f"Fig 7B rows 37..54 (t=165..250 min): IL-1ra No.3 == round(avg(1,2,4),6) on {il1_avg_rows}/18 (max err {max_avg_err:.3e}); Vehicle No.3 inherits + exact int on {veh_inherit_rows}/18")
    print(f"Fig 5C Control+Light No.4 vs mean(1..3): r = {r_ctrl:.6f}, mean |diff| = {mad_ctrl:.4f} (ReaChR+Light: r = {r_rea:.6f}, mean |diff| = {mad_rea:.4f})")
    print(f"Supp Fig 5B Cell 1..6 == Cell 7..12 rows (out of 9 radii): {s5b_counts}")

    assert raw_formulas == 0
    assert exact_int == 198 and by_mouse == [50, 50, 48, 50]
    assert ctrl_veh == 0 and ctrl_il1 == 0
    assert il1_avg_rows == 18 and veh_inherit_rows == 18
    assert abs(r_ctrl - 0.999845) < 1e-5
    assert s5b_counts == {"Control": 1, "1 hr": 8, "7D": 8, "9D": 8}


if __name__ == "__main__":
    main()
