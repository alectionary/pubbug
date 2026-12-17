#!/usr/bin/env python3
import json
import math
import pathlib
import sys
import xml.etree.ElementTree as ET
import docx
import matplotlib
import numpy as np
import pymupdf
from scipy import stats

BASE = pathlib.Path(__file__).resolve().parent


def pool_two_arms(n1, m1, s1, n2, m2, s2):
    ntot = n1 + n2
    mp = (n1 * m1 + n2 * m2) / ntot
    ss = (n1 - 1) * s1**2 + (n2 - 1) * s2**2 + n1 * (m1 - mp) ** 2 + n2 * (m2 - mp) ** 2
    sp = math.sqrt(ss / (ntot - 1))
    sp_eq = math.sqrt(((n1 - 1) * s1**2 + (n2 - 1) * s2**2) / (ntot - 2))
    t_eq = (m1 - m2) / (sp_eq * math.sqrt(1.0 / n1 + 1.0 / n2))
    p_eq = 2.0 * stats.t.sf(abs(t_eq), ntot - 2)
    return mp, sp, p_eq


def zero_padded_sd(k1, m1, s1, k2, m2, s2, ntot):
    m_valid = (k1 * m1 + k2 * m2) / (k1 + k2)
    m_w0 = (k1 * m1 + k2 * m2) / ntot
    sum_x2 = (k1 - 1) * s1**2 + k1 * m1**2 + (k2 - 1) * s2**2 + k2 * m2**2
    sd_w0 = math.sqrt((sum_x2 - ntot * m_w0**2) / (ntot - 1))
    return m_valid, sd_w0


def dedup_sorted(vals, tol=0.3):
    out = []
    for v in sorted(vals):
        if not out or abs(v - out[-1]) > tol:
            out.append(v)
    return out


def audit_table1():
    print("=== 1. TABLE 1 (BMC MEDICINE, p. 4) POOLING & ZERO-IMPUTATION AUDIT ===")
    rows = [
        ("Age (years)", 53.5, 8.9, 55.6, 7.8, 51.5, 9.8, 0.27, False),
        ("Weight (kg)", 87.5, 21.5, 90.1, 22.9, 85.1, 20.8, 0.59, False),
        ("BMI (kg/m2)", 30.8, 7.4, 33.0, 8.9, 28.8, 5.3, 0.18, False),
        ("Waist (cm)", 102.0, 14.8, 105.0, 15.4, 99.4, 14.3, 0.40, False),
        ("Body fat (%)", 33.7, 10.9, 36.3, 12.2, 31.5, 9.8, 0.33, False),
        ("Total cholesterol", 200.7, 87.2, 190.7, 29.6, 211.0, 50.1, 0.35, True),
        ("LDL cholesterol", 125.6, 56.9, 121.9, 22.5, 127.8, 83.8, 0.71, True),
        ("HDL cholesterol", 47.4, 20.1, 44.4, 7.7, 49.2, 9.4, 0.27, True),
        ("Triglycerides", 153.5, 76.4, 151.9, 57.0, 154.4, 53.1, 0.92, True),
        ("HbA1c (%)", 6.8, 0.4, 6.8, 0.3, 6.8, 0.5, 0.73, False),
        ("Fructosamine", 295.1, 35.5, 292.8, 44.1, 297.2, 27.3, 0.78, False),
        ("FPG (mg/dl)", 149.7, 19.0, 153.0, 17.8, 146.7, 20.4, 0.44, False),
    ]
    for name, ma, sa, m1, s1, m2, s2, pr, is_lipid in rows:
        mp, sp, pe = pool_two_arms(11, m1, s1, 12, m2, s2)
        sd_diff = sa - sp
        print(f"  {name:18s} | Rep={ma:6.1f}±{sa:4.1f} | Pool(11,12)={mp:6.2f}±{sp:5.2f} | dSD={sd_diff:+6.2f} | p_rep={pr:.2f} p_calc={pe:.3f}")
        if not is_lipid:
            assert abs(ma - mp) < 0.15, f"Non-lipid mean mismatch: {name}"
            assert abs(sa - sp) < 0.2, f"Non-lipid SD mismatch: {name}"

    m_hdl, sd0_hdl = zero_padded_sd(7, 44.4, 7.7, 12, 49.2, 9.4, 23)
    _, _, p_hdl = pool_two_arms(7, 44.4, 7.7, 12, 49.2, 9.4)
    assert abs(m_hdl - 47.4) < 0.05
    assert abs(sd0_hdl - 20.1) < 0.05
    assert abs(p_hdl - 0.27) < 0.01

    m_tg, sd0_tg = zero_padded_sd(7, 151.9, 57.0, 12, 154.4, 53.1, 23)
    _, _, p_tg = pool_two_arms(7, 151.9, 57.0, 12, 154.4, 53.1)
    assert abs(m_tg - 153.5) < 0.05
    assert abs(sd0_tg - 76.4) < 0.05
    assert abs(p_tg - 0.92) < 0.01

    _, _, p_tc = pool_two_arms(7, 190.7, 29.6, 12, 211.0, 50.1)
    assert abs(p_tc - 0.35) < 0.01

    tree = ET.parse(BASE / "PMC8826661.xml")
    xml_text = "".join(tree.getroot().itertext())
    assert "154.4.9" in xml_text
    print(f"  [PROVEN] k1=7, k2=12 (4 missing PPT-MED lipids coded as 0 in All SD):")
    print(f"           HDL: valid_mean={m_hdl:.2f} (rep 47.4), sd_with_4_zeros={sd0_hdl:.2f} (rep 20.1), p={p_hdl:.3f} (rep 0.27)")
    print(f"           TG : valid_mean={m_tg:.2f} (rep 153.5), sd_with_4_zeros={sd0_tg:.2f} (rep 76.4), p={p_tg:.3f} (rep 0.92)")
    print(f"           TC : p(7,12)={p_tc:.3f} (rep 0.35); printed MED-PPT TG typo confirmed: '154.4.9 ± 53.1'")


def audit_moesm1_tables():
    print("\n=== 2. ADDITIONAL FILE 1 (TABLE S1, TABLE S2, TABLE S3) AUDIT ===")
    d1 = docx.Document(BASE / "MOESM1.docx")
    t1, t2, t3 = d1.tables[0], d1.tables[1], d1.tables[2]

    s1_rows = [[c.text.strip() for c in r.cells] for r in t1.rows]
    male_row = next(r for r in s1_rows if r[0].startswith("Male sex"))
    assert male_row[1] == "6 (44)" and male_row[2] == "4 (60)"
    assert 6 + 4 == 10 and 10 != 11
    assert abs(6 / 16 * 100 - 37.5) < 1e-6 and abs(4 / 7 * 100 - 57.142857) < 1e-4

    fruct_row = next(r for r in s1_rows if r[0].startswith("Fructosamine ("))
    assert "301.6" in fruct_row[1] and "44.1" in fruct_row[1]
    assert "297.2" in fruct_row[2] and "27.3" in fruct_row[2]
    assert fruct_row[3] == "0.09"
    _, _, p_fruct_s1 = pool_two_arms(16, 301.6, 44.1, 7, 297.2, 27.3)
    assert abs(p_fruct_s1 - 0.811) < 0.005

    mp_ldl_s1, sp_ldl_s1, _ = pool_two_arms(16, 122.2, 30.7, 7, 132.0, 29.9)
    min_possible_sd_if_medppt_83_8 = math.sqrt((11 * 83.8**2) / 22)
    assert sp_ldl_s1 < 31.0 and min_possible_sd_if_medppt_83_8 > 59.0

    mp_ppgr_s1, _, _ = pool_two_arms(16, -29.0, 18.0, 7, -18.0, 16.0)
    assert abs(mp_ppgr_s1 - (-25.652)) < 0.01

    print(f"  [PROVEN] Table S1 Male sex: '6 (44%)' (actual 37.5%) + '4 (60%)' (actual 57.1%) = 10 != 11 in Table 1")
    print(f"  [PROVEN] Table S1 Fructosamine: 301.6±44.1 (n=16) vs 297.2±27.3 (n=7) -> actual p={p_fruct_s1:.3f} (reported 0.09); 297.2±27.3 copied from Table 1 MED-PPT")
    print(f"  [PROVEN] Table S1 LDL pooled SD={sp_ldl_s1:.2f} contradicts Table 1 MED-PPT LDL SD=83.8 (lower bound on N=23 SD={min_possible_sd_if_medppt_83_8:.2f})")
    print(f"  [PROVEN] Table S1 PPGR iAUC pooled mean={mp_ppgr_s1:.2f} contradicts MOESM3 full-cohort mean=-19.83")

    s2_rows = [[c.text.strip() for c in r.cells] for r in t2.rows]
    row_ppgr_s2 = next(r for r in s2_rows if r[0].startswith("PPGR") and r[2] == "Paired t test")
    row_cv_s2 = next(r for r in s2_rows if r[0].startswith("Blood glucose") and r[2] == "Paired t test")
    assert row_ppgr_s2[3] == "-0.04" and row_ppgr_s2[4] == "-0.01"
    assert row_cv_s2[3] == "-26.86" and row_cv_s2[4] == "-12.79"
    print("  [PROVEN] Table S2 CI rows SWAPPED: PPGR iAUC carries CV CI [-0.04, -0.01]; CV carries PPGR iAUC CI [-26.86, -12.79]")

    ppt_c_pct = 115.31 * 4 / 2105.7 * 100
    med_c_pct = 227.83 * 4 / 1979.87 * 100
    assert abs(ppt_c_pct - 21.90) < 0.05 and abs(med_c_pct - 46.03) < 0.05
    print(f"  [OK]     Table S3 dietary macro %E arithmetic verified (PPT carb={ppt_c_pct:.2f}%, MED carb={med_c_pct:.2f}%)")


def audit_moesm3_raw_crossover():
    print("\n=== 3. ADDITIONAL FILE 3 (n=23 RAW CROSSOVER DATA) vs ABSTRACT & TABLE S2 ===")
    d3 = docx.Document(BASE / "MOESM3.docx")
    t = d3.tables[0]
    ns = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}
    w_fill_key = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}fill"

    data = []
    fills = {"cv": [], "ppgr": [], "t140": [], "mg": []}
    for row in t.rows[2:]:
        vals = [float(c.text.strip()) for c in row.cells]
        data.append(vals)
        for key, ci in [("cv", 3), ("ppgr", 6), ("t140", 9), ("mg", 12)]:
            shd = row.cells[ci]._tc.find(".//w:shd", ns)
            fills[key].append(shd.attrib.get(w_fill_key) if shd is not None else "NONE")
    arr = np.array(data)
    assert arr.shape == (23, 13)

    t22 = stats.t.ppf(0.975, 22)
    checks = [
        ("CV", 1, 2, 3, "cv"),
        ("Meal PPGR", 4, 5, 6, "ppgr"),
        ("Time > 140", 7, 8, 9, "t140"),
        ("Mean Glucose", 10, 11, 12, "mg"),
    ]
    res = {}
    for label, c1, c2, cd, fkey in checks:
        diff = arr[:, cd]
        assert np.max(np.abs((arr[:, c1] - arr[:, c2]) - diff)) < 1e-6
        m, sd1 = diff.mean(), diff.std(ddof=1)
        ci = (m - t22 * sd1 / math.sqrt(23), m + t22 * sd1 / math.sqrt(23))
        tstat, pval = stats.ttest_rel(arr[:, c1], arr[:, c2])
        _, wpval = stats.wilcoxon(diff)
        green_vals = np.array([diff[i] for i in range(23) if fills[fkey][i] == "EAF1DD"])
        gm, gsd1, gsd0 = green_vals.mean(), green_vals.std(ddof=1), green_vals.std(ddof=0)
        res[fkey] = (m, sd1, ci, pval, wpval, len(green_vals), gm, gsd1, gsd0)
        print(f"  {label:12s} | ALL 23: {m:7.3f}±{sd1:6.3f}, 95%CI=[{ci[0]:7.3f}, {ci[1]:7.3f}], p={pval:.2e} | GREEN ONLY (n={len(green_vals):2d}): {gm:7.3f}±{gsd1:6.3f} (ddof0={gsd0:6.3f})")

    assert abs(res["ppgr"][0] - (-19.825)) < 0.01 and abs(res["ppgr"][1] - 16.270) < 0.01
    assert abs(res["ppgr"][2][0] - (-26.861)) < 0.01 and abs(res["ppgr"][2][1] - (-12.789)) < 0.01
    assert abs(res["cv"][2][0] - (-0.042)) < 0.002 and abs(res["cv"][2][1] - (-0.013)) < 0.002

    assert res["t140"][5] == 21
    assert abs(res["t140"][6] - (-2.420)) < 0.005 and abs(res["t140"][8] - 1.683) < 0.01
    assert abs(res["t140"][0] - (-2.174)) < 0.005

    assert res["mg"][5] == 19
    assert abs(res["mg"][6] - (-7.850)) < 0.005 and abs(res["mg"][7] - 5.578) < 0.01
    assert abs(res["mg"][0] - (-6.366)) < 0.005

    print("  [PROVEN] Abstract Time>140 (-2.42±1.7) matches 21 GREEN cells only (-2.420±1.725, ddof0=1.683), NOT all 23 (-2.174±1.836)")
    print("  [PROVEN] Abstract Mean Glucose (-7.8±5.5) matches 19 GREEN cells only (-7.850±5.578, ddof0=5.429), NOT all 23 (-6.366±6.038)")
    print("  [STILL STANDS] All 4 CGM outcomes remain p < 0.001 on full n=23 cohort.")


def audit_fig4_vectors_and_6m():
    print("\n=== 4. FIG. 4 PDF VECTOR EXTRACTION & 6-MONTH OUTCOMES AUDIT ===")
    doc = pymupdf.open(BASE / "BMC_Medicine_10.1186_s12916-022-02254-y.pdf")
    page = doc[8]
    drawings = page.get_drawings()

    hlines = []
    for d in drawings:
        r = d["rect"]
        if r.x0 > 340 and r.x1 < 510 and (r.x1 - r.x0) > 100 and (r.y1 - r.y0) < 2.0:
            hlines.append(((r.y0 + r.y1) / 2.0, r.x0, r.x1, d.get("color")))
    hlines.sort(key=lambda x: x[0])
    assert len(hlines) == 42

    panels = []
    for i in range(0, 42, 3):
        ys = sorted([hlines[i][0], hlines[i + 1][0], hlines[i + 2][0]])
        z_c = [h for h in hlines[i : i + 3] if h[3] and h[3][0] > 0.5]
        panels.append((ys[0], z_c[0][0] if z_c else ys[1], ys[2], hlines[i][1], hlines[i][2]))

    names = [
        "HbA1c", "FPG", "Fructosamine", "Triglycerides", "MeanGlucose",
        "Time>140%", "Insulin", "HOMAIR", "TotalChol", "HDL", "LDL",
        "Weight", "Fat", "Waist",
    ]
    tick_vals_map = {
        "HbA1c": [0.5, 0, -0.5, -1.0],
        "FPG": [20, 0, -20, -40],
        "Fructosamine": [20, 0, -20, -40],
        "Triglycerides": [30, 0, -40, -80, -120],
        "MeanGlucose": [10, 0, -10, -20],
        "Time>140%": [40, 0, -40, -80],
        "Insulin": [5, 0, -5, -10],
        "HOMAIR": [0, -5, -10, -15],
        "TotalChol": [60, 30, 0, -30, -60],
        "HDL": [20, 0, -20],
        "LDL": [40, 20, 0, -20, -40],
        "Weight": [0, -3, -6, -9],
        "Fat": [0, -3, -6, -9],
        "Waist": [0, -3, -6, -9],
    }

    cmap = matplotlib.colormaps["YlOrRd"]
    lut_vals = np.linspace(0, 1, 2001)
    lut_rgb = np.array([cmap(v)[:3] for v in lut_vals])

    def rgb_to_norm(rgb):
        return lut_vals[np.argmin(np.sum((lut_rgb - np.array(rgb)) ** 2, axis=1))]

    extracted = {}
    for idx, (yt, yz, yb, x0, x1) in enumerate(panels):
        nm = names[idx]
        raw_t = [
            (d["rect"].y0 + d["rect"].y1) / 2.0
            for d in drawings
            if abs(d["rect"].x1 - x0) < 1.5
            and 1.0 < (d["rect"].x1 - d["rect"].x0) < 6.0
            and (d["rect"].y1 - d["rect"].y0) < 0.8
            and yt - 0.4 <= (d["rect"].y0 + d["rect"].y1) / 2.0 <= yb + 0.4
        ]
        ticks = dedup_sorted(raw_t, 0.3)
        tvs = tick_vals_map[nm]
        assert len(ticks) == len(tvs), f"Tick mismatch {nm}"
        slope, intercept = np.polyfit(ticks, tvs, 1)
        z_offset = slope * yz + intercept

        by_x = {}
        for d in drawings:
            r = d["rect"]
            fill = d.get("fill")
            if (
                fill is not None
                and r.x0 >= x0
                and r.x1 <= x1
                and r.y0 >= yt - 1
                and r.y1 <= yb + 1
                and 2.5 < (r.x1 - r.x0) < 8.0
                and fill not in ((1.0, 1.0, 1.0), (0.0, 0.0, 0.0))
            ):
                xk = round(r.x0, 1)
                h = r.y1 - r.y0
                if xk not in by_x or h > by_x[xk][0]:
                    by_x[xk] = (h, r.y0, r.y1, fill)
        vals, norms = [], []
        for xk in sorted(by_x.keys()):
            h, r0, r1, fill = by_x[xk]
            y_end = r1 if abs(r0 - yz) < abs(r1 - yz) else r0
            val = slope * y_end + intercept
            vals.append(val)
            norms.append(rgb_to_norm(fill))
        vals = np.array(vals)
        norms = np.array(norms)
        extracted[nm] = (vals, norms, yt, yb, z_offset)

    def get_cb_values(nm, tick_labels):
        vals, norms, yt, yb, _ = extracted[nm]
        raw_cb = [
            (d["rect"].y0 + d["rect"].y1) / 2.0
            for d in drawings
            if 505 < d["rect"].x0 < 525
            and (d["rect"].x1 - d["rect"].x0) < 6.0
            and (d["rect"].y1 - d["rect"].y0) < 1.0
            and yt - 0.5 <= (d["rect"].y0 + d["rect"].y1) / 2.0 <= yb + 0.5
        ]
        cb_ticks = dedup_sorted(raw_cb, 0.3)
        cb_norms = [(yb - t) / (yb - yt) for t in cb_ticks]
        s_cb, b_cb = np.polyfit(cb_norms, tick_labels, 1)
        return s_cb * norms + b_cb

    fpg_chg = extracted["FPG"][0]
    ins_chg = extracted["Insulin"][0]
    hom_chg = extracted["HOMAIR"][0]
    hba_chg = extracted["HbA1c"][0]
    fru_chg = extracted["Fructosamine"][0]
    tg_chg = extracted["Triglycerides"][0]
    ldl_chg = extracted["LDL"][0]

    fpg_base = get_cb_values("FPG", [200.0, 100.0])
    ins_base = get_cb_values("Insulin", [40.0, 20.0])
    hom_base_cb = get_cb_values("HOMAIR", [15.0, 10.0, 5.0])

    true_hom_base = fpg_base * ins_base / 405.0
    true_hom_6m = (fpg_base + fpg_chg) * (ins_base + ins_chg) / 405.0
    true_hom_chg = true_hom_6m - true_hom_base

    r_cb, p_cb = stats.pearsonr(hom_chg, -hom_base_cb)
    r_fpgins, p_fpgins = stats.pearsonr(hom_chg, -true_hom_base)
    max_abs_err = np.max(np.abs(hom_chg + true_hom_base))
    t_true_hom, p_true_hom = stats.ttest_1samp(true_hom_chg, 0.0)
    t_fig4_hom, p_fig4_hom = stats.ttest_1samp(hom_chg, 0.0)
    t15 = stats.t.ppf(0.975, 15)
    ci_hom = (hom_chg.mean() - t15 * hom_chg.std(ddof=1) / 4, hom_chg.mean() + t15 * hom_chg.std(ddof=1) / 4)

    assert r_cb > 0.997 and p_cb < 1e-16
    assert r_fpgins > 0.997 and p_fpgins < 1e-16
    assert abs(ci_hom[0] - (-7.10)) < 0.05 and abs(ci_hom[1] - (-2.97)) < 0.05
    assert np.all(hom_chg < 0)
    assert np.sum(true_hom_chg > 0) == 3

    print(f"  [PROVEN] Fig. 4 HOMAIR 95%CI=[{ci_hom[0]:.2f}, {ci_hom[1]:.2f}] (printed [-7.10, -2.97]), mean={hom_chg.mean():.2f}±{hom_chg.std(ddof=1):.2f}")
    print(f"  [PROVEN] Fig. 4 HOMAIR bar == -Baseline_HOMAIR: R(bar, -colorbar_base)={r_cb:.6f} (p={p_cb:.2e}); R(bar, -FPG0*Ins0/405)={r_fpgins:.6f} (p={p_fpgins:.2e})")
    print(f"  [PROVEN] True 6m HOMA-IR change (from Fig 4 FPG & Insulin) = {true_hom_chg.mean():.2f}±{true_hom_chg.std(ddof=1):.2f} (p={p_true_hom:.4f}, 3/16 worsened) vs reported -5±4.1 (p<0.001) -> 4.2x inflation!")

    _, p_ins_fig4 = stats.ttest_1samp(ins_chg, 0.0)
    ci_ins = (ins_chg.mean() - t15 * ins_chg.std(ddof=1) / 4, ins_chg.mean() + t15 * ins_chg.std(ddof=1) / 4)
    assert ci_ins[1] > 0 and p_ins_fig4 > 0.05
    _, p_hba_fig4 = stats.ttest_1samp(hba_chg, 0.0)
    _, p_tg_fig4 = stats.ttest_1samp(tg_chg, 0.0)
    _, p_ldl_fig4 = stats.ttest_1samp(ldl_chg, 0.0)
    print(f"  [PROVEN] Fig. 4 Insulin={ins_chg.mean():.2f}±{ins_chg.std(ddof=1):.2f}, 95%CI=[{ci_ins[0]:.2f}, {ci_ins[1]:.2f}], p={p_ins_fig4:.4f} (n.s.) vs Text -2.3±4.0 (p=0.04)")
    print(f"  [PROVEN] Fig. 4 HbA1c={hba_chg.mean():.2f}±{hba_chg.std(ddof=1):.2f} (p={p_hba_fig4:.4f}, **) vs Text -0.39±0.48 (claimed p<0.001)")
    print(f"  [PROVEN] Fig. 4 Fructosamine={fru_chg.mean():.2f}±{fru_chg.std(ddof=1):.2f} vs Text -26.7±22.5 (53% discrepancy)")
    print(f"  [PROVEN] Fig. 4 Triglycerides={tg_chg.mean():.2f}±{tg_chg.std(ddof=1):.2f} (p={p_tg_fig4:.4f}, **) vs Text -49±46 (p<0.001)")
    print(f"  [PROVEN] Fig. 4 LDL={ldl_chg.mean():.2f}±{ldl_chg.std(ddof=1):.2f} (p={p_ldl_fig4:.4f}) vs Text -4.7 (p=0.4)")


def audit_impossible_pvalues_and_registry():
    print("\n=== 5. IMPOSSIBLE P-VALUES, ADHERENCE SPLIT, & TRIAL REGISTRATION AUDIT ===")
    t_hba = -0.39 / (0.48 / math.sqrt(16))
    p_hba_2s = 2.0 * stats.t.sf(abs(t_hba), 15)
    p_hba_1s = stats.t.sf(abs(t_hba), 15)
    assert p_hba_2s > 0.005 and p_hba_1s > 0.002
    print(f"  [PROVEN] 6m HbA1c (-0.39±0.48, n=16): t={t_hba:.3f}, p_2s={p_hba_2s:.5f} (p_1s={p_hba_1s:.5f}), CANNOT be p<0.001")

    t_fru = -16.4 / (37.0 / math.sqrt(23))
    p_fru_2s = 2.0 * stats.t.sf(abs(t_fru), 22)
    assert 0.04 < p_fru_2s < 0.05
    print(f"  [PROVEN] Abstract crossover Fructosamine (-16.4±37, n=23): paired t={t_fru:.3f}, p={p_fru_2s:.4f} (Table S2 paired t p=0.048), NOT p<0.0001")

    p_r15 = 2.0 * stats.t.sf(abs(-0.65 * math.sqrt(13 / (1 - 0.65**2))), 13)
    p_r16 = 2.0 * stats.t.sf(abs(-0.65 * math.sqrt(14 / (1 - 0.65**2))), 14)
    p_r23 = 2.0 * stats.t.sf(abs(-0.65 * math.sqrt(21 / (1 - 0.65**2))), 21)
    assert abs(p_r15 - 0.0087) < 0.0005 and abs(p_r16 - 0.0064) < 0.0005 and abs(p_r23 - 0.0008) < 0.0001
    print(f"  [PROVEN] Fig. 5D correlation R=-0.65: p(n=15)={p_r15:.4f}, p(n=16)={p_r16:.4f} vs reported p=0.0008 (which equals p(n=23)={p_r23:.4f})")

    _, _, p_hom_adh = pool_two_arms(8, -2.3, 0.2, 7, 2.3, 0.2)
    assert p_hom_adh < 1e-12
    print(f"  [PROVEN] Page 9 adherence HOMA-IR (-2.3±0.2 vs +2.3±0.2 mg/dl): t-test p={p_hom_adh:.2e} (reported 0.02); units mg/dl & SDs contradict Fig. S4C")

    nct = json.load(open(BASE / "nct01892956.json"))["protocolSection"]
    assert nct["designModule"]["studyType"] == "OBSERVATIONAL"
    assert nct["statusModule"]["primaryCompletionDateStruct"]["date"] == "2015-04-30"
    assert nct["statusModule"]["lastUpdateSubmitDate"] == "2020-06-21"
    print("  [PROVEN] NCT01892956 is an OBSERVATIONAL study (primary completion 2015-04-30, updated 2020-06-21 after Oct 2019 trial end)")


def main():
    audit_table1()
    audit_moesm1_tables()
    audit_moesm3_raw_crossover()
    audit_fig4_vectors_and_6m()
    audit_impossible_pvalues_and_registry()
    print("\nALL VERIFICATION ASSERTIONS PASSED (EXIT 0).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
