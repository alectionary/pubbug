#!/usr/bin/env python3
import math
import sys
import xml.etree.ElementTree as ET
from pathlib import Path
from scipy import stats


BASE_DIR = Path("/Users/donncha/.t3/scratch/2026-12-16-run-a-scan-to-find-fdb11c3f/deep_audit/jcm_3348")
XML_PATH = BASE_DIR / "PMC7603188.1.xml"


def verify_xml_presence():
    assert XML_PATH.exists(), f"Missing XML file: {XML_PATH}"
    tree = ET.parse(XML_PATH)
    root = tree.getroot()
    tables = root.findall(".//table-wrap")
    assert len(tables) == 6, f"Expected 6 table-wrap elements, got {len(tables)}"
    return root


def audit_table3():
    print("=" * 72)
    print("AUDIT 1: TABLE 3 BASELINE DEMOGRAPHICS (n1=84 TAU+NAT-FM, n2=85 TAU)")
    print("=" * 72)
    n1, n2 = 84, 85
    n_tot = n1 + n2

    cont_rows = [
        ("Age", 54.12, 8.62, 53.15, 9.06, 0.32, 0.57),
        ("BMI", 27.65, 5.49, 26.75, 5.75, 0.48, 0.62),
        ("Years of illness", 19.61, 11.99, 16.75, 9.74, 2.92, 0.08),
    ]
    all_p = []
    for name, m1, s1, m2, s2, rep_stat, rep_p in cont_rows:
        sp = math.sqrt(((n1 - 1) * s1**2 + (n2 - 1) * s2**2) / (n1 + n2 - 2))
        t_val = (m1 - m2) / (sp * math.sqrt(1.0 / n1 + 1.0 / n2))
        f_val = t_val**2
        p_val = 2.0 * stats.t.sf(abs(t_val), n1 + n2 - 2)
        p_if_t = 2.0 * stats.t.sf(abs(rep_stat), n1 + n2 - 2)
        p_if_f = stats.f.sf(rep_stat, 1, n1 + n2 - 2)
        all_p.append((name, p_val))
        print(
            f"[CONT] {name:18s}: rep={rep_stat:5.2f} (p={rep_p:.2f}) | "
            f"calc t={t_val:.3f}, F={f_val:.3f} (p={p_val:.4f}) | "
            f"p_if_t={p_if_t:.4f}, p_if_F={p_if_f:.4f}"
        )

    cat_rows = [
        ("Gender (women)", 82, 97.60, 85, 100.0, 0.74, 0.39, 99),
        ("Married or in couple", 57, 67.8, 43, 50.6, 10.41, 0.34, 59),
        ("Cohabitating", 38, 44.2, 69, 81.2, 1.84, 0.39, 63),
        ("Secondary studies", 38, 45.3, 46, 54.7, 7.45, 0.15, 50),
        ("Labor assets", 43, 52.0, 40, 48.0, 18.52, 0.09, 50),
        ("Disability in process", 30, 36.0, 54, 64.0, 1.13, 0.29, 50),
        ("Chronic fatigue", 71, 84.6, 72, 85.3, 0.32, 0.59, 85),
        ("Multiple chem sens", 30, 35.8, 25, 29.0, 1.72, 0.17, 32),
        ("Irritable bowel synd", 38, 45.9, 39, 46.3, 0.08, 0.70, 46),
        ("Migraines", 50, 59.0, 49, 57.8, 0.07, 0.92, 58),
        ("Mix >2 medications", 27, 32.9, 41, 47.7, 4.71, 0.41, 40),
    ]
    impossibilities = []
    for name, k1, pct1, k2, pct2, rep_chi2, rep_p, prose_pct in cat_rows:
        tbl = [[k1, n1 - k1], [k2, n2 - k2]]
        chi2_no, p_no, _, _ = stats.chi2_contingency(tbl, correction=False)
        chi2_y, p_y, _, _ = stats.chi2_contingency(tbl, correction=True)
        _, p_fish = stats.fisher_exact(tbl)
        all_p.append((name, p_fish))
        tot_pct = 100.0 * (k1 + k2) / n_tot
        col1, col2 = 100.0 * k1 / n1, 100.0 * k2 / n2
        row1, row2 = 100.0 * k1 / (k1 + k2), 100.0 * k2 / (k1 + k2)
        imp_n1 = k1 / (pct1 / 100.0)
        imp_n2 = k2 / (pct2 / 100.0)
        collapsed_violation = rep_chi2 < chi2_no and p_no < 0.01
        if collapsed_violation:
            impossibilities.append((name, rep_chi2, rep_p, chi2_no, p_no, p_fish))
        tag = " *** IMPOSSIBLE (rep chi2 < 2x2 lower bound) ***" if collapsed_violation else ""
        print(
            f"[CAT ] {name:21s}: {k1:2d}({pct1:5.2f}%) vs {k2:2d}({pct2:5.2f}%) | "
            f"col%={col1:5.2f}/{col2:5.2f} row%={row1:5.2f}/{row2:5.2f} impN={imp_n1:4.1f}/{imp_n2:4.1f} "
            f"tot%={tot_pct:4.1f}(prose:{prose_pct}%)"
        )
        print(
            f"       rep chi2={rep_chi2:5.2f} (p={rep_p:.2f}) | "
            f"2x2 chi2={chi2_no:5.2f} (p={p_no:.2e}), Yates={chi2_y:5.2f} (p={p_y:.2e}), Fisher p={p_fish:.2e}{tag}"
        )

    assert len(impossibilities) == 2, f"Expected 2 collapsing-inequality impossibilities, got {len(impossibilities)}"

    min_cohab_chi2 = 1e9
    for a_tot in range(84, 88):
        for b_tot in range(84, 87):
            if abs(100.0 * 38 / a_tot - 44.2) <= 1.2 and abs(100.0 * 69 / b_tot - 81.2) <= 1.2:
                c2, _, _, _ = stats.chi2_contingency([[38, a_tot - 38], [69, b_tot - 69]], correction=False)
                min_cohab_chi2 = min(min_cohab_chi2, c2)
    assert min_cohab_chi2 > 22.0, f"Unexpected Cohabitating sensitivity lower bound: {min_cohab_chi2}"

    chi2_comb = -2.0 * sum(math.log(p) for _, p in all_p)
    df_comb = 2 * len(all_p)
    p_comb = stats.chi2.sf(chi2_comb, df_comb)
    p_cohab = [p for n, p in all_p if n == "Cohabitating"][0]
    p_disab = [p for n, p in all_p if n == "Disability in process"][0]
    chi2_pair = -2.0 * (math.log(p_cohab) + math.log(p_disab))
    p_pair = stats.chi2.sf(chi2_pair, 4)
    print(f"\nCohabitating min chi2 within +-1.2% of printed percentages: {min_cohab_chi2:.2f} (reported 1.84)")
    print(f"Fisher combined across 14 Table 3 variables: chi2({df_comb})={chi2_comb:.2f}, p={p_comb:.3e}")
    print(f"Fisher combined (Cohabitating + Disability): chi2(4)={chi2_pair:.2f}, p={p_pair:.3e}")
    assert p_comb < 1e-5
    assert p_pair < 1e-7


def audit_tables4_and_5():
    print("\n" + "=" * 72)
    print("AUDIT 2: TABLES 4 & 5 OUTCOMES / PROCESS VARIABLES & COHEN'S d INFLATION")
    print("=" * 72)
    rows = [
        ("T4", "FIQR", "6w", 73.21, 14.72, 73.07, 13.79, 69.68, 13.36, 58.78, 18.70, 1.13, -5.29, -10.96, -15.04, -6.88),
        ("T4", "FIQR", "post", 73.21, 14.72, 73.07, 13.79, 69.18, 17.88, 50.69, 18.05, 1.83, -8.16, -18.07, -22.43, -13.72),
        ("T4", "VAS PAIN", "6w", 7.80, 1.61, 7.74, 1.52, 7.52, 1.59, 6.78, 1.99, 0.66, -3.02, -0.77, -1.28, -0.27),
        ("T4", "VAS PAIN", "post", 7.80, 1.61, 7.74, 1.52, 7.47, 1.79, 5.60, 1.98, 5.62, -6.53, -1.79, -2.33, -1.25),
        ("T4", "VAS FATIGUE", "6w", 7.76, 1.91, 7.61, 1.89, 7.32, 2.09, 5.98, 2.10, 0.77, -3.10, -1.26, -2.06, -0.46),
        ("T4", "VAS FATIGUE", "post", 7.76, 1.91, 7.61, 1.89, 7.08, 2.34, 5.58, 2.00, 0.93, -3.87, -1.53, -2.31, -0.75),
        ("T4", "HADS-A", "6w", 13.13, 4.22, 13.95, 3.80, 12.35, 4.07, 11.03, 4.25, 0.99, -4.52, -2.20, -3.16, -1.24),
        ("T4", "HADS-A", "post", 13.13, 4.22, 13.95, 3.80, 12.68, 4.63, 10.16, 4.19, 1.59, -7.08, -3.51, -4.48, -2.53),
        ("T4", "HADS-D", "6w", 11.49, 4.64, 11.27, 3.71, 11.22, 5.02, 9.66, 4.47, 0.49, -2.23, -1.10, -2.07, -0.13),
        ("T4", "HADS-D", "post", 11.49, 4.64, 11.27, 3.71, 11.67, 5.18, 8.18, 4.42, 1.45, -6.40, -3.37, -4.41, -2.34),
        ("T4", "SF-36", "6w", 26.04, 18.11, 27.03, 18.85, 28.24, 17.38, 35.09, 20.47, 0.53, 2.41, 5.51, 1.00, 10.02),
        ("T4", "SF-36", "post", 26.04, 18.11, 27.03, 18.85, 25.07, 15.86, 43.42, 20.92, 1.59, 7.01, 17.15, 12.34, 21.96),
        ("T4", "PANAS-PA", "6w", 12.26, 4.38, 11.95, 5.79, 12.20, 4.30, 12.81, 5.39, 0.19, 1.00, 0.79, -0.77, 2.35),
        ("T4", "PANAS-PA", "post", 12.26, 4.38, 11.95, 5.79, 13.01, 4.03, 14.11, 4.28, 0.40, 2.07, 1.68, 0.08, 3.27),
        ("T4", "PANAS-NA", "6w", 14.34, 5.81, 13.84, 6.08, 13.94, 5.13, 13.22, 4.83, 0.13, -0.37, -0.29, -1.87, 1.28),
        ("T4", "PANAS-NA", "post", 14.34, 5.81, 13.84, 6.08, 14.95, 4.50, 13.12, 4.24, 0.28, -1.38, -1.14, -2.75, 0.48),
        ("T4", "RSES", "6w", 15.41, 3.57, 16.03, 3.36, 15.48, 2.57, 16.60, 2.70, 0.37, 1.23, 0.68, -0.40, 1.75),
        ("T4", "RSES", "post", 15.41, 3.57, 16.03, 3.36, 16.25, 3.45, 16.53, 2.25, 0.03, -0.24, -0.13, -1.20, 0.94),
        ("T4", "PSS", "6w", 8.88, 2.15, 8.93, 2.31, 8.81, 1.90, 7.91, 1.87, 0.43, -1.88, -0.77, -1.57, 0.04),
        ("T4", "PSS", "post", 8.88, 2.15, 8.93, 2.31, 8.88, 2.20, 8.00, 1.87, 0.37, -1.66, -0.67, -1.47, 0.12),
        ("T5", "TSK", "6w", 29.92, 7.58, 29.23, 7.40, 25.59, 6.46, 21.36, 6.83, 1.18, -5.35, -4.73, -6.47, -2.98),
        ("T5", "TSK", "post", 29.92, 7.58, 29.23, 7.40, 28.00, 7.44, 17.95, 4.97, 2.20, -9.65, -9.15, -11.01, -7.28),
        ("T5", "PCS", "6w", 27.72, 12.65, 27.04, 11.33, 26.72, 13.25, 17.83, 9.56, 1.21, -5.53, -7.30, -9.90, -4.70),
        ("T5", "PCS", "post", 27.72, 12.65, 27.04, 11.33, 27.49, 13.35, 13.53, 8.87, 2.03, -8.93, -12.56, -15.33, -9.80),
        ("T5", "PPCS", "6w", 25.05, 7.84, 23.77, 7.98, 25.35, 8.22, 27.50, 8.08, 0.72, 3.44, 3.73, 1.59, 5.86),
        ("T5", "PPCS", "post", 25.05, 7.84, 23.77, 7.98, 24.57, 8.50, 28.67, 8.62, 1.20, 5.47, 6.17, 3.95, 8.38),
        ("T5", "CERQ Acc", "6w", 6.46, 2.33, 6.19, 2.27, 6.28, 2.37, 7.02, 2.12, 0.47, 2.28, 0.93, 0.13, 1.73),
        ("T5", "CERQ Acc", "post", 6.46, 2.33, 6.19, 2.27, 6.77, 2.28, 7.47, 2.15, 0.53, 2.52, 1.04, 0.23, 1.84),
        ("T5", "CERQ SelfB", "6w", 5.14, 2.39, 4.47, 2.26, 4.63, 2.01, 4.24, 2.09, 0.12, 1.14, 0.40, -0.29, 1.08),
        ("T5", "CERQ SelfB", "post", 5.14, 2.39, 4.47, 2.26, 4.43, 2.13, 3.74, 1.96, 0.14, 0.03, 0.01, -0.68, 0.70),
        ("T5", "CERQ Rum", "6w", 6.45, 2.33, 5.89, 2.11, 5.80, 2.21, 5.36, 2.06, 0.03, 0.30, 0.11, -0.60, 0.82),
        ("T5", "CERQ Rum", "post", 6.45, 2.33, 5.89, 2.11, 5.84, 2.48, 4.70, 2.10, 0.47, -1.60, -0.59, -1.32, 0.13),
        ("T5", "CERQ Refoc", "6w", 4.48, 1.94, 4.26, 1.92, 4.70, 1.99, 5.19, 2.11, 0.52, 2.50, 0.80, 0.17, 1.42),
        ("T5", "CERQ Refoc", "post", 4.48, 1.94, 4.26, 1.92, 4.77, 2.13, 5.82, 2.20, 0.99, 4.49, 1.47, 0.83, 2.11),
        ("T5", "CERQ Plan", "6w", 5.58, 2.11, 5.41, 2.20, 5.63, 2.17, 6.38, 2.00, 0.58, 2.71, 0.98, 0.27, 1.70),
        ("T5", "CERQ Plan", "post", 5.58, 2.11, 5.41, 2.20, 5.28, 2.23, 6.40, 2.11, 0.83, 3.76, 1.38, 0.65, 2.11),
        ("T5", "CERQ PosR", "6w", 5.12, 2.11, 4.96, 2.42, 4.80, 1.77, 6.07, 2.26, 0.92, 4.17, 1.44, 0.76, 2.11),
        ("T5", "CERQ PosR", "post", 5.12, 2.11, 4.96, 2.42, 4.67, 2.23, 6.42, 2.28, 1.42, 6.27, 2.19, 1.50, 2.87),
        ("T5", "CERQ Persp", "6w", 5.45, 2.25, 5.45, 2.23, 5.52, 2.08, 6.03, 2.14, 0.17, 0.79, 0.27, -0.40, 0.93),
        ("T5", "CERQ Persp", "post", 5.45, 2.25, 5.45, 2.23, 5.23, 1.95, 6.46, 2.51, 0.71, 3.15, 1.12, 0.42, 1.81),
        ("T5", "CERQ Cat", "6w", 5.34, 2.37, 5.27, 2.17, 4.87, 2.07, 4.09, 1.83, 0.47, -2.04, -0.65, -1.27, -0.02),
        ("T5", "CERQ Cat", "post", 5.34, 2.37, 5.27, 2.17, 5.04, 2.21, 3.70, 1.72, 0.85, -3.64, -1.18, -1.82, -0.54),
        ("T5", "CERQ Blame", "6w", 3.45, 2.16, 3.42, 2.20, 3.20, 1.65, 2.97, 1.62, 0.14, -1.23, -0.34, -0.88, 0.20),
        ("T5", "CERQ Blame", "post", 3.45, 2.16, 3.42, 2.20, 3.20, 1.70, 3.02, 1.72, 0.11, -0.50, -0.14, -0.69, 0.41),
    ]

    sig_inflations_morris = []
    sig_inflations_post = []
    sqrt2_matches = 0
    sig_post_count = 0

    for tbl, name, tp, c0, sc0, t0, st0, c1, sc1, t1, st1, d_rep, t_val, B, lo, hi in rows:
        sd_pre = math.sqrt((sc0**2 + st0**2) / 2.0)
        sd_post = math.sqrt((sc1**2 + st1**2) / 2.0)
        d_post = abs(t1 - c1) / sd_post
        d_morris = abs((t1 - t0) - (c1 - c0)) / sd_pre
        n1_eff, n2_eff = (74, 85) if tp == "post" else (79, 85)
        d_wrong_formula = abs(t_val) * math.sqrt(2.0 * (1.0 / n1_eff + 1.0 / n2_eff))
        se_ci = (hi - lo) / (2.0 * 1.96)
        se_bt = abs(B / t_val) if t_val != 0 else 0.0
        assert abs(se_ci - se_bt) / max(se_ci, 1e-6) < 0.08, f"B/t/CI mismatch in {name} {tp}"

        if abs(t_val) >= 2.0 and not (name == "VAS PAIN" and tp == "post"):
            sig_inflations_morris.append(d_rep / d_morris)
            sig_inflations_post.append(d_rep / d_post)
            if tp == "post":
                sig_post_count += 1
                if abs(d_rep - d_wrong_formula) <= 0.08:
                    sqrt2_matches += 1
        if abs(t_val) >= 3.0 or (name == "VAS PAIN" and tp == "post"):
            print(
                f"{tbl} {name:11s} {tp:4s}: d_rep={d_rep:5.2f} | d_post={d_post:4.2f} "
                f"| d_morris={d_morris:4.2f} | t*sqrt(2*(1/n1+1/n2))={d_wrong_formula:4.2f} "
                f"| ratio_vs_morris={d_rep/d_morris:.2f}x"
            )

    mean_inf_morris = sum(sig_inflations_morris) / len(sig_inflations_morris)
    mean_inf_post = sum(sig_inflations_post) / len(sig_inflations_post)
    print(f"\nAcross {len(sig_inflations_morris)} significant rows (excl. VAS PAIN post d=5.62):")
    print(f"  Mean inflation over Morris baseline-SD d (claimed in Sec 2.6): {mean_inf_morris:.2f}x (+{(mean_inf_morris-1)*100:.1f}%)")
    print(f"  Mean inflation over unadjusted post-treatment Cohen's d:       {mean_inf_post:.2f}x (+{(mean_inf_post-1)*100:.1f}%)")
    print(f"  Post-treatment significant rows matching |t|*sqrt(2*(1/n1+1/n2)) within +-0.08: {sqrt2_matches}/{sig_post_count}")
    assert mean_inf_morris > 1.50
    assert sqrt2_matches >= 10


def audit_section35_nnt():
    print("\n" + "=" * 72)
    print("AUDIT 3: SECTION 3.5 NNT & HIDDEN ATTRITION vs FIGURE 1 CONSORT")
    print("=" * 72)
    configs = [
        ("Implied by paper (n1=57, n2=75)", 57, 75),
        ("Figure 1 Completers (n1=74, n2=85)", 74, 85),
        ("Figure 1 ITT (n1=84, n2=85)", 84, 85),
    ]
    for label, n1, n2 in configs:
        p1, p2 = 38.0 / n1, 15.0 / n2
        arr = p1 - p2
        se = math.sqrt(p1 * (1.0 - p1) / n1 + p2 * (1.0 - p2) / n2)
        lo, hi = arr - 1.96 * se, arr + 1.96 * se
        nnt, nnt_lo, nnt_hi = 1.0 / arr, 1.0 / hi, 1.0 / lo
        print(
            f"{label:35s}: p1={100*p1:5.2f}%, p2={100*p2:5.2f}%, "
            f"ARR={100*arr:5.2f}% (95% CI {100*lo:.1f} to {100*hi:.1f}), "
            f"NNT={nnt:.2f} (95% CI {nnt_lo:.1f}-{nnt_hi:.1f})"
        )
        if (n1, n2) == (57, 75):
            assert round(100 * p1, 1) == 66.7
            assert round(100 * p2, 1) == 20.0
            assert round(100 * arr, 1) == 46.7
            assert round(100 * lo, 1) == 31.4
            assert round(100 * hi, 1) == 61.9
            assert round(nnt_lo, 1) == 1.6
            assert round(nnt_hi, 1) == 3.2

    assert round(100.0 * 1 / 74, 1) == 1.4 or abs(100.0 * 1 / 74 - 1.35) < 0.01
    assert round(100.0 * 6 / 74, 1) == 8.1
    print(f"Next sentence in Sec 3.5: 1/74={100/74:.2f}% (rep 1.3%), 6/74={600/74:.2f}% (rep 8.1%) -> uses n1=74, NOT n1=57!")

    d_age_resp = (55.87 - 51.11) / math.sqrt((6.81**2 + 9.31**2) / 2.0)
    print(f"Responder vs non-responder Age d={d_age_resp:.3f} (text claims all d <= 0.49)")
    assert d_age_resp > 0.55


def audit_table6_and_s1():
    print("\n" + "=" * 72)
    print("AUDIT 4: TABLE 6 MEDIATION & SUPPLEMENTARY TABLE S1")
    print("=" * 72)
    valid_n_s1 = []
    for n in range(50, 175):
        df = n - 2
        r05 = stats.t.ppf(0.975, df) / math.sqrt(stats.t.ppf(0.975, df) ** 2 + df)
        r001 = stats.t.ppf(0.9995, df) / math.sqrt(stats.t.ppf(0.9995, df) ** 2 + df)
        if 0.19 < r05 <= 0.20 and 0.30 < r001 <= 0.32:
            valid_n_s1.append(n)
    print(f"Table S1 exact N pinned by r=0.19(ns)/0.20(*) and r=0.30(*)/0.32(**): N in {valid_n_s1}")
    assert min(valid_n_s1) >= 100 and max(valid_n_s1) <= 110
    assert min(valid_n_s1) > 84

    for med, a, se, r2 in [
        ("TSK", -5.39, 1.19, 0.17),
        ("PPCS", 7.50, 1.46, 0.21),
        ("CERQ PosR", 1.91, 0.41, 0.17),
    ]:
        t2 = (a / se) ** 2
        df_imp = t2 * (1.0 - r2) / r2
        n_imp = df_imp + 2.0
        print(f"Table 6 {med:10s}: a={a:6.2f}, SE={se:.2f}, R2={r2:.2f} -> implied N={n_imp:.1f}")
        assert 95.0 <= n_imp <= 115.0

    hads_d_prod_printed = 5.40 * (-0.16)
    hads_d_prod_750 = 7.50 * (-0.16)
    print(
        f"Table 6 HADS-D M2(PPCS): printed a2=5.40 (other 5 models: 7.50), b2=-0.16 -> "
        f"5.40*-0.16={hads_d_prod_printed:.2f} vs Boot_rep=-1.17 (7.50*-0.16={hads_d_prod_750:.2f})"
    )
    assert abs(hads_d_prod_printed - (-1.17)) > 0.25
    assert abs(hads_d_prod_750 - (-1.17)) < 0.05
    print("Table S1 vs Table 6 sign contradiction: r(TSK, HADS-D)=-0.41** vs Table 6 b1=+0.13 (p=0.008)")


def main():
    verify_xml_presence()
    audit_table3()
    audit_tables4_and_5()
    audit_section35_nnt()
    audit_table6_and_s1()
    print("\nALL FORENSIC VERIFICATION CHECKS PASSED (EXIT 0).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
