#!/usr/bin/env python3
import hashlib
import io
import math
import re
import urllib.request
import xml.etree.ElementTree as ET
import zipfile

URL = "https://static-content.springer.com/esm/art%3A10.1038%2Fs41467-023-44464-9/MediaObjects/41467_2023_44464_MOESM5_ESM.xlsx"
EXPECTED_SHA256 = "5af5d83e23d2af63ed786ffbebe8b91173323cb406d97f6e180ff8056f435a67"

NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
REL_NS = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"


def fetch(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "bunsen-reproduce/1.0"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        return resp.read()


def col_to_idx(ref: str) -> tuple[int, int]:
    m = re.match(r"([A-Z]+)(\d+)", ref)
    col = 0
    for ch in m.group(1):
        col = col * 26 + (ord(ch) - 64)
    return int(m.group(2)), col


def read_xlsx(raw: bytes):
    zf = zipfile.ZipFile(io.BytesIO(raw))
    ss = []
    if "xl/sharedStrings.xml" in zf.namelist():
        for si in ET.fromstring(zf.read("xl/sharedStrings.xml")).iter(f"{NS}si"):
            ss.append("".join(t.text or "" for t in si.iter(f"{NS}t")))
    rels = {}
    for rel in ET.fromstring(zf.read("xl/_rels/workbook.xml.rels")):
        rels[rel.attrib["Id"]] = rel.attrib["Target"].lstrip("/")
    wb = ET.fromstring(zf.read("xl/workbook.xml"))
    grids = {}
    formulas = {}
    for sh in wb.iter(f"{NS}sheet"):
        name = sh.attrib["name"]
        target = rels[sh.attrib[f"{REL_NS}id"]]
        if not target.startswith("xl/"):
            target = "xl/" + target
        grid = {}
        fmap = {}
        for c in ET.fromstring(zf.read(target)).iter(f"{NS}c"):
            r, col = col_to_idx(c.attrib["r"])
            t = c.attrib.get("t")
            f_el = c.find(f"{NS}f")
            if f_el is not None and f_el.text:
                fmap[(r, col)] = f_el.text
            v_el = c.find(f"{NS}v")
            if v_el is not None and v_el.text is not None:
                if t == "s":
                    grid[(r, col)] = ss[int(v_el.text)]
                elif t in ("str", "b", "e"):
                    grid[(r, col)] = v_el.text
                else:
                    grid[(r, col)] = float(v_el.text)
        grids[name] = grid
        formulas[name] = fmap
    return grids, formulas


def student_t_two_tailed_df4(t_val: float) -> float:
    x = abs(t_val)
    return 1.0 - (x * (x * x + 6.0)) / ((x * x + 4.0) ** 1.5)


def main() -> None:
    raw = fetch(URL)
    digest = hashlib.sha256(raw).hexdigest()
    print(f"Workbook SHA-256: {digest}")
    assert digest == EXPECTED_SHA256, digest

    grids, formulas = read_xlsx(raw)
    print(f"Sheets: {len(grids)}")
    assert len(grids) == 22

    g3e = grids["Figure 3e"]
    f3e = formulas["Figure 3e"]
    rotations = ["WM", "SpWM", "PWM", "SWM", "SmWM", "RSWM"]
    expected_depths = [0.05, 0.15, 0.13, 0.67]
    max_cv_err = 0.0
    max_depth_err = 0.0
    for idx, rot in enumerate(rotations):
        r = 4 + idx
        assert g3e[(r, 2)] == rot
        for c in (3, 4, 5, 6, 12, 13, 14, 15, 16, 17, 18, 19):
            assert (r, c) not in f3e
        a16, s16, a22, s22 = g3e[(r, 3)], g3e[(r, 4)], g3e[(r, 5)], g3e[(r, 6)]
        cv16, cv22 = s16 / a16, s22 / a22
        max_cv_err = max(max_cv_err, abs(cv16 - 0.03), abs(cv22 - 0.03))
        d16 = [g3e[(r, c)] / a16 for c in (12, 13, 14, 15)]
        d22 = [g3e[(r, c)] / a22 for c in (16, 17, 18, 19)]
        for obs, exp in zip(d16 + d22, expected_depths * 2):
            max_depth_err = max(max_depth_err, abs(obs - exp))
        se = math.sqrt((s16 * s16 + s22 * s22) / 3.0)
        t_stat = (a22 - a16) / se
        p_val = student_t_two_tailed_df4(t_stat)
        printed = g3e.get((r, 8), "NS")
        print(
            f"Fig. 3e {rot:4s}: 2016 CV={cv16:.6f}, 2022 CV={cv22:.6f}, "
            f"t(4)={t_stat:.3f}, p={p_val:.5f}, printed={printed}"
        )
    assert max_cv_err < 3e-6, max_cv_err
    assert max_depth_err < 2e-6, max_depth_err
    print(f"Fig. 3e verified: 12/12 SD = 0.030000*AVE (max err {max_cv_err:.2e}), 48/48 depth cells = [5,15,13,67]% (max err {max_depth_err:.2e})")

    g3f = grids["Figure 3f"]
    f3f = formulas["Figure 3f"]
    for idx, rot in enumerate(["WM", "SpWM", "PWM", "SWM"]):
        r = 4 + idx
        ave, sd = g3f[(r, 5)], g3f[(r, 6)]
        ratio = sd / ave
        assert abs(ratio - 0.03) < 3e-6, (rot, ratio)
        a16, s16, a22, s22 = g3e[(r, 3)], g3e[(r, 4)], g3e[(r, 5)], g3e[(r, 6)]
        prop_sd = math.sqrt(s16 * s16 + s22 * s22) * 44.0 / (12.0 * 6.0)
        print(
            f"Fig. 3f {rot:4s}: seq AVE={ave:.5f}, STD={sd:.5f} (ratio={ratio:.6f}), "
            f"independent error-prop SD={prop_sd:.2f} ({prop_sd/abs(sd):.1f}x larger)"
        )
    assert g3f[(8, 5)] > 0 and g3f[(8, 6)] == -0.06 and f3f[(8, 8)] == "B8+C8-E8"
    print("Fig. 3f SmWM row 8: sign-flipped +1.78122, hand-typed -0.06 SD, live =B8+C8-E8")

    g2 = grids["Figure 2d-f"]
    mids_2018_maize = []
    mids_2018_wheat = []
    for ci, rot in enumerate(rotations, start=2):
        w = sorted([g2[(6, ci)], g2[(7, ci)], g2[(8, ci)]])
        if abs(w[1] - 0.5 * (w[0] + w[2])) < 1e-12:
            mids_2018_wheat.append(rot)
        m = sorted([g2[(10, ci)], g2[(11, ci)], g2[(12, ci)]])
        if abs(m[1] - 0.5 * (m[0] + m[2])) < 1e-12:
            mids_2018_maize.append(rot)
    assert len(mids_2018_maize) == 5 and len(mids_2018_wheat) == 2
    print(f"Fig. 2d 2018 exact midpoints (<1e-12): Summer maize {len(mids_2018_maize)}/6 {mids_2018_maize}; Winter wheat {len(mids_2018_wheat)}/6 {mids_2018_wheat}")

    for ctrl in ("Figure 5a-d", "Supplementary Figure S3"):
        cvs = []
        for (r, c), form in formulas[ctrl].items():
            if form.upper().startswith("STDEV("):
                sd_v = grids[ctrl].get((r, c))
                av_v = grids[ctrl].get((r, c - 1))
                if isinstance(sd_v, float) and isinstance(av_v, float) and av_v > 0:
                    cvs.append(sd_v / av_v)
        assert len(cvs) >= 40 and (max(cvs) - min(cvs)) > 0.05
        print(f"Clean control {ctrl}: {len(cvs)} real =STDEV() cells, CV range {min(cvs)*100:.2f}% to {max(cvs)*100:.2f}%")

    print("ALL CHECKS PASSED")


if __name__ == "__main__":
    main()
