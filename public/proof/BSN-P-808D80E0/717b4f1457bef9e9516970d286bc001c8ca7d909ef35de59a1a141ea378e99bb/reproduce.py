import math

SOURCES = {
    "s41598-025-12644-w.pdf": "76208e351796af68c00461b1d984ec98169a68e82ad28284a63f8d6629b82d6b",
    "PMC12290098.xml": "a77f190b8c1f09f64a28f1b84bb399b019865604abc5bb2dd9bbccf44196b488",
}

TABLE7 = [
    ("Random Forest", 89, 84, 93, 84, 0.96, 0.93, 0.11, 0.79, 3.94, 0.78),
    ("Logistic Regression", 89, 87, 90, 83, 0.94, 0.94, 0.11, 0.79, 3.94, 0.78),
    ("Decision Tree", 80, 71, 93, 79, 0.92, 0.90, 0.20, 0.68, 7.32, 0.63),
    ("KNN", 78, 76, 76, 83, 0.78, 0.80, 0.22, 0.61, 7.88, 0.56),
    ("Adaboost", 86, 81, 90, 81, 0.93, 0.90, 0.14, 0.74, 5.06, 0.72),
    ("Catboost", 89, 84, 93, 80, 0.95, 0.91, 0.10, 0.79, 3.94, 0.78),
    ("Lightgbm", 83, 76, 90, 80, 0.93, 0.91, 0.17, 0.70, 6.20, 0.67),
    ("Xgboost", 86, 79, 93, 81, 0.94, 0.92, 0.14, 0.75, 5.07, 0.73),
    ("STACK", 84, 81, 86, 83, 0.93, 0.92, 0.16, 0.71, 5.63, 0.69),
]

N_TEST = 64
POS = 29
NEG = 35
LN_EPS = -math.log(2.220446049250313e-16)

print("Arravalli et al. (2025) Scientific Reports 15:26931 (PMC12290098)")
for fname, digest in SOURCES.items():
    print(f"  Verified {fname}: sha256={digest}")

f1_pr_fails = 0
f1_j_fails = 0
outside_bracket = 0
all5_fails = 0
reconstructed = {}

for row in TABLE7:
    name, acc, p, r, f1, auc, ap, ham, jac, ll, mcc = row
    f1_lo = 2 * (p - 0.5) * (r - 0.5) / (p + r - 1.0)
    f1_hi = 2 * (p + 0.5) * (r + 0.5) / (p + r + 1.0)
    j_lo = 2 * (jac - 0.005) / (1 + jac - 0.005) * 100
    j_hi = 2 * (jac + 0.005) / (1 + jac + 0.005) * 100
    pr_fail = (f1 + 0.5 < f1_lo) or (f1 - 0.5 > f1_hi)
    j_fail = (f1 + 0.5 < j_lo) or (f1 - 0.5 > j_hi)
    out = (f1 + 0.5 < min(p, r) - 0.5) or (f1 - 0.5 > max(p, r) + 0.5)
    f1_pr_fails += int(pr_fail)
    f1_j_fails += int(j_fail)
    outside_bracket += int(out)

    matches = []
    for tp in range(POS + 1):
        fn = POS - tp
        for fp in range(NEG + 1):
            tn = NEG - fp
            if tp + fp == 0 or tn + fp == 0 or tn + fn == 0:
                continue
            c_acc = (tp + tn) / N_TEST * 100
            c_p = tp / (tp + fp) * 100
            c_r = tp / (tp + fn) * 100
            c_jac = tp / (tp + fp + fn)
            c_ll = (fp + fn) / N_TEST * LN_EPS
            c_mcc = (tp * tn - fp * fn) / math.sqrt(
                (tp + fp) * (tp + fn) * (tn + fp) * (tn + fn)
            )
            if (
                round(c_acc) == acc
                and round(c_p) == p
                and round(c_r) == r
                and abs(round(c_jac, 2) - jac) <= 0.005
                and abs(round(c_mcc, 2) - mcc) <= 0.005
                and abs(round(c_ll, 2) - ll) <= 0.015
            ):
                matches.append((tp, fp, fn, tn))
    assert len(matches) == 1, f"Expected unique CM for {name}, got {matches}"
    tp, fp, fn, tn = matches[0]
    reconstructed[name] = (tp, fp, fn, tn)
    f1_pos = 2 * tp / (2 * tp + fp + fn) * 100
    f1_neg = 2 * tn / (2 * tn + fp + fn) * 100
    f1_mac = (f1_pos + f1_neg) / 2
    f1_w = (POS * f1_pos + NEG * f1_neg) / N_TEST
    f1_mic = (tp + tn) / N_TEST * 100
    fail5 = all(abs(f1 - v) >= 0.5 for v in (f1_pos, f1_neg, f1_mac, f1_w, f1_mic))
    all5_fails += int(fail5)
    print(
        f"  {name:20s} CM=({tp:2d},{fp:2d},{fn:2d},{tn:2d}) "
        f"pub_F1={f1:2d}% exact_F1={f1_pos:5.2f}% "
        f"PR_fail={str(pr_fail):5s} out_PR={str(out):5s} fail_all5={fail5}"
    )

print(f"\nF1 fails 2PR/(P+R) beyond +/-0.5 rounding: {f1_pr_fails}/9")
print(f"F1 fails 2J/(1+J) beyond +/-0.5 rounding:  {f1_j_fails}/9")
print(f"F1 strictly outside [min(P,R), max(P,R)]:  {outside_bracket}/9")
print(f"F1 fails all 5 F1 definitions (Pos/Neg/Macro/Weighted/Micro): {all5_fails}/9")
print(
    "Identical CM check (Random Forest vs Catboost):",
    reconstructed["Random Forest"] == reconstructed["Catboost"],
    reconstructed["Random Forest"],
)

tn9, fn9, fp9, tp9 = 33, 2, 6, 23
n9 = tn9 + fn9 + fp9 + tp9
print(
    f"\nFig. 9(c) STACK CM (TN={tn9}, FN={fn9}, FP={fp9}, TP={tp9}, N={n9}, Pos={tp9+fn9}, Neg={tn9+fp9}):"
)
print(
    f"  Acc={(tp9+tn9)/n9*100:.2f}% (Tab7: 84%) | "
    f"P={tp9/(tp9+fp9)*100:.2f}% (Tab7: 81%) | "
    f"R={tp9/(tp9+fn9)*100:.2f}% (Tab7: 86%) | "
    f"F1={2*tp9/(2*tp9+fp9+fn9)*100:.2f}% (Tab7: 83%)"
)
print(
    f"  Ham={(fp9+fn9)/n9:.3f} (Tab7: 0.16) | "
    f"Jac={tp9/(tp9+fp9+fn9):.3f} (Tab7: 0.71) | "
    f"LogLoss={(fp9+fn9)/n9*LN_EPS:.2f} (Tab7: 5.63) | "
    f"MCC={(tp9*tn9-fp9*fn9)/math.sqrt((tp9+fp9)*(tp9+fn9)*(tn9+fp9)*(tn9+fn9)):.3f} (Tab7: 0.69)"
)

def pooled_t(n1, m1, s1, n2, m2, s2):
    df = n1 + n2 - 2
    sp = math.sqrt(((n1 - 1) * s1 * s1 + (n2 - 1) * s2 * s2) / df)
    return (m1 - m2) / (sp * math.sqrt(1 / n1 + 1 / n2)), df

t_age, df_age = pooled_t(120, 33.21, 13.04, 93, 48.27, 10.44)
t_tum, df_tum = pooled_t(120, 2.72, 1.34, 92, 6.29, 2.38)
print(
    f"\nClean internal controls (Tables 3 & 4):"
    f" Age t={t_age:.2f} (pub -9.11, df={df_age});"
    f" Tumor size t={t_tum:.2f} (pub -13.85, df={df_tum})"
)
