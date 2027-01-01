import math
NS = (36, 50, 96)
N = sum(NS)
CONT = [
    ('MNA score', 22.9, 2.8, (26.4, 21.5, 15.1), (1.4, 1.3, 2.5), 6.135),
    ('Age', 68.5, 8.8, (68.1, 69.5, 69.8), (8.1, 7.3, 8.2), 1.368),
    ('BMI', 24.8, 4.1, (25.6, 23.3, 21.1), (3.0, 3.4, 3.6), 4.106),
    ('Triceps', 15.6, 8.1, (16.8, 15.7, 14.9), (7.2, 6.9, 7.3), 1.632),
    ('Mid-arm', 28.2, 3.7, (28.7, 27.6, 26.5), (2.8, 3.3, 3.2), 2.679),
    ('Calf', 31.8, 6.1, (33.4, 31.2, 28.7), (5.6, 4.8, 5.7), 2.518),
    ('Albumin', 34.1, 6.8, (38.5, 30.1, 25.7), (4.2, 6.4, 5.3), 10.217),
    ('Hemoglobin', 113.2, 18.7, (126.4, 111.5, 98.4), (12.3, 15.2, 13.4), 9.754),
    ('Lymphocyte', 1.4, 0.57, (1.7, 1.2, 0.9), (0.52, 0.43, 0.38), 11.237),
]
for name, pm, ps, ms, sds, pf in CONT:
    gm = sum(n * m for n, m in zip(NS, ms)) / N
    ssb = sum(n * (m - gm) ** 2 for n, m in zip(NS, ms))
    ssw = sum((n - 1) * s ** 2 for n, s in zip(NS, sds))
    psd = math.sqrt((ssb + ssw) / (N - 1))
    f_val = (ssb / 2.0) / (ssw / (N - 3))
    print(f'{name:10s} pooled={gm:.2f}+/-{psd:.2f} (pub {pm}+/-{ps}) F={f_val:.2f} (pub {pf})')
CAT = [
    ('Sex', (14, 17, 34), 1.182, 0.638),
    ('Hyperten', (5, 8, 16), 1.036, 0.725),
    ('Diabetes', (6, 11, 34), 6.527, 0.015),
    ('Cerebro', (3, 5, 9), 2.337, 0.532),
    ('Cardio', (4, 5, 10), 1.028, 0.768),
    ('Lung', (3, 4, 8), 0.683, 0.825),
]
for name, ks, pc, pp in CAT:
    tot = sum(ks)
    chi2 = sum((k - n * tot / N) ** 2 / (n * tot / N) + ((n - k) - n * (N - tot) / N) ** 2 / (n * (N - tot) / N) for k, n in zip(ks, NS))
    print(f'{name:10s} chi2={chi2:.4f} p={math.exp(-chi2 / 2):.4f} (pub {pc}, p={pp}, p_int={math.exp(-pc / 2):.4f})')
LOG = [
    ('Diabetes', 0.076, 0.036, 8.322, 2.12, 0.006, 1.92, 3.21),
    ('Calf', 0.682, 0.419, 6.352, 2.42, 0.027, 2.29, 3.53),
    ('Albumin', 0.618, 0.526, 7.367, 2.98, 0.005, 2.43, 5.19),
]
for name, b, se, pw, por, pp, lo, hi in LOG:
    w = (b / se) ** 2
    p = math.erfc(abs(b / se) / math.sqrt(2.0))
    asym = (math.log(hi) - math.log(por)) / (math.log(por) - math.log(lo))
    print(f'{name:10s} expB={math.exp(b):.3f}(pub {por}) W={w:.3f}(pub {pw}) p={p:.4f}(pub {pp}) skew={asym:.2f}x')
