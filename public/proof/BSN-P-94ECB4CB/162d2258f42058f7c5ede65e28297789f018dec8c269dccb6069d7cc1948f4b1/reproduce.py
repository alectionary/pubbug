#!/usr/bin/env python3
import math
from scipy import stats

N_ARM = 22


def anova_p(means, sds, n=N_ARM):
    k = len(means)
    total_n = k * n
    gm = sum(means) / k
    ssb = sum(n * (m - gm) ** 2 for m in means)
    ssw = sum((n - 1) * (s ** 2) for s in sds)
    f_stat = (ssb / (k - 1)) / (ssw / (total_n - k))
    return f_stat, stats.f.sf(f_stat, k - 1, total_n - k)


def main():
    s0, s1, sd = 95.2, 39.4, 30.4
    min_sd_possible = abs(s0 - s1)
    r_imp = (s0**2 + s1**2 - sd**2) / (2.0 * s0 * s1)
    r_lo = ((s0 - 0.05) ** 2 + (s1 + 0.05) ** 2 - (sd + 0.05) ** 2) / (2.0 * (s0 - 0.05) * (s1 + 0.05))
    assert sd < min_sd_possible and r_imp > 1.29 and r_lo > 1.28
    print(f"Table 3 TG QP Cauchy-Schwarz impossibility: |{s0}-{s1}| = {min_sd_possible:.1f} > {sd:.1f}; implied r = {r_imp:+.4f} (worst-case rounding r >= {r_lo:+.4f})")

    paired_checks = [
        ("TG CQ", -16.0, 48.4, 0.01),
        ("FPG CP", -3.9, 7.3, 0.40),
        ("FPG CQ (printed -3.3; 118.9-121.2=-2.3)", -3.3, 7.3, 0.45),
        ("Weight QP", -1.8, 12.6, 0.09),
        ("Weight CQ", -1.9, 9.7, 0.08),
    ]
    for label, md, s_diff, rep in paired_checks:
        t_val = md / (s_diff / math.sqrt(N_ARM))
        p_val = 2 * stats.t.sf(abs(t_val), N_ARM - 1)
        print(f"  {label:40s} | t={t_val:+.3f} | true P={p_val:.4f} vs printed {rep}")
    t_cq = -16.0 / (48.4 / math.sqrt(N_ARM))
    assert 2 * stats.t.sf(abs(t_cq), N_ARM - 1) > 0.13
    t_fpg_cp = -3.9 / (7.3 / math.sqrt(N_ARM))
    assert 2 * stats.t.sf(abs(t_fpg_cp), N_ARM - 1) < 0.025
    assert abs((118.9 - 121.2) - (-3.3)) > 0.99

    f_sbp, p_sbp = anova_p([130.2, 127.2, 126.2, 135.1], [7.5, 10.8, 10.4, 14.2])
    f_ldl, p_ldl = anova_p([89.4, 90.8, 96.3, 89.3], [6.5, 8.6, 11.2, 10.1])
    f_wc, p_wc = anova_p([101.0, 102.1, 102.7, 101.8], [8.4, 6.5, 6.6, 7.7])
    assert p_sbp < 0.04 and p_ldl < 0.05 and p_wc > 0.85
    print(f"Baseline ANOVA SBP: F={f_sbp:.3f}, P={p_sbp:.4f} vs printed 0.82")
    print(f"Baseline ANOVA LDL: F={f_ldl:.3f}, P={p_ldl:.4f} vs printed 0.46")
    print(f"Baseline ANOVA WC : F={f_wc:.3f}, P={p_wc:.4f} vs printed 0.13 (Table 1) & 0.33 (Table 3)")
    print("ALL_CHECKS_PASSED")


if __name__ == "__main__":
    main()
