import math
def betacf(a, b, x):
    qab, qap, qam = a + b, a + 1.0, a - 1.0
    c, d = 1.0, 1.0 - qab * x / qap
    d = 1.0 / (d if abs(d) > 1e-30 else 1e-30)
    h = d
    for m in range(1, 200):
        m2 = 2 * m
        for aa in (m * (b - m) * x / ((qam + m2) * (a + m2)), -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2))):
            d = 1.0 / (1.0 + aa * d if abs(1.0 + aa * d) > 1e-30 else 1e-30)
            c = 1.0 + aa / (c if abs(c) > 1e-30 else 1e-30)
            h *= d * c
    return h
def t_cdf_tail(abs_t, df):
    x = df / (df + abs_t * abs_t)
    bt = math.exp(math.lgamma(df / 2.0 + 0.5) - math.lgamma(df / 2.0) - math.lgamma(0.5) + (df / 2.0) * math.log(x) + 0.5 * math.log(1.0 - x))
    return bt * betacf(df / 2.0, 0.5, x) / (df / 2.0) if x < (df / 2.0 + 1.0) / (df / 2.0 + 2.5) else 1.0 - bt * betacf(0.5, df / 2.0, 1.0 - x) / 0.5
ROWS = [
    ("T1 Age", 4.9, 2.5, 265, 3.0, 2.1, 230, 13.5, "<0.001"),
    ("T2 Albumin", 40.5, 2.9, 265, 41.8, 2.9, 230, 0.03, "0.9"),
    ("T3 CD4+/CD8+", 1.6, 0.6, 265, 1.7, 0.7, 230, 7.0, "0.01"),
    ("T4 Age", 5.8, 2.1, 85, 4.4, 2.5, 180, 3.0, "0.08"),
    ("T5 Albumin", 39.5, 3.1, 85, 41.0, 2.8, 180, 0.7, "0.39"),
    ("T5 WBC", 9.9, 4.4, 85, 7.7, 3.6, 180, 6.4, "0.01"),
]
for name, m1, s1, n1, m2, s2, n2, f_rep, p_rep in ROWS:
    df = n1 + n2 - 2
    sp = math.sqrt(((n1 - 1) * s1 * s1 + (n2 - 1) * s2 * s2) / df)
    t_val = (m1 - m2) / (sp * math.sqrt(1.0 / n1 + 1.0 / n2))
    p_t = t_cdf_tail(abs(t_val), df)
    p_lev = t_cdf_tail(math.sqrt(f_rep), df)
    print(f"{name:14s} t={t_val:6.3f} p_t={p_t:.3e} | F_rep={f_rep:5.2f} p_F={p_lev:.4f} vs pub={p_rep}")
p_sf = math.erfc(6.4 / math.sqrt(2.0))
assert p_sf < 2e-10 and abs(math.exp(22.0) - 3.584912846e9) < 1e4
print(f"T2 Ferritin Z=-6.4: exact p={p_sf:.3e} vs printed 0.07 ({0.07/p_sf:,.0f}x error)")
print(f"T7 Pleural effusion: exp(22.0)={math.exp(22.0):.3e} vs printed Exp(B)=0; D-dimer Wald=8.83 p={math.erfc(math.sqrt(8.83)/math.sqrt(2.0)):.5f}")
print(f"Clean Z controls: T2 CRP Z=-3.9 p={math.erfc(3.9/math.sqrt(2.0)):.5f}; T2 LDH Z=-3.1 p={math.erfc(3.1/math.sqrt(2.0)):.5f}")
