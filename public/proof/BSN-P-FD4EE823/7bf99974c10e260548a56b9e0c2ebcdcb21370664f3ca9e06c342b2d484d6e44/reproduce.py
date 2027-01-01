import math
t3 = [
    ("HARIS [25]", 78.21, 83.00, 77.00, 83.01, 77.00),
    ("FTNN [77]", 79.54, 84.00, 79.00, 84.00, 79.00),
    ("CNN [32]", 80.41, 85.00, 80.00, 85.16, 80.00),
    ("VGG19 [78]", 82.46, 87.00, 81.00, 86.71, 81.00),
    ("MobileNet V1 [71]", 84.04, 89.00, 82.00, 88.21, 83.00),
    ("MobileNet V2 [80]", 86.41, 90.00, 84.00, 89.95, 84.00),
    ("MobileNet V2-LSTM", 88.24, 92.00, 85.34, 91.07, 86.00),
]
t4 = [
    ("LICU [81]", 81.0, 97.0, 91.2),
    ("SegNet [58]", 80.1, 95.4, 91.6),
    ("U-Net [60]", 67.2, 97.2, 90.1),
    ("Yuan (CDNN) [81]", 82.5, 96.8, 91.8),
    ("DT&RF [81]", 87.7, 99.0, 97.3),
    ("MobileNet V2-LSTM", 92.24, 95.1, 90.21),
]
t5 = [
    ("HARIS [25]", 8.854, 12.475, 3.621),
    ("FTNN [77]", 8.903, 12.522, 3.619),
    ("CNN [32]", 8.894, 12.498, 3.604),
    ("MobileNet V2-LSTM", 8.912, 12.546, 3.633),
]
def max_r7_balanced(acc_frac, k=7):
    q = 1.0 / k
    rem = acc_frac - q
    full_other = int(rem // q)
    frac = rem - full_other * q
    p = [q + (1.0 - acc_frac)] + [q] * full_other
    if len(p) < k:
        p.append(frac)
    while len(p) < k:
        p.append(0.0)
    return (acc_frac - q) / math.sqrt((1.0 - q) * (1.0 - sum(x * x for x in p)))
jsi_bad, acc_bad, mcc_bad, r7_bad = 0, 0, 0, 0
for name, se, sp, acc, jsi, mcc in t3:
    a_hi = (acc + 0.005) / 100.0
    cap = 100.0 * a_hi / (2.0 - a_hi)
    r7_cap = 100.0 * max_r7_balanced(a_hi, 7)
    jsi_bad += int(jsi > se + 0.01)
    acc_bad += int(acc < min(se, sp) - 0.01)
    mcc_bad += int(mcc > cap + 0.01)
    r7_bad += int(mcc > r7_cap + 0.01)
    print(f"T3 {name:18s} JSI-Se={jsi-se:+.2f}pp Acc-min={acc-min(se,sp):+.2f}pp MCC-bin={mcc-cap:+.2f}pp R7_max={r7_cap:.2f}% (gap={mcc-r7_cap:+.2f}pp)")
print(f"Table 3 failures: JSI>Se={jsi_bad}/7, Acc<min(Se,Sp)={acc_bad}/7, MCC>Acc/(2-Acc)={mcc_bad}/7, MCC>R7_max={r7_bad}/7")
print(f"Balanced 7-class MCC for MobileNet V2-LSTM: uniform-pred={(0.8534 - 1/7)/(1 - 1/7)*100:.2f}%, exact R7 upper bound={100.0*max_r7_balanced(0.85345, 7):.2f}% vs pub 86.00%")
ctrl_ok = sum(1 for nm, se, sp, a in t4[:-1] if min(se, sp) <= a <= max(se, sp))
print(f"Table 4 controls passing [Se,Sp]: {ctrl_ok}/5; proposed MobileNet V2-LSTM Acc-min={90.21-92.24:+.2f}pp")
for name, dc, wd, ed in t5:
    print(f"T5 {name:18s} DC+ED={dc+ed:.3f} vs WD={wd:.3f} (diff={wd-dc-ed:+.3f})")
