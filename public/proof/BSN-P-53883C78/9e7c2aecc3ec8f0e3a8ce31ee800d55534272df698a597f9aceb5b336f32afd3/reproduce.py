FLAGGED = [
    ('Tab1 Resnet50 I-T', 81.0, 81.6, 83.6, 78.4, 86.2),
    ('Tab1 Resnet101 V', 77.1, 78.0, 82.4, 76.5, 83.6),
    ('Tab1 InceptionV3 V', 78.5, 81.6, 79.1, 74.1, 85.5),
    ('Tab3 Clinicopath I-T', 70.9, 62.0, 69.1, 59.6, 71.2),
    ('Tab3 Combined I-T', 81.0, 81.6, 83.6, 78.4, 86.2),
    ('Tab4 DLR img T', 79.7, 84.5, 80.0, 73.1, 88.9),
    ('Tab4 Combined I-T', 80.0, 85.0, 86.7, 81.0, 89.7),
]
CONTROLS = [
    ('Tab1 Resnet50+C T', 87.5, 85.8, 90.1, 89.4, 86.7),
    ('Tab3 DLR img T', 76.7, 71.6, 80.2, 77.9, 74.3),
    ('Tab4 Combined T', 89.2, 91.4, 87.8, 82.8, 94.0),
]
FIG4 = [[60, 4, 4], [13, 6, 11], [2, 8, 10]]
def bayes_acc(se, sp, pv, nv):
    se, sp, pv, nv = se / 100, sp / 100, pv / 100, nv / 100
    p1 = (pv * (1 - sp)) / (se * (1 - pv) + pv * (1 - sp))
    p2 = ((1 - nv) * sp) / ((1 - se) * nv + (1 - nv) * sp)
    p = 0.5 * (p1 + p2)
    return 100 * (p * se + (1 - p) * sp)
for name, acc, se, sp, pv, nv in FLAGGED:
    lo, hi = min(se, sp), max(se, sp)
    assert acc < lo - 0.1 or acc > hi + 0.1
    print(f'FAIL {name:20s} ACC={acc:4.1f} outside [{lo:4.1f},{hi:4.1f}] Bayes={bayes_acc(se,sp,pv,nv):4.1f}%')
tp, fn, tn, fp = 17, 3, 26, 4
assert (round(100*tp/20,1), round(100*tn/30,1), round(100*tp/21,1), round(100*tn/29,1)) == (85.0, 86.7, 81.0, 89.7)
print(f'Tab4 n=50 lock: exact ACC={(tp+tn)/50*100:.1f}% vs pub 80.0% (-6.0pp)')
assert 72.1 < 76.1
print('Tab3 Axillary US: SENS 72.1% < 95% CI [76.1%, 84.8%] (-4.0pp)')
tot = sum(sum(r) for r in FIG4)
diag = sum(FIG4[i][i] for i in range(3))
bin_ok = FIG4[0][0] + sum(FIG4[i][j] for i in (1, 2) for j in (1, 2))
assert tot == 118 and diag == 76 and round(bin_ok / tot, 3) == 0.805
print(f'Fig4 3-class={diag}/{tot} ({diag/tot*100:.1f}%) vs claimed 80.5%; binary N0/N+={bin_ok}/{tot} ({bin_ok/tot*100:.1f}%)')
for name, acc, se, sp, pv, nv in CONTROLS:
    ba = bayes_acc(se, sp, pv, nv)
    assert abs(acc - ba) < 0.8
    print(f'CTRL {name:20s} ACC={acc:4.1f}% Bayes={ba:4.1f}% diff={abs(acc-ba):.2f}pp')
