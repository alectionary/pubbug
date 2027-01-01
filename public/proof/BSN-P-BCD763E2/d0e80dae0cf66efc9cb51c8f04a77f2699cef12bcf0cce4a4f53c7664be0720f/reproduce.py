import math

T3 = [
    ("Elevated AST", 17, 11, 1.17, 0.19, 2.53, 0.179),
    ("Elevated ALT", 16, 12, 3.25, 0.76, 4.81, 0.356),
    ("Thrombocytopaenia", 5, 3, 2.58, 0.38, 3.35, 0.444),
    ("Hypertension", 13, 2, 2.32, 1.43, 3.54, 0.002),
    ("Fatigue", 7, 2, 1.69, 0.21, 2.22, 0.078),
    ("Asthenia", 6, 4, 3.11, 0.67, 4.35, 0.338),
    ("Fever", 4, 5, 3.36, 0.39, 4.53, 0.764),
    ("Nausea", 11, 3, 2.70, 1.73, 3.21, 0.021),
    ("Hypothyroidism", 4, 1, 4.76, 0.85, 5.35, 0.164),
    ("Arthralgia", 2, 0, 1.12, 0.16, 2.54, 0.150),
    ("Decreased appetite", 5, 4, 2.34, 0.42, 3.22, 0.699),
    ("Diarrhea", 5, 3, 4.12, 0.86, 4.35, 0.444),
    ("Rash", 12, 2, 1.67, 1.07, 2.54, 0.004),
    ("Pruritus", 2, 1, 3.25, 0.84, 4.22, 0.544),
]
CTRL = [("Fig 4 OS", 0.56, 0.38, 0.83), ("Fig 5 PFS", 0.60, 0.39, 0.91)]

upper_log = 0
mwu_match = 0
for name, a, b, hr, lo, hi, pp in T3:
    ratio = (math.log(hr) - math.log(lo)) / (math.log(hi) - math.log(hr))
    upper_log += ratio > 1.0
    n1, n2, n = 70, 72, 142
    c, d = n1 - a, n2 - b
    chi2 = n * (a * d - b * c) ** 2 / ((a + b) * (c + d) * n1 * n2)
    mwu_z2 = ((n - 1) / n) * chi2
    p_mwu = math.erfc(math.sqrt(mwu_z2 / 2))
    mwu_match += abs(p_mwu - pp) <= 0.001
    print(f"{name:18s} HR={hr:4.2f} [{lo:4.2f},{hi:4.2f}] logSkew={ratio:5.2f}x mwu_p={p_mwu:.3f} pub={pp:.3f}")

assert upper_log == 14 and mwu_match == 13
print(f"Table 3 upper-skewed: {upper_log}/14 (2-sided sign p={2 * 0.5**14:.5f}); MWU match (<=0.001): {mwu_match}/14")
for name, hr, lo, hi in CTRL:
    d1, d2 = math.log(hr) - math.log(lo), math.log(hi) - math.log(hr)
    r = max(d1, d2) / min(d1, d2)
    assert r < 1.05
    print(f"CTRL {name:10s} HR={hr:.2f} [{lo:.2f},{hi:.2f}] logSkew={r:.3f}x")

ov_brain = (47 + 48 - 70) + (45 + 52 - 72)
ov_sites = (47 + 41 - 70) + (45 + 40 - 72)
assert ov_brain == 50 and ov_sites == 31
print(f"Table 1 pigeonhole: >= {ov_brain} BCLC B with brain mets; >= {ov_sites} BCLC B with >=3 sites")
assert max(0.35, 0.54, 0.34) < 0.56
print("CPS strata HRs (0.35, 0.54, 0.34) all sit strictly below full-cohort OS HR 0.56")
print(f"Table 3 pct errors: Rash 12/70={100*12/70:.1f}% (pub 12.9%); LT AST 11/72={100*11/72:.1f}% (11/70={100*11/70:.1f}%); LT ALT 12/72={100*12/72:.1f}% (12/70={100*12/70:.1f}%)")
