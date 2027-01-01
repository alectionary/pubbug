import math

T4 = [
    ("COPD", 10.58, 2.42, 46.36, 0.002, "CTRL"),
    ("Stroke", 19.25, 5.54, 66.94, 0.0001, "CTRL"),
    ("PAD", 3.78, 1.28, 11.15, 0.016, "CTRL"),
    ("preop PLR", 0.98, 0.96, 0.99, 0.001, "CTRL"),
    ("SIRI > 5.4", 0.29, 0.09, 0.92, 0.036, "CTRL"),
    ("NLR > 3.5", 2.21, 1.48, 3.32, 0.0001, "CTRL"),
    ("postop Hb", 3.27, 1.09, 2.79, 0.018, "OUT"),
    ("Neut > 4.3", 13.44, 1.05, 3.68, 0.037, "OUT"),
    ("postop Creat", 1.02, 1.01, 10.40, 0.003, "ASYM"),
]
T3_PLT = ("T3 Platelets", 1.05, 1.00, 1.01, 0.002)
Z = 1.95996398454

for name, hr, lo, hi, pp, kind in T4:
    gm = math.sqrt(lo * hi)
    se = (math.log(hi) - math.log(lo)) / (2 * Z)
    p_gm = math.erfc(abs(math.log(gm)) / se / math.sqrt(2))
    p_hr = math.erfc(abs(math.log(hr)) / se / math.sqrt(2))
    err = abs(math.log(hr) - math.log(gm))
    if kind == "CTRL":
        assert lo <= hr <= hi and err < 0.01
    elif kind == "OUT":
        assert hr > hi
    elif kind == "ASYM":
        assert err > 1.0
    print(f"{name:13s} HR={hr:5.2f} [{lo:4.2f},{hi:5.2f}] gm={gm:5.2f} p_gm={p_gm:.4f} p_hr={p_hr:.2e}")

name, hr, lo, hi, pp = T3_PLT
assert hr > hi
print(f"{name:13s} HR={hr:5.2f} [{lo:4.2f},{hi:5.2f}] OUTSIDE CI")

T1 = [("HTN", 379, 71, 40), ("DM", 175, 33, 16), ("Hyperchol", 298, 55, 29), ("COPD", 47, 9, 12), ("PAD", 80, 15, None)]
for name, cnt, pct, ns in T1:
    p538, p487 = 100 * cnt / 538, 100 * cnt / 487
    assert abs(p538 - pct) < 1.0 and abs(p487 - pct) > 0.6
    sub = f"sub={cnt-ns}/487 vs {ns}/51" if ns is not None else "5th /538 row"
    print(f"T1 {name:9s} pub={cnt} ({pct}%) | /538={p538:.1f}% vs /487={p487:.1f}% | {sub}")

assert 371 + 42 == 413 and abs(100 * 371 / 487 - 76.2) < 0.1
print("T1 Sex counts: 371 + 42 = 413 (371/487 = 76.2% vs printed 77%, 413/538 = 76.8%)")

plr_med, plr_q1, plr_q3 = 147, 227, 338
assert plr_med < plr_q1
print(f"T2 Surv PLR: median {plr_med} < Q1 {plr_q1} (IQR [{plr_q1}, {plr_q3}] matches Platelets)")
