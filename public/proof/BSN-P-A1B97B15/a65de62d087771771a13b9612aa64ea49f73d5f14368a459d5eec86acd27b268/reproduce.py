t1 = [4, 2, 250, 4, 1, 2, 14, 15, 16, 508, 125, 160, 93, 392, 84, 56, 7, 623, 147, 500, 3520]
cms = [
    ("Fig. 3 (M1 Test)", 982, 43, 18, 957, 2000),
    ("Fig. 5 (M1 Val)", 984, 33, 19, 1487, 2523),
    ("Fig. 4 (M2 Test)", 96, 9, 4, 991, 2000),
    ("Fig. 6 (M2 Val)", 47, 7, 3, 744, 803),
]
print(f"Table 1 clean sum: {sum(t1)} (COVID-19: 250); Table 3 M2 COVID-19 split: {1000+100+50} (+{1150-250})")
for lbl, tp, fp, fn, tn, claimed in cms:
    n = tp + fp + fn + tn
    se, sp, prec = tp / (tp + fn), tn / (tn + fp), tp / (tp + fp)
    acc, f1 = (tp + tn) / n, 2.0 * tp / (2.0 * tp + fp + fn)
    feq = 2.0 * se * sp / (se + sp)
    print(f"{lbl:17s} N={n:4d} (prose {claimed:4d}) Se={se:.3f} Sp={sp:.3f} Prec={prec:.3f} Acc={acc:.3f} F1={f1:.3f} Feq={feq:.3f}")
best_f1 = 1.0
for i in range(41):
    s = 0.955 + 0.01 * i / 40
    for j in range(41):
        q = 0.975 + 0.01 * j / 40
        for k in range(41):
            a = 0.955 + 0.01 * k / 40
            p = (q - a) / (q - s)
            if 0.0 < p <= 1.0:
                tp, fp, fn = p * s, (1.0 - p) * (1.0 - q), p * (1.0 - s)
                best_f1 = min(best_f1, 2.0 * tp / (2.0 * tp + fp + fn))
feq1 = 2.0 * 0.96 * 0.98 / (0.96 + 0.98)
feq2 = 2.0 * 0.87 * 0.94 / (0.87 + 0.94)
print(f"Table 4 M1: pub F-Measure 0.94 < paper eq {feq1:.4f} and < min std binary F1 {best_f1:.4f}")
print(f"Table 4 M2: pub Acc 0.98 > max(0.87, 0.94) by +{0.98-0.94:.2f} (+{0.975-0.945:.2f} past rounding); paper F-eq {feq2:.4f} vs 0.89")
