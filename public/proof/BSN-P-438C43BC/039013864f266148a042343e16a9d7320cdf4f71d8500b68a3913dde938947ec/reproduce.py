def hmean(p, r):
    return 2.0 * p * r / (p + r)
t8 = [
    ('Fold 1', 96.7, 98.7, 97.5, 96.6, 97.4, 99.1),
    ('Fold 2', 95.1, 97.1, 98.1, 97.2, 95.4, 99.5),
    ('Fold 3', 97.2, 99.2, 97.2, 93.2, 97.1, 98.8),
    ('Fold 4', 96.6, 99.6, 96.2, 94.4, 96.2, 98.6),
    ('Fold 5', 91.2, 92.2, 99.2, 95.1, 98.3, 99.6),
    ('Average', 95.36, 97.36, 97.64, 95.3, 96.88, 99.12),
]
acc_bad = sum(1 for _, se, sp, _, _, _, a in t8 if a < min(se, sp) or a > max(se, sp))
f1_bad8 = sum(1 for _, _, _, p, r, f1, _ in t8 if f1 > hmean(p, r))
print(f'Table 8: {acc_bad}/6 Acc outside [Se, Sp], {f1_bad8}/6 F1 > H(P,R), Fold5 gap={99.6-92.2:+.2f} pp')
cls = [
    ('T9 COVID-19', 94.27, 96.17, 97.51), ('T9 Normal', 96.25, 95.15, 95.35),
    ('T9 PneuViral', 87.85, 86.85, 87.85), ('T9 PneuBact', 86.15, 84.27, 87.95),
    ('T10 COVID-19', 95.37, 97.47, 98.62), ('T10 Normal', 97.25, 96.15, 96.45),
    ('T10 Pneumonia', 88.85, 87.85, 88.95), ('T11 COVID-19', 99.27, 98.17, 98.51),
    ('T11 Normal', 98.25, 97.15, 97.35),
]
j_bad = sum(1 for _, p, r, f1 in cls if f1 > hmean(p, r))
gt_max = sum(1 for _, p, r, f1 in cls if f1 > max(p, r))
print(f'Tables 9-11: {j_bad}/9 F1 > H(P,R), {gt_max}/9 F1 > max(P,R)')
for nm, p, r, f1 in cls:
    h = hmean(p, r)
    if f1 > h:
        print(f'  FAIL {nm:13s} F1={f1:.2f} > H={h:.3f} (diff={f1-h:+.3f}, >max={f1>max(p,r)})')
print('Normal P steps:', [round(b - a, 2) for a, b in [(96.25, 97.25), (97.25, 98.25)]])
print('Normal R steps:', [round(b - a, 2) for a, b in [(95.15, 96.15), (96.15, 97.15)]])
cm2_n = [283, 274, 264, 271, 295]
print(f'Fig9 2-class sum={sum(cm2_n)} vs Table4=1300; Fig9(e) Fold5=(148+147)/295=100.0% vs T8 Se=91.2%')
w = [37, 18, 19, 9, 21, 10, 21, 10, 13, 6, 15, 7, 17, 8, 15, 7, 15, 7]
jumps = sum(1 for i in range(1, len(w) - 1, 2) if w[i + 1] > w[i])
print(f'Table 5: {jumps}/8 MaxPool->Conv2D spatial jumps; 256*7*7={256*7*7} vs Flatten=4072')
