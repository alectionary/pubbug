import math
from scipy import stats

N_G = 23
N_P = 21


def max_paired_p_r_neg1(m_b, sem_b, m_a, sem_a, n, h=0.005):
    diff_min = max(0.0, abs(m_a - m_b) - 2 * h)
    se_max = (sem_b + h) + (sem_a + h)
    t_min = diff_min / se_max
    return float(2.0 * stats.t.sf(t_min, n - 1))


def main():
    paired_checks = [
        ("GGT Placebo", 44.45, 0.26, 41.82, 0.35, N_P, 0.022),
        ("hs-CRP Ginger", 4.62, 0.14, 3.42, 0.12, N_G, 0.007),
        ("ALT Ginger", 36.59, 0.58, 30.50, 0.97, N_G, 0.002),
        ("GGT Ginger", 40.32, 2.06, 30.26, 1.64, N_G, 0.026),
        ("Steatosis Ginger", 307.81, 8.007, 255.77, 7.86, N_G, 0.004),
        ("ALT Placebo", 34.53, 0.29, 30.82, 0.74, N_P, 0.002),
    ]
    for name, mb, sb, ma, sa, n, p_rep in paired_checks:
        p_max = max_paired_p_r_neg1(mb, sb, ma, sa, n)
        print(f"Paired r=-1 ceiling {name:18s}: max P={p_max:.6f} < rep {p_rep:.3f} ({p_rep/p_max:.1f}x)")
        assert p_max < p_rep

    diff_ast = abs((31.67 - 36.04) - (29.48 - 33.44)) + 0.02
    sd_g_min = max(0.0, (0.79 - 0.69) - 0.01) * math.sqrt(N_G)
    sd_p_min = max(0.0, (0.91 - 0.49) - 0.01) * math.sqrt(N_P)
    sp_min = math.sqrt(((N_G - 1) * sd_g_min**2 + (N_P - 1) * sd_p_min**2) / (N_G + N_P - 2))
    t_ast_max = diff_ast / (sp_min * math.sqrt(1.0 / N_G + 1.0 / N_P))
    p_ast_min = float(2.0 * stats.t.sf(t_ast_max, N_G + N_P - 2))
    print(f"AST between-group r=+1 floor: min P_t = {p_ast_min:.4f} vs rep 0.02")
    assert p_ast_min > 0.29

    sp_alt = math.sqrt(((N_G - 1) * 4.05**2 + (N_P - 1) * 2.97**2) / (N_G + N_P - 2))
    t_alt = (-5.81 - (-3.71)) / (sp_alt * math.sqrt(1.0 / N_G + 1.0 / N_P))
    p_alt = float(2.0 * stats.t.sf(abs(t_alt), N_G + N_P - 2))
    print(f"Primary ALT Table 3 independent t-test: t={t_alt:.3f}, P={p_alt:.4f} (non-significant vs Table 2 P=0.02)")
    assert p_alt > 0.055

    t_tnf_p = -0.14 / (0.05 / math.sqrt(N_P))
    p_tnf_p = float(2.0 * stats.t.sf(abs(t_tnf_p), N_P - 1))
    print(f"TNF-a Placebo paired t-test: t={t_tnf_p:.2f}, P={p_tnf_p:.2e} vs rep 0.003")
    assert p_tnf_p < 1e-10

    raw_crp_g, raw_crp_p = 3.42 - 4.62, 3.31 - 3.66
    adj_crp_g, adj_crp_p = -0.36, -0.17
    d_g, d_p = adj_crp_g - raw_crp_g, adj_crp_p - raw_crp_p
    print(f"hs-CRP ANCOVA shifts: Ginger {d_g:+.2f}, Placebo {d_p:+.2f} (both same sign; n1*d1+n2*d2={N_G*d_g+N_P*d_p:+.2f} != 0)")
    assert d_g > 0.8 and d_p > 0.15

    sd_alt_p = 0.29 * math.sqrt(N_P)
    samuelson_max = 34.53 + sd_alt_p * math.sqrt(N_P - 1)
    print(f"Placebo ALT Samuelson max single patient: {samuelson_max:.2f} U/L (< 45.0 U/L strictest male 1.5x ULN)")
    assert samuelson_max < 41.0

    vr_tnf = (0.67 / 0.05) ** 2
    vr_ggt = ((2.06 * math.sqrt(N_G)) / (0.26 * math.sqrt(N_P))) ** 2
    vr_cap = (36.33 / 5.69) ** 2
    print(f"Variance ratios: TNF-a={vr_tnf:.1f}x, baseline GGT={vr_ggt:.1f}x, CAP={vr_cap:.1f}x")
    assert vr_tnf > 175.0 and vr_ggt > 65.0 and vr_cap > 40.0

    assert 11 + 11 == 22 and 9 + 13 == 22
    assert abs((2447.52 + 2212.31) / 2.0 - 2329.92) < 0.01
    assert 31.47 < 32.02

    print("ALL ASSERTIONS PASSED (6 paired r=-1 fails, AST r=+1 fail, ALT null 0.0584, ANCOVA shift fail, ALT Samuelson <41 U/L, 180x var ratio, n=22/22)")


if __name__ == "__main__":
    main()
