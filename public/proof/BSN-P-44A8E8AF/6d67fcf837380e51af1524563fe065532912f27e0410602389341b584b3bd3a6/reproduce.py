#!/usr/bin/env python3
import math
import numpy as np
from scipy import stats


def main():
    n1, n2 = 45, 45

    t2_rows = [
        ("Sore throat PO 1 h", 31, 22, 0.001, True, 0.0859, 0.0538),
        ("Sore throat PO 24 h", 23, 17, 0.012, False, 0.2888, 0.2031),
        ("Sore throat PO 48 h", 11, 3, 0.023, False, 0.0389, 0.0200),
        ("Hoarseness PO 1 h", 26, 4, 0.001, True, 1.15e-6, 1.01e-6),
        ("Hoarseness PO 24 h", 13, 3, 0.001, True, 0.0113, 0.0058),
        ("Hoarseness PO 48 h", 6, 0, 0.002, False, 0.0262, 0.0112),
        ("Numbness PO 1 h", 1, 3, 0.738, False, 0.6164, 0.3063),
        ("Numbness PO 24 h", 1, 0, 0.085, False, 1.0000, 0.3146),
    ]

    impossible = 0
    for name, a, b, rep, is_lt, exp_f2, exp_chi in t2_rows:
        tab = np.array([[a, n1 - a], [b, n2 - b]], dtype=float)
        _, p_f2 = stats.fisher_exact(tab, alternative="two-sided")
        p_f1 = min(
            stats.fisher_exact(tab, alternative="greater").pvalue,
            stats.fisher_exact(tab, alternative="less").pvalue,
        )
        chi2, p_chi, _, _ = stats.chi2_contingency(tab, correction=False)
        _, p_yates, _, _ = stats.chi2_contingency(tab, correction=True)
        _, p_g, _, _ = stats.chi2_contingency(tab, correction=False, lambda_="log-likelihood")
        p_lbl = stats.chi2.sf(chi2 * 89.0 / 90.0, 1)
        p_barn = stats.barnard_exact(tab).pvalue
        p_bosc = stats.boschloo_exact(tab).pvalue
        p_mid = p_f2 - 0.5 * stats.hypergeom.pmf(a, 90, 45, a + b)
        x1 = np.array([1] * a + [0] * (45 - a))
        x2 = np.array([1] * b + [0] * (45 - b))
        _, p_mwu = stats.mannwhitneyu(x1, x2, alternative="two-sided", method="asymptotic", use_continuity=False)
        _, p_t = stats.ttest_ind(x1, x2, equal_var=True)
        two_sided = [p_f2, p_chi, p_yates, p_g, p_lbl, p_barn, p_bosc, p_mid, p_mwu, p_t]
        assert abs(p_f2 - exp_f2) < 0.0002, (name, p_f2)
        assert abs(p_chi - exp_chi) < 0.0002, (name, p_chi)
        if name == "Sore throat PO 1 h":
            assert all(p > 0.05 for p in two_sided), two_sided
        if name == "Sore throat PO 24 h":
            assert all(p > 0.05 for p in two_sided) and p_f1 > 0.05
        if is_lt:
            matches = any(p < rep for p in two_sided)
        else:
            matches = any(abs(p - rep) <= 0.001 for p in two_sided)
        if not matches:
            impossible += 1
    assert impossible == 7, impossible

    for x in (1.0, 2.0, 5.0, 100.0):
        g_ett = np.array([0.0] * 44 + [x])
        g_lma = np.array([0.0] * 45)
        assert abs(stats.mannwhitneyu(g_ett, g_lma, method="asymptotic", use_continuity=False).pvalue - 0.3173) < 0.0005
        assert abs(stats.kruskal(g_ett, g_lma).pvalue - 0.3173) < 0.0005
        assert abs(stats.ttest_ind(g_ett, g_lma, equal_var=True).pvalue - 0.3201) < 0.0005
        assert abs(stats.ttest_ind(g_ett, g_lma, equal_var=False).pvalue - 0.3228) < 0.0005

    tab_sex = np.array([[9, 36], [8, 37]])
    _, p_sex, _, _ = stats.chi2_contingency(tab_sex, correction=False)
    assert abs(p_sex - 0.788) < 0.001

    tab_buck = np.array([[43, 2, 0], [16, 17, 12]])
    _, p_buck, _, _ = stats.chi2_contingency(tab_buck, correction=False)
    assert p_buck < 1e-7

    print("ALL ASSERTIONS PASSED: Gong et al. (2020, BMC Anesthesiology 20:16, PMC6961403)")
    print("  Primary endpoint flips to non-significant under all 10 two-sided tests:")
    print("    Sore throat PO 1 h  (31/45 vs 22/45): rep < 0.001 vs Fisher 0.0859 (min 2-sided 0.0529)")
    print("    Sore throat PO 24 h (23/45 vs 17/45): rep 0.012 vs Fisher 0.2888 (1-sided 0.1444)")
    print("  7/8 finite Table 2 p-values fail every standard test; Numbness PO 24 h (1 vs 0, rep 0.085) is impossible on any scale x > 0.")


if __name__ == "__main__":
    main()
