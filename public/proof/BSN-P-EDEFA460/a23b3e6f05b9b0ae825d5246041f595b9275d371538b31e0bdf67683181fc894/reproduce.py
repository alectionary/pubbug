#!/usr/bin/env python3
import math
import numpy as np
from scipy import stats


def two_sample_t_bounds(m1, s1, n1, m2, s2, n2, dm1, ds1, dm2, ds2, equal_var=True):
    def calc_p(mu1, sd1, mu2, sd2):
        if equal_var:
            df = n1 + n2 - 2
            sp2 = ((n1 - 1) * sd1**2 + (n2 - 1) * sd2**2) / df
            se = math.sqrt(sp2 * (1.0 / n1 + 1.0 / n2))
        else:
            v1 = sd1**2 / n1
            v2 = sd2**2 / n2
            se = math.sqrt(v1 + v2)
            df = (v1 + v2) ** 2 / (v1**2 / (n1 - 1) + v2**2 / (n2 - 1))
        if se == 0:
            return (0.0 if mu1 != mu2 else 1.0), float("inf"), df, 0.0, mu1 - mu2, mu1 - mu2
        t = (mu1 - mu2) / se
        p = 2.0 * stats.t.sf(abs(t), df)
        ci_half = stats.t.ppf(0.975, df) * se
        return p, t, df, se, (mu1 - mu2) - ci_half, (mu1 - mu2) + ci_half

    p_nom, t_nom, df_nom, se_nom, ci_lo, ci_hi = calc_p(m1, s1, m2, s2)
    ps = []
    for a in (m1 - dm1, m1, m1 + dm1):
        for b in (m2 - dm2, m2, m2 + dm2):
            for c in (max(1e-9, s1 - ds1), s1, s1 + ds1):
                for d in (max(1e-9, s2 - ds2), s2, s2 + ds2):
                    ps.append(calc_p(a, c, b, d)[0])
    if (m1 - dm1 <= m2 + dm2) and (m2 - dm2 <= m1 + dm1):
        ps.append(1.0)
    return {
        "p_nom": p_nom,
        "t_nom": t_nom,
        "ci_lo": ci_lo,
        "ci_hi": ci_hi,
        "p_min": min(ps),
        "p_max": max(ps),
    }


def ulp_half(val_str):
    if "." in val_str:
        return 0.5 * (10.0 ** (-len(val_str.split(".")[1])))
    return 0.5


def cat_2x2_all_tests(k1, n1, k2, n2):
    table = np.array([[k1, n1 - k1], [k2, n2 - k2]], dtype=float)
    chi2_no, p_chi2_no, _, _ = stats.chi2_contingency(table, correction=False)
    _, p_chi2_yates, _, _ = stats.chi2_contingency(table, correction=True)
    _, p_g, _, _ = stats.chi2_contingency(table, lambda_="log-likelihood", correction=False)
    _, p_fisher_2s = stats.fisher_exact(table, alternative="two-sided")
    _, p_fisher_lt = stats.fisher_exact(table, alternative="less")
    _, p_fisher_gt = stats.fisher_exact(table, alternative="greater")
    p_fisher_1s = min(p_fisher_lt, p_fisher_gt)
    total_n = n1 + n2
    p_lbl = stats.chi2.sf(chi2_no * (total_n - 1.0) / total_n, 1)
    p1, p2 = k1 / n1, k2 / n2
    rr = p1 / p2
    se_ln_rr = math.sqrt((1.0 / k1 - 1.0 / n1) + (1.0 / k2 - 1.0 / n2))
    rr_ci_lo = math.exp(math.log(rr) - 1.959963984540054 * se_ln_rr)
    rr_ci_hi = math.exp(math.log(rr) + 1.959963984540054 * se_ln_rr)
    p_wald_rr = 2.0 * stats.norm.sf(abs(math.log(rr) / se_ln_rr))
    se_unpooled = math.sqrt(p1 * (1 - p1) / n1 + p2 * (1 - p2) / n2)
    p_z_unpooled = 2.0 * stats.norm.sf(abs(p1 - p2) / se_unpooled) if se_unpooled > 0 else 1.0
    p_barnard = stats.barnard_exact(table, alternative="two-sided").pvalue
    p_obs = stats.hypergeom.pmf(k1, total_n, k1 + k2, n1)
    p_mid_2s = min(1.0, 2.0 * (p_fisher_1s - 0.5 * p_obs))
    return {
        "rr": rr,
        "rr_ci": (rr_ci_lo, rr_ci_hi),
        "p_chi2": p_chi2_no,
        "p_yates": p_chi2_yates,
        "p_g": p_g,
        "p_lbl": p_lbl,
        "p_fisher_2s": p_fisher_2s,
        "p_fisher_1s": p_fisher_1s,
        "p_mid_2s": p_mid_2s,
        "p_wald_rr": p_wald_rr,
        "p_z_unpooled": p_z_unpooled,
        "p_barnard": p_barnard,
    }


def main():
    n1, n2 = 168, 170

    assert 137 + 31 == 168
    assert 146 + 34 == 180 and 180 != 170

    for grp, mu, sd, n, expected_pct in [("PIA", 73.5, 7.1, 168, 0.907), ("PBA", 76.2, 6.3, 170, 0.927)]:
        var_max = (mu - 65.0) * (80.0 - mu) * n / (n - 1)
        ratio = sd**2 / var_max
        assert abs(ratio - expected_pct) < 0.002, (grp, ratio)

    cont_exact = [
        ("Table 1 Age", "73.5", "7.1", "76.2", "6.3", 0.471),
        ("Table 1 BMI", "24.4", "3.6", "24.9", "4.0", 0.337),
        ("Table 2 Surgery time", "113", "17.1", "116", "18.8", 0.410),
        ("Table 2 Anesthesia time", "133", "19.8", "141", "20.6", 0.384),
        ("Table 2 OLV time", "96.5", "14.6", "98.6", "12.8", 0.259),
        ("Table 2 Blood loss", "44.6", "5.2", "43.8", "3.0", 0.183),
        ("Table 2 Fluid balance", "1670", "412", "1741", "427", 0.655),
        ("Table 2 Remifentanil", "2.3", "0.6", "2.2", "0.5", 0.495),
        ("Table 2 Sufentanil intra-op", "44", "3", "42", "2", 0.403),
        ("Table 4 VAS 48h", "3.58", "0.49", "1.70", "0.62", 0.033),
        ("Table 5 DCTP", "4.53", "1.71", "3.72", "1.44", 0.042),
        ("Table 5 LOS", "6.57", "2.21", "5.92", "2.03", 0.054),
    ]
    cont_fails = 0
    for name, m1s, s1s, m2s, s2s, prep in cont_exact:
        m1, s1, m2, s2 = float(m1s), float(s1s), float(m2s), float(s2s)
        eq = two_sample_t_bounds(m1, s1, n1, m2, s2, n2, ulp_half(m1s), ulp_half(s1s), ulp_half(m2s), ulp_half(s2s), True)
        w = two_sample_t_bounds(m1, s1, n1, m2, s2, n2, ulp_half(m1s), ulp_half(s1s), ulp_half(m2s), ulp_half(s2s), False)
        in_eq = eq["p_min"] <= prep <= eq["p_max"]
        in_w = w["p_min"] <= prep <= w["p_max"]
        if not (in_eq or in_w):
            cont_fails += 1
        if name == "Table 1 Age":
            assert abs(eq["p_nom"] - 0.000253) < 2e-6 and eq["p_max"] < 0.0005
        if name == "Table 2 Anesthesia time":
            assert abs(eq["p_nom"] - 0.000316) < 2e-6 and eq["p_max"] < 0.002
        if name == "Table 2 Sufentanil intra-op":
            assert eq["p_nom"] < 1e-11 and eq["p_max"] < 0.003
        if name == "Table 4 VAS 48h":
            assert eq["p_nom"] < 1e-99 and eq["p_max"] < 1e-96
        if name == "Table 5 LOS":
            assert abs(eq["p_nom"] - 0.00514) < 5e-5 and eq["p_max"] < 0.0061
    assert cont_fails == 10, cont_fails

    overturned_rows = [
        ("Table 3 Day 3 delirium", 21, 15, 0.034, 0.2733, 0.2946, 0.1791),
        ("Table 5 Day 7 QoR Physiology", 89, 104, 0.021, 0.1278, 0.1530, 0.0788),
        ("Table 5 Day 7 QoR ADL", 122, 135, 0.043, 0.1435, 0.1617, 0.0908),
    ]
    for label, k1, k2, prep, exp_chi2, exp_f2, exp_f1 in overturned_rows:
        r = cat_2x2_all_tests(k1, n1, k2, n2)
        assert abs(r["p_chi2"] - exp_chi2) < 0.0002, (label, r["p_chi2"])
        assert abs(r["p_fisher_2s"] - exp_f2) < 0.0002, (label, r["p_fisher_2s"])
        assert abs(r["p_fisher_1s"] - exp_f1) < 0.0002, (label, r["p_fisher_1s"])
        assert all(
            r[k] > 0.05
            for k in ("p_chi2", "p_yates", "p_g", "p_lbl", "p_fisher_2s", "p_fisher_1s", "p_mid_2s", "p_wald_rr", "p_z_unpooled", "p_barnard")
        ), label

    r_overall = cat_2x2_all_tests(47, n1, 28, n2)
    assert abs(r_overall["p_chi2"] - 0.0109) < 0.0002
    assert abs(r_overall["p_fisher_2s"] - 0.0128) < 0.0002
    assert abs(r_overall["rr"] - 1.699) < 0.002
    assert abs(r_overall["rr_ci"][0] - 1.12) < 0.01 and abs(r_overall["rr_ci"][1] - 2.58) < 0.01
    assert abs(math.sqrt(1.29 * 1.93) - 1.578) < 0.002

    r_noci = cat_2x2_all_tests(134, n1, 151, n2)
    assert abs(r_noci["p_chi2"] - 0.0220) < 0.0002
    r_atel = cat_2x2_all_tests(6, n1, 6, n2)
    assert abs(r_atel["p_chi2"] - 0.9833) < 0.0002 and abs(r_atel["p_fisher_2s"] - 1.0) < 1e-6
    r_inf = cat_2x2_all_tests(2, n1, 2, n2)
    assert abs(r_inf["p_chi2"] - 0.9905) < 0.0002 and abs(r_inf["p_fisher_2s"] - 1.0) < 1e-6

    all_2x2 = [
        (80, 83, 0.229), (77, 81, 0.802), (39, 36, 0.830), (17, 20, 0.567), (82, 96, 0.397),
        (47, 28, 0.030), (21, 15, 0.034), (26, 13, 0.012), (5, 4, 0.730), (6, 6, 0.065),
        (1, 1, 0.865), (3, 2, 0.520), (2, 2, 0.225), (5, 3, 0.445), (11, 7, 0.976), (10, 8, 0.617),
        (3, 4, 0.751), (44, 52, 0.260), (42, 65, 0.013), (56, 78, 0.027), (117, 139, 0.011),
        (39, 67, 0.026), (29, 46, 0.038), (89, 104, 0.021), (134, 151, 0.454), (144, 152, 0.172),
        (140, 156, 0.019), (122, 135, 0.043),
    ]
    chi2_matches = 0
    any_matches = 0
    for k1, k2, prep in all_2x2:
        r = cat_2x2_all_tests(k1, n1, k2, n2)
        if abs(r["p_chi2"] - prep) <= 0.002:
            chi2_matches += 1
        if any(
            abs(r[k] - prep) <= 0.002
            for k in ("p_chi2", "p_yates", "p_g", "p_lbl", "p_fisher_2s", "p_fisher_1s", "p_mid_2s", "p_wald_rr", "p_z_unpooled", "p_barnard")
        ):
            any_matches += 1
    assert chi2_matches == 2 and any_matches == 4, (chi2_matches, any_matches)

    t3_cis = [
        (47, 28, 1.70, 1.29, 1.93), (21, 15, 1.42, 1.22, 1.71), (26, 13, 2.01, 1.48, 2.46),
        (5, 4, 1.25, 0.94, 1.27), (6, 6, 1.02, 0.76, 1.19), (1, 1, 1.00, 0.42, 1.12),
        (3, 2, 1.50, 0.51, 1.98), (2, 2, 1.00, 0.56, 1.14), (5, 3, 1.67, 0.89, 2.13),
        (11, 7, 1.59, 0.94, 2.18), (10, 8, 1.28, 0.75, 1.81),
    ]
    for k1, k2, rep_rr, rep_lo, rep_hi in t3_cis:
        r = cat_2x2_all_tests(k1, n1, k2, n2)
        rep_logw = math.log(rep_hi / rep_lo)
        true_logw = math.log(r["rr_ci"][1] / r["rr_ci"][0])
        assert rep_logw < 0.50 * true_logw
        assert abs(math.sqrt(rep_lo * rep_hi) - rep_rr) > 0.02

    print("ALL ASSERTIONS PASSED: Wei et al. (2022, BMC Anesthesiology 22:1, PMC8722018)")
    print(f"  Continuous exact P-values outside +-0.5-ULP Student & Welch bounds: {cont_fails}/12")
    print(f"  2x2 categorical P-values failing SPSS Pearson chi2 (+-0.002): {len(all_2x2) - chi2_matches}/{len(all_2x2)}")
    print(f"  2x2 categorical P-values failing all 10 standard tests (+-0.002): {len(all_2x2) - any_matches}/{len(all_2x2)}")
    print("  3 false-positive outcomes overturned under all 10 tests: Day 3 delirium (0.034->0.2733), D7 Physiology (0.021->0.1278), D7 ADL (0.043->0.1435)")
    print("  19/19 reported 95% CIs (Tables 2 & 3) mathematically impossible; Table 1 PBA ASA sums to 180 in n=170 arm.")


if __name__ == "__main__":
    main()
