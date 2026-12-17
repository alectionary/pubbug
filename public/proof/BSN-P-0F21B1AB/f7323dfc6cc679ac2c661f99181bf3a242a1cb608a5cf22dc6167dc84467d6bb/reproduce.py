import math
import numpy as np
from scipy import stats


def combine_strata(n1, m1, s1, n2, m2, s2):
    n_tot = n1 + n2
    m = (n1 * m1 + n2 * m2) / n_tot
    ss = (n1 - 1) * s1**2 + (n2 - 1) * s2**2 + n1 * (m1 - m) ** 2 + n2 * (m2 - m) ** 2
    return m, math.sqrt(ss / (n_tot - 1))


def deconvolve_locf(mean_itt, sd_itt, n_tot, n_drop):
    n_c = n_tot - n_drop
    m_c = (n_tot / n_c) * mean_itt
    sum_x2 = (n_tot - 1) * sd_itt**2 + n_tot * mean_itt**2
    ss_c = sum_x2 - n_c * m_c**2
    return m_c, math.sqrt(ss_c / (n_c - 1)), n_c


def interaction_2x2(na1, ma1, sa1, np1, mp1, sp1, na2, ma2, sa2, np2, mp2, sp2):
    diff = (ma1 - mp1) - (ma2 - mp2)
    df = na1 + np1 + na2 + np2 - 4
    mse = (
        (na1 - 1) * sa1**2
        + (np1 - 1) * sp1**2
        + (na2 - 1) * sa2**2
        + (np2 - 1) * sp2**2
    ) / df
    se_anova = math.sqrt(mse * (1 / na1 + 1 / np1 + 1 / na2 + 1 / np2))
    p_anova = float(2 * stats.t.sf(abs(diff) / se_anova, df))
    se_het = math.sqrt(sa1**2 / na1 + sp1**2 / np1 + sa2**2 / na2 + sp2**2 / np2)
    p_het = float(2 * stats.norm.sf(abs(diff) / se_het))
    return diff, p_anova, p_het


def check_table1():
    print("=" * 78)
    print("1. TABLE 1 AUDIT (n=80 vs n=80; caption states '180 participants')")
    print("=" * 78)
    t1_cont = [
        ("Age", 60.8, 7.9, 61.2, 6.9, 0.724),
        ("Total energy", 1753.39, 693.75, 1819.26, 687.87, 0.547),
        ("Grains & cereals", 373.4, 209.9, 395.2, 157.9, 0.460),
        ("Vegetables", 320.46, 202.57, 331.51, 190.75, 0.723),
        ("Fruits", 85.82, 176.4, 80.79, 114.24, 0.831),
        ("Anthocyanins", 10.02, 6.63, 10.27, 4.70, 0.791),
        ("Weight (S4)", 63.66, 11.87, 63.08, 10.45, 0.742),
        ("BMI (S4)", 24.66, 3.18, 24.82, 3.44, 0.762),
        ("WC (S4)", 87.80, 9.27, 88.02, 8.94, 0.880),
        ("WHR", 0.905, 0.054, 0.905, 0.055, 0.981),
        ("SBP (S4)", 133.09, 16.50, 133.00, 21.18, 0.977),
        ("DBP (S4)", 78.78, 9.89, 78.69, 9.46, 0.950),
    ]
    for name, m1, s1, m2, s2, p_rep in t1_cont:
        _, p_eq = stats.ttest_ind_from_stats(m1, s1, 80, m2, s2, 80, equal_var=True)
        print(f"  {name:18s}: p_rep={p_rep:.3f}, p_calc={p_eq:.3f}, diff={abs(p_eq - p_rep):.3f}")

    t1_cat = [
        ("Gender", [[25, 55], [29, 51]], 0.504),
        ("Education", [[5, 51, 24], [8, 48, 24]], 0.676),
        ("Occupations", [[41, 33, 6], [43, 25, 12]], 0.207),
        ("Smoking", [[12, 68], [8, 72]], 0.339),
        ("Alcohol", [[4, 76], [4, 76]], 1.000),
        ("Sports", [[29, 51], [33, 47]], 0.516),
    ]
    for name, tbl, p_rep in t1_cat:
        _, p_chi, _, _ = stats.chi2_contingency(tbl, correction=False)
        assert abs(p_chi - p_rep) < 0.002, f"Table 1 chi2 mismatch for {name}"
        print(f"  {name:18s}: p_rep={p_rep:.3f}, p_chi2={p_chi:.3f}")

    sports_plac_pct = 33 / 80 * 100.0
    assert abs(sports_plac_pct - 41.25) < 1e-6
    print(f"  ERROR: Caption says 180 participants (columns 80+80=160).")
    print(f"  ERROR: Placebo Sports 1-3x/wk 33/80 = {sports_plac_pct:.2f}% printed as 42.3% (42.3%+58.7%=101.0%).")


def check_lipids_and_ratios():
    print("\n" + "=" * 78)
    print("2. LIPID PHYSICS, DIRECT LDL-c vs FRIEDEWALD, AND IMPOSSIBLE LDL-c/HDL-c ROW")
    print("=" * 78)
    cols = [
        ("Anthocyanins Base", 6.11, 1.72, 1.47, 0.38, 3.39, 0.91, 1.16, 1.33, 1.07),
        ("Anthocyanins 12w", 5.99, 1.81, 1.29, 0.40, 3.10, 0.69, 1.08, 1.71, 1.57),
        ("Placebo Base", 6.02, 1.73, 1.46, 0.34, 3.30, 0.88, 1.14, 1.34, 1.24),
        ("Placebo 12w", 6.04, 1.87, 1.30, 0.32, 3.20, 0.79, 1.13, 1.70, 1.96),
    ]
    for name, tc, tg, hdl, shdl, ldl, sldl, apob, ratio, sratio in cols:
        fried_ldl = tc - hdl - tg / 2.2
        remnant = tc - hdl - ldl
        gap = tc - (hdl + ldl + tg / 2.2)
        ldl_apob = ldl / apob
        assert tc > hdl + ldl
        r_cs_ldl = (ldl - ratio * hdl) / (sratio * shdl)
        r_cs_tg = (tg - ratio * hdl) / (sratio * shdl)
        assert abs(r_cs_ldl) > 1.0
        assert abs(r_cs_tg) < 1.0
        print(
            f"  {name:18s}: TC-(HDL+LDL)={remnant:.2f} (>0), Friedewald_LDL={fried_ldl:.2f} vs Direct={ldl:.2f} "
            f"(gap={gap:+.2f}, {(ldl-fried_ldl)/fried_ldl*100:+.1f}%), LDL/ApoB={ldl_apob:.2f} mmol/g"
        )
        print(
            f"     LDL/HDL Cauchy-Schwarz r={r_cs_ldl:+.3f} (IMPOSSIBLE |r|>1) | "
            f"if TG/HDL then r={r_cs_tg:+.3f} (plausible)"
        )

    r_plac_tri = (1.24**2 + 1.96**2 - 0.53**2) / (2 * 1.24 * 1.96)
    assert r_plac_tri > 1.0
    print(f"  IMPOSSIBLE TRIANGLE INEQUALITY (Table 2 LDL-c/HDL-c Placebo):")
    print(f"    |SD_12w - SD_base| = |1.96 - 1.24| = 0.72 > SD_change = 0.53 => implied r = {r_plac_tri:+.4f} > 1.0")
    print(f"    Mean subtraction errors: Anth 1.71-1.33=0.38 != 0.18; Plac 1.70-1.34=0.36 != 0.24")


def check_tables_2_3_and_identities():
    print("\n" + "=" * 78)
    print("3. TABLES 2 & 3 EXHAUSTIVE AUDIT, HOMA-IR, INSULIN CLEARANCE, AND VARIANCE RATIO")
    print("=" * 78)
    homa_cols = [
        ("Anth Base", 6.15, 0.87, 11.55, 6.23, 3.18),
        ("Anth 12w", 6.19, 0.68, 11.14, 6.47, 3.12),
        ("Plac Base", 6.11, 0.61, 11.99, 5.90, 3.30),
        ("Plac 12w", 6.26, 0.71, 11.89, 6.90, 3.35),
    ]
    for name, fg, sfg, fi, sfi, hir in homa_cols:
        r_fg_fi = (22.5 * hir - fg * fi) / (sfg * sfi)
        assert abs(r_fg_fi) < 1.0
        print(f"  HOMA-IR {name:10s}: implied r(FG, FIns) = {r_fg_fi:+.3f} (valid)")

    rows = [
        ("HbA1c", 6.13, 0.59, 5.84, 0.49, -0.29, 0.35, True, 5.96, 0.61, 5.80, 0.61, -0.16, 0.24, True, -0.14, 0.005, 0.024),
        ("Fasting glucose", 6.15, 0.87, 6.19, 0.68, 0.04, 0.95, False, 6.11, 0.61, 6.26, 0.71, 0.15, 0.60, True, -0.11, 0.405, 0.444),
        ("2-h glucose", 9.82, 3.33, 10.55, 3.00, 0.72, 2.69, True, 8.90, 3.38, 9.46, 3.25, 0.57, 2.22, True, 0.16, 0.686, 0.112),
        ("Fasting insulin", 11.55, 6.23, 11.14, 6.47, -0.41, 5.09, False, 11.99, 5.90, 11.89, 6.90, -0.10, 3.65, False, -0.31, 0.660, 0.600),
        ("Fasting C-Peptide", 2.43, 0.98, 2.46, 0.90, 0.03, 0.70, False, 2.49, 1.01, 2.54, 0.95, 0.05, 0.58, False, -0.01, 0.913, 0.764),
        ("TC", 6.11, 1.19, 5.99, 1.24, -0.12, 1.13, False, 6.02, 1.20, 6.04, 1.26, 0.03, 0.89, False, -0.15, 0.358, 0.331),
        ("TG", 1.72, 1.02, 1.81, 1.26, 0.10, 1.03, False, 1.73, 1.24, 1.87, 1.55, 0.14, 1.26, False, -0.04, 0.820, 0.676),
        ("HDL-c", 1.47, 0.38, 1.29, 0.40, -0.17, 0.31, True, 1.46, 0.34, 1.30, 0.32, -0.16, 0.21, True, -0.02, 0.694, 0.731),
        ("LDL-c", 3.39, 0.91, 3.10, 0.69, -0.29, 0.66, True, 3.30, 0.88, 3.20, 0.79, -0.09, 0.53, False, -0.20, 0.040, 0.040),
        ("Apo A1", 1.59, 0.32, 1.60, 0.32, 0.01, 0.28, False, 1.65, 0.30, 1.56, 0.23, -0.08, 0.23, True, 0.09, 0.020, 0.058),
        ("Apo B", 1.16, 0.24, 1.08, 0.21, -0.08, 0.18, True, 1.14, 0.25, 1.13, 0.28, -0.01, 0.18, False, -0.07, 0.015, 0.010),
        ("HOMA-IR", 3.18, 1.95, 3.12, 1.94, -0.06, 1.76, False, 3.30, 1.75, 3.35, 2.09, 0.05, 1.23, False, -0.11, 0.636, 0.568),
        ("HOMA-beta", 94.87, 56.35, 84.45, 45.64, -10.41, 44.86, True, 97.54, 77.53, 89.03, 52.53, -8.51, 54.22, False, -1.91, 0.809, 0.563),
        ("AUC_Glucose", 28.82, 6.42, 30.47, 5.99, 1.65, 5.39, True, 29.11, 6.35, 29.11, 6.35, 1.68, 4.69, True, -0.02, 0.977, 0.412),
        ("AUC_Insulin", 206.66, 99.75, 235.41, 134.69, 28.76, 119.08, True, 227.34, 108.68, 255.48, 146.38, 28.14, 87.83, True, 0.61, 0.970, 0.971),
        ("AUC_C-Peptide", 26.32, 6.51, 27.05, 7.06, 0.74, 5.60, False, 27.14, 6.87, 28.30, 8.20, 1.16, 5.15, True, -0.42, 0.619, 0.524),
        ("Insulinogenic idx", 10.94, 8.96, 11.28, 8.99, 0.34, 6.21, False, 12.90, 8.68, 13.19, 9.18, 0.30, 5.95, False, 0.04, 0.964, 0.636),
        ("Insulin clearance", 7.09, 2.04, 6.47, 2.12, -0.61, 1.58, True, 6.49, 1.61, 6.15, 1.70, -0.34, 1.15, True, -0.27, 0.216, 0.625),
        ("CRP", 1.90, 1.97, 2.24, 2.70, 0.34, 2.05, False, 2.20, 2.87, 2.65, 3.72, 0.45, 3.93, False, -0.11, 0.821, 0.522),
        ("Uric Acid", 390.4, 111.1, 365.1, 115.8, -25.3, 98.3, True, 352.3, 92.8, 337.3, 103.0, -15.0, 58.9, True, -10.2, 0.426, 0.646),
        ("ALT", 21.58, 8.66, 20.40, 9.30, -1.18, 7.40, False, 23.63, 8.78, 21.01, 9.20, -2.62, 5.11, True, 1.45, 0.153, 0.387),
        ("AST", 22.05, 5.68, 23.20, 6.15, 1.15, 5.08, True, 22.78, 5.36, 22.71, 5.66, -0.07, 3.69, False, 1.22, 0.085, 0.150),
        ("Creatinine", 74.47, 20.40, 74.60, 20.64, 0.13, 7.92, False, 71.56, 20.21, 72.71, 22.17, 1.15, 8.05, False, -1.02, 0.421, 0.550),
    ]

    r_p_gt_a = 0
    sd_p_lt_a = 0
    base_sd_p_lt_a = 0
    var_ratios = []
    base_var_ratios = []
    for row in rows:
        name, ab, abs_, aw, aws, ac, acs, astar, pb, pbs, pw, pws, pc, pcs, pstar, net, pt, panc = row
        ra = (abs_**2 + aws**2 - acs**2) / (2 * abs_ * aws)
        rp = (pbs**2 + pws**2 - pcs**2) / (2 * pbs * pws)
        if rp > ra:
            r_p_gt_a += 1
        if pcs < acs:
            sd_p_lt_a += 1
        if pbs < abs_:
            base_sd_p_lt_a += 1
        var_ratios.append((pcs / acs) ** 2)
        base_var_ratios.append((pbs / abs_) ** 2)
        pa_pair = float(2 * stats.t.sf(abs(ac) / (acs / math.sqrt(80)), 79))
        pp_pair = float(2 * stats.t.sf(abs(pc) / (pcs / math.sqrt(80)), 79))
        assert (pa_pair < 0.05) == astar, f"Paired star mismatch Anth {name}"
        assert (pp_pair < 0.05) == pstar, f"Paired star mismatch Plac {name}"

    p_sign_r = stats.binomtest(r_p_gt_a, len(rows), 0.5).pvalue
    p_sign_sd = stats.binomtest(sd_p_lt_a, len(rows), 0.5).pvalue
    print(f"  LOCF FINGERPRINT: r_placebo > r_anthocyanins in {r_p_gt_a}/{len(rows)} endpoints (sign test p={p_sign_r:.6f})")
    print(f"  LOCF FINGERPRINT: SD_change(P) < SD_change(A) in {sd_p_lt_a}/{len(rows)} endpoints (p={p_sign_sd:.5f}), median Var ratio={np.median(var_ratios):.3f}")
    print(f"  NEGATIVE CONTROL: Baseline SD(P) < SD(A) in {base_sd_p_lt_a}/{len(rows)} endpoints, median Var ratio={np.median(base_var_ratios):.3f}")
    p_homa_pair = float(2 * stats.t.sf(abs(-0.06) / (1.76 / math.sqrt(80)), 79))
    print(f"  TEXT CONTRADICTION (§3.2 vs Table 3): Anth HOMA-IR change=-0.06±1.76, paired p={p_homa_pair:.4f} (NULL, contradicts 'significant reduction in insulin resistance').")
    print(f"  COPY-PASTE ERROR (Table 3 AUC_Glucose): Placebo 12w (29.11±6.35) duplicates Baseline despite Change=+1.68±4.69*.")


def check_attrition_and_locf():
    print("\n" + "=" * 78)
    print("4. CONSORT ATTRITION CONTRADICTION & EXACT LOCF DECONVOLUTION")
    print("=" * 78)
    for label, da, dp in [
        ("Text §3.1 dropouts (7 vs 13)", 7, 13),
        ("Figure 1 dropouts (3 vs 17)", 3, 17),
        ("Figure 1 non-PP (4 vs 18)", 4, 18),
    ]:
        tbl = [[da, 80 - da], [dp, 80 - dp]]
        _, p_chi, _, _ = stats.chi2_contingency(tbl, correction=False)
        _, p_fish = stats.fisher_exact(tbl)
        print(f"  {label:30s}: chi2 p={p_chi:.4f}, Fisher p={p_fish:.4f}")

    outcomes = [
        ("HbA1c (%)", -0.29, 0.35, -0.16, 0.24),
        ("LDL-c (mmol/L)", -0.29, 0.66, -0.09, 0.53),
        ("Apo A1 (g/L)", 0.01, 0.28, -0.08, 0.23),
        ("Apo B (g/L)", -0.08, 0.18, -0.01, 0.18),
    ]
    for scenario, da, dp in [
        ("Fig 1 completers (77 vs 63)", 3, 17),
        ("Fig 1 PP (76 vs 62)", 4, 18),
        ("Text completers (73 vs 67)", 7, 13),
    ]:
        print(f"\n  --- {scenario} ---")
        for name, ma, sa, mp, sp in outcomes:
            mac, sac, na = deconvolve_locf(ma, sa, 80, da)
            mpc, spc, np_ = deconvolve_locf(mp, sp, 80, dp)
            _, p_eq = stats.ttest_ind_from_stats(mac, sac, na, mpc, spc, np_, equal_var=True)
            _, p_w = stats.ttest_ind_from_stats(mac, sac, na, mpc, spc, np_, equal_var=False)
            print(f"    {name:15s}: Anth={mac:+.3f}±{sac:.3f} | Plac={mpc:+.3f}±{spc:.3f} | diff={mac-mpc:+.3f} | p_eq={p_eq:.4f}, p_w={p_w:.4f}")

    cov_a = (0.49**2 - 0.59**2 - 0.35**2) / 2
    cov_p = (0.61**2 - 0.61**2 - 0.24**2) / 2
    diff_b = 6.13 - 5.96
    beta_itt = (cov_a + cov_p) / (0.59**2 + 0.61**2)
    var_cp_itt = (0.35**2 + 0.24**2) / 2
    var_bp_itt = (0.59**2 + 0.61**2) / 2
    se_itt = math.sqrt((var_cp_itt - beta_itt**2 * var_bp_itt) * (1 / 80 + 1 / 80 + diff_b**2 / (158 * var_bp_itt)))
    p_anc_itt = float(2 * stats.t.sf(abs((-0.135 - beta_itt * diff_b) / se_itt), 157))
    print(f"\n  HbA1c Baseline-ANCOVA reconstruction (ITT unrounded net -0.135): p={p_anc_itt:.4f} (reported P_ANCOVA=0.024)")

    for label, da, dp in [("Fig 1 (77 vs 63)", 3, 17), ("Text (73 vs 67)", 7, 13)]:
        na, np_ = 80 - da, 80 - dp
        mac, sac, _ = deconvolve_locf(-0.29, 0.35, 80, da)
        mpc, spc, _ = deconvolve_locf(-0.16, 0.24, 80, dp)
        cov_ac = (79 / (na - 1)) * cov_a
        cov_pc = (79 / (np_ - 1)) * cov_p
        beta_c = ((na - 1) * cov_ac + (np_ - 1) * cov_pc) / ((na - 1) * 0.59**2 + (np_ - 1) * 0.61**2)
        adj_d = (mac - mpc) - beta_c * diff_b
        var_cp = ((na - 1) * sac**2 + (np_ - 1) * spc**2) / (na + np_ - 2)
        var_bp = ((na - 1) * 0.59**2 + (np_ - 1) * 0.61**2) / (na + np_ - 2)
        se_a = math.sqrt((var_cp - beta_c**2 * var_bp) * (1 / na + 1 / np_ + diff_b**2 / ((na + np_ - 2) * var_bp)))
        p_a = float(2 * stats.t.sf(abs(adj_d / se_a), na + np_ - 3))
        print(f"  HbA1c Baseline-ANCOVA ({label}): adj_diff={adj_d:+.4f}, se={se_a:.4f}, p={p_a:.4f}")

    best_p_hba1c_fig1_t = 1.0
    best_p_hba1c_fig1_anc = 1.0
    for m_a in np.linspace(-0.295, -0.285, 11):
        for m_p in np.linspace(-0.165, -0.155, 11):
            if round(m_a - m_p, 2) != -0.14:
                continue
            for s_a in (0.345, 0.350, 0.355):
                for s_p in (0.235, 0.240, 0.245):
                    _, p_itt = stats.ttest_ind_from_stats(m_a, s_a, 80, m_p, s_p, 80, equal_var=True)
                    if round(p_itt, 3) != 0.005:
                        continue
                    mac, sac, _ = deconvolve_locf(m_a, s_a, 80, 3)
                    mpc, spc, _ = deconvolve_locf(m_p, s_p, 80, 17)
                    _, pt = stats.ttest_ind_from_stats(mac, sac, 77, mpc, spc, 63, equal_var=True)
                    best_p_hba1c_fig1_t = min(best_p_hba1c_fig1_t, pt)
                    ca = (0.49**2 - 0.59**2 - s_a**2) / 2
                    cp = (0.61**2 - 0.61**2 - s_p**2) / 2
                    cac = (79 / 76) * ca
                    cpc = (79 / 62) * cp
                    bc = (76 * cac + 62 * cpc) / (76 * 0.59**2 + 62 * 0.61**2)
                    ad = (mac - mpc) - bc * diff_b
                    vcp = (76 * sac**2 + 62 * spc**2) / 138
                    vbp = (76 * 0.59**2 + 62 * 0.61**2) / 138
                    sea = math.sqrt((vcp - bc**2 * vbp) * (1 / 77 + 1 / 63 + diff_b**2 / (138 * vbp)))
                    pa = float(2 * stats.t.sf(abs(ad / sea), 137))
                    best_p_hba1c_fig1_anc = min(best_p_hba1c_fig1_anc, pa)

    best_p_ldl_fig1 = 1.0
    best_p_ldl_txt = 1.0
    for m_a in np.linspace(-0.295, -0.285, 11):
        for m_p in np.linspace(-0.095, -0.085, 11):
            for s_a in (0.655, 0.660, 0.665):
                for s_p in (0.525, 0.530, 0.535):
                    _, p_itt = stats.ttest_ind_from_stats(m_a, s_a, 80, m_p, s_p, 80, equal_var=True)
                    if round(p_itt, 3) != 0.040:
                        continue
                    mac, sac, _ = deconvolve_locf(m_a, s_a, 80, 3)
                    mpc, spc, _ = deconvolve_locf(m_p, s_p, 80, 17)
                    _, p1 = stats.ttest_ind_from_stats(mac, sac, 77, mpc, spc, 63, equal_var=True)
                    best_p_ldl_fig1 = min(best_p_ldl_fig1, p1)
                    mac2, sac2, _ = deconvolve_locf(m_a, s_a, 80, 7)
                    mpc2, spc2, _ = deconvolve_locf(m_p, s_p, 80, 13)
                    _, p2 = stats.ttest_ind_from_stats(mac2, sac2, 73, mpc2, spc2, 67, equal_var=True)
                    best_p_ldl_txt = min(best_p_ldl_txt, p2)

    assert best_p_ldl_fig1 > 0.05
    assert best_p_ldl_txt > 0.05
    assert best_p_hba1c_fig1_anc > 0.15
    print(f"  ROUNDING BOUNDS: HbA1c Fig 1 min p_t={best_p_hba1c_fig1_t:.4f}, min p_ANCOVA={best_p_hba1c_fig1_anc:.4f}")
    print(f"  ROUNDING BOUNDS: LDL-c Fig 1 min p_t={best_p_ldl_fig1:.4f} (>0.05), Text min p_t={best_p_ldl_txt:.4f} (>0.05)")


def check_subgroups_and_interactions():
    print("\n" + "=" * 78)
    print("5. SUPPLEMENTARY SUBGROUP CONSERVATION & SECTION 3.3 P_interaction < 0.001 AUDIT")
    print("=" * 78)
    overall = {
        "HbA1c": (-0.29, 0.35, -0.16, 0.24),
        "FG": (0.04, 0.95, 0.15, 0.60),
        "FCP": (0.03, 0.70, 0.05, 0.58),
        "AUCG": (1.65, 5.39, 1.68, 4.69),
        "AUCI": (28.76, 119.08, 28.14, 87.83),
        "AUCCP": (0.74, 5.60, 1.16, 5.15),
        "HOMA-b": (-10.41, 44.86, -8.51, 54.22),
        "LDL-c": (-0.29, 0.66, -0.09, 0.53),
        "Apo A1": (0.01, 0.28, -0.08, 0.23),
        "Apo B": (-0.08, 0.18, -0.01, 0.18),
    }

    claimed_p_int_001 = [
        ("S6 FG>=5.6", "HbA1c", 60, -0.30, 0.38, 66, -0.17, 0.24, 20, -0.26, 0.24, 14, -0.11, 0.27),
        ("S6 FG>=5.6", "FG", 60, -0.23, 0.83, 66, 0.10, 0.60, 20, 0.86, 0.83, 14, 0.37, 0.60),
        ("S6 FG>=5.6", "2h-CP", 60, 0.27, 2.41, 66, 1.16, 2.33, 20, 1.35, 3.47, 14, -0.64, 2.54),
        ("S6 FG>=5.6", "LDL-c", 60, -0.36, 0.69, 66, -0.07, 0.57, 20, -0.08, 0.56, 14, -0.21, 0.25),
        ("S6 FG>=5.6", "Apo B", 60, -0.08, 0.19, 66, 0.01, 0.18, 20, -0.06, 0.17, 14, -0.09, 0.15),
        ("S7 TG>=1.7", "HbA1c", 28, -0.38, 0.37, 29, -0.17, 0.23, 52, -0.24, 0.33, 51, -0.15, 0.26),
        ("S7 TG>=1.7", "FCP", 28, -0.30, 0.73, 29, 0.08, 0.62, 52, 0.22, 0.61, 51, 0.03, 0.57),
        ("S7 TG>=1.7", "2h-CP", 28, 0.21, 2.97, 29, 1.83, 2.43, 52, 0.71, 2.61, 51, 0.28, 2.30),
        ("S7 TG>=1.7", "AUCG", 28, 0.43, 5.76, 29, 3.09, 5.26, 52, 2.31, 5.12, 51, 0.87, 4.18),
        ("S7 TG>=1.7", "AUCI", 28, -1.40, 105.88, 29, 50.31, 84.44, 52, 44.99, 123.54, 51, 15.54, 88.03),
        ("S7 TG>=1.7", "AUCCP", 28, -0.79, 5.03, 29, 2.48, 4.60, 52, 1.56, 5.77, 51, 0.41, 5.34),
        ("S10 HOMAb", "HbA1c", 41, -0.31, 0.33, 39, -0.12, 0.26, 39, -0.27, 0.36, 41, -0.19, 0.22),
        ("S10 HOMAb", "FG", 41, 0.36, 0.87, 39, 0.02, 0.48, 39, -0.29, 0.93, 41, 0.27, 0.68),
        ("S10 HOMAb", "Apo A1", 41, 0.06, 0.28, 39, -0.08, 0.18, 39, -0.04, 0.27, 41, -0.09, 0.27),
        ("S9 HOMAIR", "HbA1c", 39, -0.37, 0.37, 41, -0.17, 0.26, 41, -0.22, 0.31, 39, -0.14, 0.23),
        ("S9 HOMAIR", "LDL-c", 39, -0.30, 0.51, 41, -0.04, 0.58, 41, -0.28, 0.79, 39, -0.15, 0.47),
        ("S9 HOMAIR", "Apo B", 39, -0.07, 0.16, 41, 0.02, 0.21, 41, -0.08, 0.20, 39, -0.04, 0.14),
    ]

    fail_001 = 0
    fail_005 = 0
    max_cons_err = 0.0
    for grp, var, na1, ma1, sa1, np1, mp1, sp1, na2, ma2, sa2, np2, mp2, sp2 in claimed_p_int_001:
        diff, p_anova, p_het = interaction_2x2(na1, ma1, sa1, np1, mp1, sp1, na2, ma2, sa2, np2, mp2, sp2)
        if p_anova >= 0.001:
            fail_001 += 1
        if p_anova >= 0.05:
            fail_005 += 1
        cons_str = ""
        if var in overall:
            oam, oas, opm, ops = overall[var]
            cam, cas = combine_strata(na1, ma1, sa1, na2, ma2, sa2)
            cpm, cps = combine_strata(np1, mp1, sp1, np2, mp2, sp2)
            err = max(abs(cam - oam), abs(cas - oas), abs(cpm - opm), abs(cps - ops))
            max_cons_err = max(max_cons_err, err)
            cons_str = f"cons_err={err:.4f}"
        print(f"  {grp:11s} {var:7s}: P_int(ANOVA)={p_anova:.4f}, P_int(het)={p_het:.4f} | {cons_str}")

    assert fail_001 == 16
    assert fail_005 == 9
    assert max_cons_err < 0.01
    print(f"  SUMMARY: {fail_001}/17 claimed P_interaction<0.001 fail p<0.001; {fail_005}/17 are not even p<0.05!")
    print(f"  DATA AUTHENTICITY: Max subgroup-to-overall conservation error = {max_cons_err:.4f} (real N=160 dataset).")
    print(f"  DIRECTION INVERSION (§3.3 vs Table S10): Text claims HbA1c & Apo A1 improved in HOMA-b < 89.04,")
    print(f"    but Table S10 significant p-values (0.006, 0.011) are in HOMA-b >= 89.04 (not < 89.04: p=0.234, 0.424).")
    print(f"  HEADER TYPO (Table S10): Placebo header prints n=38 + n=41 = 79; conservation proves true n=39 + n=41 = 80.")


def check_fdr():
    print("\n" + "=" * 78)
    print("6. BENJAMINI-HOCHBERG FDR CHECK (DECLARED FDR = 0.20)")
    print("=" * 78)
    p_anc_24 = [
        0.024, 0.444, 0.112, 0.600, 0.764, 0.331, 0.676, 0.731, 0.040, 0.058, 0.010, 0.491,
        0.568, 0.563, 0.412, 0.971, 0.524, 0.636, 0.625, 0.522, 0.646, 0.387, 0.150, 0.550,
    ]
    names_24 = [
        "HbA1c", "FG", "2hG", "FIns", "FCP", "TC", "TG", "HDL", "LDL", "ApoA1", "ApoB", "LDL/HDL",
        "HOMA-IR", "HOMA-b", "AUCG", "AUCI", "AUCCP", "IGI", "IC", "CRP", "UA", "ALT", "AST", "Cr",
    ]
    order = np.argsort(p_anc_24)
    n_pass_24 = 0
    for rank, idx in enumerate(order[:4], 1):
        q = p_anc_24[idx] * 24 / rank
        if q <= 0.20:
            n_pass_24 += 1
        print(f"  All 24 ANCOVA rank {rank}: {names_24[idx]:6s} p={p_anc_24[idx]:.3f}, BH_q(m=24)={q:.3f}, BH_q(m=12)={p_anc_24[idx]*12/rank:.3f}")
    assert n_pass_24 == 0
    print("  NOTE: 0/24 ANCOVA endpoints survive BH FDR=0.20 across all 24 endpoints (Tables 2+3),")
    print("        but all 4 survive BH FDR=0.20 if applied solely within Table 2 (m=12).")


if __name__ == "__main__":
    check_table1()
    check_lipids_and_ratios()
    check_tables_2_3_and_identities()
    check_attrition_and_locf()
    check_subgroups_and_interactions()
    check_fdr()
    print("\nALL VERIFICATION CHECKS COMPLETED SUCCESSFULLY (EXIT 0).")
