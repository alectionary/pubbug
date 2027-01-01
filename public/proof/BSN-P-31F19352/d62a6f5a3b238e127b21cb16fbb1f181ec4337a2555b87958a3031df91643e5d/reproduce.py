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
def t_p(m1, s1, n1, m2, s2, n2):
    df = n1 + n2 - 2
    sp = math.sqrt(((n1 - 1) * s1 * s1 + (n2 - 1) * s2 * s2) / df)
    t = (m1 - m2) / (sp * math.sqrt(1.0 / n1 + 1.0 / n2))
    x = df / (df + t * t)
    bt = math.exp(math.lgamma(df / 2.0 + 0.5) - math.lgamma(df / 2.0) - math.lgamma(0.5) + (df / 2.0) * math.log(x) + 0.5 * math.log(1.0 - x))
    p = bt * betacf(df / 2.0, 0.5, x) / (df / 2.0) if x < (df / 2.0 + 1.0) / (df / 2.0 + 2.5) else 1.0 - bt * betacf(0.5, df / 2.0, 1.0 - x) / 0.5
    return t, p
RATES = [
    ("T3 PDR CON", 0.2781, 518), ("T3 PDR CADe", 0.4365, 508),
    ("T3 ADR CON", 0.2389, 518), ("T3 ADR CADe", 0.3910, 508),
    ("T3 Polyps CON", 0.5684, 518), ("T3 Polyps CADe", 0.8720, 508),
    ("T3 Aden CON", 0.3420, 518), ("T3 Aden CADe", 0.5178, 508),
    ("T4 PDR CON", 0.2834, 288), ("T4 PDR CADe", 0.4007, 280),
    ("T4 ADR CON", 0.2159, 288), ("T4 ADR CADe", 0.2700, 280),
    ("T4 Polyps CON", 0.5048, 288), ("T4 Polyps CADe", 0.8328, 280),
    ("T4 Aden CON", 0.2714, 288), ("T4 Aden CADe", 0.4309, 280),
]
fails = sum(abs(round(round(v * n) / n, 4) - v) > 1e-9 for _, v, n in RATES)
assert fails == 15
print(f"GRIM rounding failures in Tables 3 & 4: {fails}/16 (only 443/508=0.8720 passes, vs Table 2 486/508={486/508:.4f})")
for lbl, pt, lo, hi in [("T3 PDR", 1.570, 1.586, 2.483), ("T3 Polyps", 1.534, 1.652, 2.297), ("T4 ADR", 1.251, 1.946, 1.998)]:
    assert pt < lo
    print(f"Outside CI: {lbl} FC/OR={pt:.3f} < [{lo:.3f}, {hi:.3f}]")
t_w, p_w = t_p(6.74, 1.62, 518, 6.82, 1.78, 508)
assert p_w > 0.45
print(f"T1 Withdrawal time: t={t_w:.3f}, exact p={p_w:.4f} (printed <0.001); 1100-84={1100-84} vs 1026; T2 pathology sums 250 vs 248 and 472 vs 486")
print(f"Controls: T3 ADR 1.637 in [1.201, 2.220] (sym={math.log(2.220/1.637)/math.log(1.637/1.201):.3f}); T5 alarms 36/508={36/508:.4f}")
