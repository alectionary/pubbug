import datetime
import math
import numpy as np
from scipy import stats

N1 = 57
N2 = 58

TABLE1_ROWS = [
    ("Age (yr)", 27.9, 4.1, 28.3, 4.9, 0.769, 1, 1),
    ("Gestational age (wk)", 39.1, 2.3, 38.7, 3.6, 0.125, 1, 1),
    ("Height (cm)", 157.6, 6.5, 159.1, 7.1, 0.228, 1, 1),
    ("Weight (kg)", 66.5, 5.8, 65.8, 5.2, 0.836, 1, 1),
    ("BMI (kg/m2)", 27.6, 3.7, 26.9, 4.4, 0.556, 1, 1),
    ("Duration of operation (min)", 42.8, 4.7, 40.9, 5.9, 0.189, 1, 1),
    ("Intraoperative bleeding loss (mL)", 316.0, 33.0, 302.0, 39.0, 0.437, 0, 0),
    ("Intraoperative transfusion volume (mL)", 1285.0, 47.0, 1317.0, 35.0, 0.335, 0, 0),
]

TABLE2_ROWS = [
    ("PPD 1 week", 9, 2, 0.002),
    ("PPD 6 weeks", 11, 3, 0.004),
    ("Postpartum hemorrhage", 1, 2, 0.656),
    ("Nausea, vomiting", 4, 3, 0.463),
    ("Drowsiness", 1, 1, 0.866),
    ("Nightmares", 3, 2, 0.532),
]

INCLUSION_BOUNDS = [
    ("BMI Group C [24, 30]", 27.6, 3.7, N1, 24.0, 30.0),
    ("BMI Group E [24, 30]", 26.9, 4.4, N2, 24.0, 30.0),
    ("Gestational age Group E [37, 42]", 38.7, 3.6, N2, 37.0, 42.0),
]

SIBLING_9704928_TABLE1 = [
    ("Age (yr)", (27.9, 6.1), (27.9, 4.1), (28.3, 5.9), (28.3, 4.9)),
    ("Height (cm)", (157.6, 6.5), (157.6, 6.5), (159.1, 7.1), (159.1, 7.1)),
    ("Weight (kg)", (66.5, 7.8), (66.5, 5.8), (65.8, 8.2), (65.8, 5.2)),
    ("BMI (kg/m2)", (27.6, 5.7), (27.6, 3.7), (26.9, 5.2), (26.9, 4.4)),
    ("Duration of operation (min)", (42.8, 7.7), (42.8, 4.7), (40.9, 6.9), (40.9, 5.9)),
]

SIBLING_10668401_TABLE3 = [
    ("PPD 1 week", (9, 2), (9, 2)),
    ("PPD 6 weeks", (11, 3), (11, 3)),
    ("Drowsiness", (1, 1), (1, 1)),
    ("Nightmares", (3, 2), (3, 2)),
]


def student_welch(m1, s1, n1, m2, s2, n2):
    df = n1 + n2 - 2
    sp = math.sqrt(((n1 - 1) * s1 * s1 + (n2 - 1) * s2 * s2) / df)
    t_s = (m1 - m2) / (sp * math.sqrt(1.0 / n1 + 1.0 / n2))
    p_s = float(2.0 * stats.t.sf(abs(t_s), df))
    v1, v2 = s1 * s1 / n1, s2 * s2 / n2
    t_w = (m1 - m2) / math.sqrt(v1 + v2)
    df_w = ((v1 + v2) ** 2) / ((v1 * v1) / (n1 - 1) + (v2 * v2) / (n2 - 1))
    p_w = float(2.0 * stats.t.sf(abs(t_w), df_w))
    return t_s, p_s, p_w


def ulp_bounds(m1, s1, n1, m2, s2, n2, dm, ds):
    hm = 0.5 * (10.0 ** (-dm))
    hs = 0.5 * (10.0 ** (-ds))
    ps_min, ps_max = 1.0, 0.0
    pw_min, pw_max = 1.0, 0.0
    for d1 in (-hm, 0.0, hm):
        for d2 in (-hm, 0.0, hm):
            for e1 in (-hs, 0.0, hs):
                for e2 in (-hs, 0.0, hs):
                    _, ps, pw = student_welch(m1 + d1, s1 + e1, n1, m2 + d2, s2 + e2, n2)
                    ps_min, ps_max = min(ps_min, ps), max(ps_max, ps)
                    pw_min, pw_max = min(pw_min, pw), max(pw_max, pw)
    return (ps_min, ps_max), (pw_min, pw_max)


def main():
    t1_fail = 0
    for name, m1, s1, m2, s2, p_rep, dm, ds in TABLE1_ROWS:
        t_s, p_s, p_w = student_welch(m1, s1, N1, m2, s2, N2)
        s_ulp, w_ulp = ulp_bounds(m1, s1, N1, m2, s2, N2, dm, ds)
        p_lo, p_hi = p_rep - 0.0005, p_rep + 0.0005
        ok = (s_ulp[0] <= p_hi and p_lo <= s_ulp[1]) or (w_ulp[0] <= p_hi and p_lo <= w_ulp[1])
        if not ok:
            t1_fail += 1
        print(f"T1 {name:38s} rep={p_rep:.3f} Student={p_s:.6g} ULP=[{s_ulp[0]:.4g},{s_ulp[1]:.4g}] ok={ok}")
    assert t1_fail == 7

    _, p_trans, _ = student_welch(1285.0, 47.0, N1, 1317.0, 35.0, N2)
    assert p_trans < 1e-4
    assert 0.335 / p_trans > 5000.0

    _, p_bleed, _ = student_welch(316.0, 33.0, N1, 302.0, 39.0, N2)
    assert p_bleed < 0.05

    t2_fail = 0
    for name, k1, k2, p_rep in TABLE2_ROWS:
        tab = np.array([[k1, N1 - k1], [k2, N2 - k2]], dtype=int)
        chi2_p, p_pearson, _, _ = stats.chi2_contingency(tab, correction=False)
        _, p_yates, _, _ = stats.chi2_contingency(tab, correction=True)
        p_lbl = float(stats.chi2.sf(chi2_p * (N1 + N2 - 1) / (N1 + N2), 1))
        _, p_g, _, _ = stats.chi2_contingency(tab, lambda_="log-likelihood", correction=False)
        _, p_fisher = stats.fisher_exact(tab, alternative="two-sided")
        p_obs = float(stats.hypergeom(N1 + N2, k1 + k2, N1).pmf(k1))
        p_midp = float(p_fisher - 0.5 * p_obs)
        p_barnard = float(stats.barnard_exact(tab, alternative="two-sided").pvalue)
        p_boschloo = float(stats.boschloo_exact(tab, alternative="two-sided").pvalue)
        p1, p2 = k1 / N1, k2 / N2
        p_wald = float(2.0 * stats.norm.sf(abs(p1 - p2) / math.sqrt(p1 * (1 - p1) / N1 + p2 * (1 - p2) / N2)))
        tests = [p_pearson, p_yates, p_lbl, p_g, p_fisher, p_midp, p_barnard, p_boschloo, p_wald]
        ok = any(abs(v - p_rep) <= 0.0005 for v in tests)
        if not ok:
            t2_fail += 1
        print(f"T2 {name:24s} rep={p_rep:.3f} Pearson={p_pearson:.4f} Yates={p_yates:.4f} Fisher={p_fisher:.4f} ok={ok}")
    assert t2_fail == 6

    _, p_yates_1w, _, _ = stats.chi2_contingency([[9, 48], [2, 56]], correction=True)
    assert p_yates_1w > 0.05
    _, p_drowsy, _, _ = stats.chi2_contingency([[1, 56], [1, 57]], correction=False)
    assert p_drowsy > 0.99

    for label, mean_val, sd_val, n_val, lo, hi in INCLUSION_BOUNDS:
        mid = 0.5 * (lo + hi)
        m_best = min(max(mid, mean_val - 0.05), mean_val + 0.05)
        s_max = math.sqrt((hi - m_best) * (m_best - lo) * n_val / (n_val - 1.0))
        sd_min = sd_val - 0.05
        ratio = (sd_min / s_max) ** 2
        print(f"BD {label:32s} sd_min={sd_min:.3f} > max={s_max:.3f} ({100 * ratio:.1f}% variance ceiling)")
        assert sd_min > s_max

    mean_matches = 0
    for _, h_old, c_new, m_old, e_new in SIBLING_9704928_TABLE1:
        assert h_old[0] == c_new[0]
        assert m_old[0] == e_new[0]
        mean_matches += 2
    assert mean_matches == 10

    count_matches = 0
    for _, cur_pair, sib_pair in SIBLING_10668401_TABLE3:
        assert cur_pair == sib_pair
        count_matches += 2
    assert count_matches == 8

    enroll_end = datetime.date(2022, 11, 30)
    six_wk_end = enroll_end + datetime.timedelta(days=42)
    received = datetime.date(2022, 12, 30)
    assert (six_wk_end - received).days == 12

    z_a = stats.norm.ppf(0.975)
    z_b = stats.norm.ppf(0.90)
    n_min_10pct = ((z_a * math.sqrt(2 * 0.05 * 0.95) + z_b * math.sqrt(0.10 * 0.90)) ** 2) / (0.10 ** 2)
    assert n_min_10pct > 97.0

    print("ALL ASSERTIONS PASSED (13/14 P-values fail, 3 Bhatia-Davis impossibilities, 10/10 means & 8/8 counts cloned, 12-day timeline gap)")


if __name__ == "__main__":
    main()
