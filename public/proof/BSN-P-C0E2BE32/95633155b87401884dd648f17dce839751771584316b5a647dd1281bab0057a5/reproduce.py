import math
def fisher2(a, n1, b, n2):
    r = a + b
    n = n1 + n2
    p_obs = math.comb(n1, a) * math.comb(n2, b) / math.comb(n, r)
    lo, hi = max(0, r - n2), min(n1, r)
    return sum(math.comb(n1, k) * math.comb(n2, r - k) / math.comb(n, r) for k in range(lo, hi + 1) if math.comb(n1, k) * math.comb(n2, r - k) / math.comb(n, r) <= p_obs * (1.0 + 1e-12))
def chi2_p(a, n1, b, n2):
    c, d = n1 - a, n2 - b
    n = n1 + n2
    x2 = n * (a * d - b * c) ** 2 / (n1 * n2 * (a + b) * (c + d))
    return math.erfc(math.sqrt(x2) / math.sqrt(2.0))
ROWS = [
    ('T1 Male (25/43)', 25, 43, 107, 185, '0.01'),
    ('T1 Male if 18/43', 18, 43, 107, 185, '0.01'),
    ('T1 Admission ALI', 14, 43, 37, 185, '<0.001'),
    ('T1/Fig1 New ALI', 17, 43, 60, 185, '0.01'),
    ('T1 Steroid', 6, 43, 11, 185, '0.03'),
    ('T3 Jaundice/Asc', 5, 14, 5, 29, '0.02'),
    ('Suppl Liver comp', 8, 18, 6, 25, '0.03'),
    ('Ctrl T1 Comorb', 34, 43, 150, 185, '0.83'),
    ('Ctrl T1 Mort', 7, 43, 5, 185, '0.002'),
    ('Ctrl T3 RespFail', 6, 14, 3, 29, '0.04'),
]
for name, a, n1, b, n2, pub in ROWS:
    print(f'{name:18s} {a}/{n1} ({100*a/n1:4.1f}%) vs {b}/{n2} ({100*b/n2:4.1f}%)  Fisher={fisher2(a,n1,b,n2):.4f}  chi2={chi2_p(a,n1,b,n2):.4f}  pub={pub}')
hr, lo, hi = 1.4, 2.5, 5.4
assert hr < lo
print(f'Results HR={hr} < CI [{lo}, {hi}] (geo_mid={math.sqrt(lo*hi):.3f}); Table 3 ICU=66>14; Deaths 6+2=8 vs 7')
