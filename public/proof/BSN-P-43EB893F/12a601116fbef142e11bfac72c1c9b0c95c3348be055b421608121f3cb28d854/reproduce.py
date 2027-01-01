import math
import random

def two_sided_t_p(r, df):
    t = abs(r) * math.sqrt(df / (1.0 - r * r))
    x = t / math.sqrt(t * t + df)
    q = 1.0 - x * x
    term = total = 1.0
    for m in range(1, df // 2):
        term *= (2 * m - 1) / (2 * m) * q
        total += term
    return max(0.0, 1.0 - x * total)

supp_table_11 = [
    ("APH(3')-IIa (Temp)", 0.723678994344542, 2.95044509632894e-10),
    ("ErmA (Humid)", 0.700619246281951, 1.84065694244385e-09),
    ("SAT-1 (Temp)", 0.673512624937846, 1.28487522502304e-08),
    ("dfrA1 (Temp)", 0.640958590523054, 1.03022677492134e-07),
    ("CTX-M-65 (Humid)", 0.621289637812254, 3.23132038739756e-07),
    ("tetB(P) (Temp)", -0.424742612847026, 0.00110323996863166),
    ("fexA (Temp)", -0.423062716306392, 0.00116010189753987),
    ("CTX-M-14 (Humid)", -0.306370956395518, 0.0216479622343087),
]
for name, r_val, p_val in supp_table_11:
    p_calc = two_sided_t_p(r_val, 54)
    assert abs(p_calc - p_val) / p_val < 1e-6, (name, p_calc, p_val)
assert sum(1 for _, r, _ in supp_table_11 if r < 0) == 3

rng = random.Random(42)
n_maj, n_min, p_feat = 36, 10, 360
x_raw = [[1 if rng.random() < 0.2 else 0 for _ in range(p_feat)] for _ in range(n_maj + n_min)]
x_ov = x_raw + [x_raw[n_maj + (i % n_min)] for i in range(n_maj - n_min)]
n_tot = len(x_ov)
selected = 0
for j in range(p_feat):
    c0 = sum(x_ov[i][j] for i in range(n_maj))
    c1 = sum(x_ov[i][j] for i in range(n_maj, n_tot))
    tot = c0 + c1
    if 0 < tot < n_tot and ((c0 - tot / 2.0) ** 2 + (c1 - tot / 2.0) ** 2) / (tot / 2.0) > 6.6349:
        selected += 1
assert selected == 28
print(f"Supp Table 11: 8/8 rows lock to Pearson r at df=54 (<1e-6 rel err); true R^2 for APH(3')-IIa = {0.723678994344542**2:.4f}")
print(f"Pre-CV minority oversampling on pure 20%-prevalence noise (n=46, p=360, 10/36): {selected} noise features pass unadjusted chi2 p<0.01")
