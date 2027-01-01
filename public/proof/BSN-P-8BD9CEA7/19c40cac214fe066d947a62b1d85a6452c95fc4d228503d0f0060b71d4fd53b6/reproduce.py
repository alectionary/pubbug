import math
def chi2_3col(rows):
    n = sum(sum(r) for r in rows)
    rs = [sum(r) for r in rows]
    cs = [sum(r[j] for r in rows) for j in range(3)]
    x = sum((rows[i][j] - rs[i] * cs[j] / n) ** 2 / (rs[i] * cs[j] / n) for i in range(len(rows)) for j in range(3))
    k = len(rows) - 1
    p = math.exp(-x / 2.0) * sum((x / 2.0) ** j / math.factorial(j) for j in range(k))
    return n, cs, x, p
prose_anx, t2_anx = 201 + 65 + 28, 51 + 28
print(f'Prevalence: prose={prose_anx}/983 ({prose_anx/9.83:.2f}%) vs Table2={t2_anx}/983 ({t2_anx/9.83:.2f}%), ratio={prose_anx/t2_anx:.2f}x')
prose_or = [
    ('Female', 21.456, 1.061, 1.998, 2.261, 0.816),
    ('Age<18', 4.147, 1.331, 12.918, 7.138, 1.965),
    ('Age19-25', 3.398, 1.431, 8.066, 3.884, 1.357),
    ('Pre-Uni', 2.882, 1.212, 6.854, 3.446, 1.237),
    ('Mgmt', 2.278, 1.526, 3.399, 2.699, 0.993),
    ('Alone', 2.208, 1.127, 4.325, 3.852, 1.349),
]
for nm, pr, lo, hi, t4, b in prose_or:
    gm = math.sqrt(lo * hi)
    se = math.log(hi / lo) / 3.92
    pw = math.erfc(abs(math.log(gm) / se) / math.sqrt(2.0))
    print(f'{nm:8s} prose={pr:6.3f} sqrt(CI)={gm:.4f} (p={pw:.4f}) | T4={t4:.3f} exp(B)={math.exp(b):.3f}')
t3 = [
    ('Age', [[32, 5, 3], [765, 46, 25], [107, 4, 0]], 8.709, 0.069),
    ('Ethnicity', [[407, 32, 17], [203, 8, 4], [255, 6, 7], [39, 3, 0]], 10.643, 0.100),
    ('Living', [[35, 4, 3], [78, 5, 0], [791, 21, 28]], 7.253, 0.123),
    ('Living_fix', [[35, 4, 3], [78, 5, 0], [791, 42, 25]], 7.253, 0.123),
    ('Gender_ctrl', [[590, 42, 21], [314, 9, 7]], 7.270, 0.026),
    ('Field_ctrl', [[33, 4, 1], [264, 19, 12], [236, 13, 10], [113, 3, 2], [258, 12, 3]], 11.581, 0.171),
]
for nm, m, px, pp in t3:
    n, cs, x, p = chi2_3col(m)
    print(f'{nm:11s} N={n} cols={cs} calc={x:.4f} (p={p:.4f}) vs printed={px:.3f} (p={pp:.3f})')
