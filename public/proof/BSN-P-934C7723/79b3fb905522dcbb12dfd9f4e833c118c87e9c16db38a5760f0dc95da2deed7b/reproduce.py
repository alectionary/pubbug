import math
from scipy import stats

N_COLCH = 120
N_PLACEBO = 129

TABLE2_ROWS = [
    ("Total MACE (text HR 1.64)", 8, 28, 1.64, 1.31, 2.05, 0.001),
    ("ACS", 4, 25, 1.82, 1.49, 2.23, 0.0005),
    ("STEMI", 0, 3, 1.95, 1.72, 2.20, 0.093),
    ("NSTEMI", 2, 8, 1.58, 1.13, 2.20, 0.069),
    ("UA", 2, 14, 1.77, 1.41, 2.22, 0.003),
    ("DHF", 0, 1, 1.93, 1.71, 2.18, 0.334),
    ("Death (any/CV)", 4, 2, 0.63, 0.20, 1.99, 0.359),
]


def spss_wrong_axis_placebo_cohort(e_colch, e_placebo):
    a = e_placebo
    b = e_colch
    c = N_PLACEBO - e_placebo
    d = N_COLCH - e_colch
    p_pl_given_ev = a / (a + b)
    p_pl_given_no = c / (c + d)
    ratio = p_pl_given_ev / p_pl_given_no
    se_ln = math.sqrt((b / (a * (a + b)) if a > 0 else 0.0) + (d / (c * (c + d))))
    ci_lo = ratio * math.exp(-1.959964 * se_ln)
    ci_hi = ratio * math.exp(1.959964 * se_ln)
    return ratio, ci_lo, ci_hi


def main():
    print("Akrami et al. (2021) BMC Cardiovasc Disord 21:583 (DOI: 10.1186/s12872-021-02393-9)")
    print("Pillar 1: Table 2 component HRs and text primary HR match SPSS 'For cohort Group = Placebo'")
    for label, e1, e2, rep_hr, rep_lo, rep_hi, rep_p in TABLE2_ROWS:
        rr_spss, lo_s, hi_s = spss_wrong_axis_placebo_cohort(e1, e2)
        true_rr_c_vs_p = (e1 / N_COLCH) / (e2 / N_PLACEBO) if e2 > 0 else float("inf")
        _, p_chi2, _, _ = stats.chi2_contingency([[e1, N_COLCH - e1], [e2, N_PLACEBO - e2]], correction=False)
        _, p_fish = stats.fisher_exact([[e1, N_COLCH - e1], [e2, N_PLACEBO - e2]])
        assert abs(rr_spss - rep_hr) <= 0.012, (label, rr_spss, rep_hr)
        assert abs(lo_s - rep_lo) <= 0.015 and abs(hi_s - rep_hi) <= 0.015, (label, lo_s, hi_s, rep_lo, rep_hi)
        print(
            f"  {label:26s} | {e1:2d}/{N_COLCH} vs {e2:2d}/{N_PLACEBO} | "
            f"Published HR={rep_hr:.2f} ({rep_lo:.2f}-{rep_hi:.2f}) P={rep_p} | "
            f"SPSS_Placebo={rr_spss:.3f} ({lo_s:.2f}-{hi_s:.2f}) | "
            f"True RR(C/P)={true_rr_c_vs_p:.3f} chi2={p_chi2:.4f} fisher={p_fish:.4f}"
        )

    print("\nPillar 2: Mortality direction inverted vs Conclusion ('survival rates significantly improved')")
    mort_c = 4 / N_COLCH
    mort_p = 2 / N_PLACEBO
    rr_death = mort_c / mort_p
    _, p_death_chi2, _, _ = stats.chi2_contingency([[4, N_COLCH - 4], [2, N_PLACEBO - 2]], correction=False)
    _, p_death_fish = stats.fisher_exact([[4, N_COLCH - 4], [2, N_PLACEBO - 2]])
    assert rr_death > 2.0 and p_death_chi2 > 0.35
    print(f"  Deaths: 4/120 ({mort_c*100:.2f}%) Colchicine vs 2/129 ({mort_p*100:.2f}%) Placebo -> RR={rr_death:.2f}, chi2 P={p_death_chi2:.4f}, Fisher P={p_death_fish:.4f}")

    print("\nPillar 3: Table 1 baseline p-value and complementary percentage contradictions")
    _, p_male_chi2, _, _ = stats.chi2_contingency([[86, 34], [87, 42]], correction=False)
    _, p_male_fish = stats.fisher_exact([[86, 34], [87, 42]])
    assert abs(p_male_chi2 - 0.4695) < 0.001
    print(f"  Male sex (86/120 vs 87/129): published P=0.939 vs exact chi2 P={p_male_chi2:.4f}, Fisher P={p_male_fish:.4f}")
    print(f"  Placebo admission STEMI 64/129 = {64/129*100:.2f}% (published 50.4%); NSTEMI+UA 65/129 = {65/129*100:.2f}% (published 49.6%)")
    _, p_stemi_adm, _, _ = stats.chi2_contingency([[64, 56], [64, 65]], correction=False)
    print(f"  Complementary 2x2 STEMI vs NSTEMI+UA exact chi2 P={p_stemi_adm:.4f} (published 0.557 and 0.642 on same table)")

    print("\nPillar 4: Sample size and ITT contradictions")
    assert 122 + 129 == 251 and 251 != 249
    print(f"  Randomized sum: 122 + 129 = 251 != 249 stated in text; 2 dropouts excluded from 'intention-to-treat' Table 2")
    print(f"  GI adverse effects in Placebo: 3/129 = {3/129*100:.2f}% (published 2.5% = 3/120)")
    print("ALL ASSERTIONS PASSED")


if __name__ == "__main__":
    main()
