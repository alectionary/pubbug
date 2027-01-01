import math
fig6b_samples = [
    ('CCL2 WT', 13957.05882, 12871.91597, 13425.6874),
    ('CCL2 Irf5-/-', 12145.86555, 10556.94118, 11362.60337),
    ('CXCL2 Irf5-/-', 22705.53782, 22468.23529, 22598.08656),
    ('IL1RA CEBPb-/-', 14382.4958, 15660.98319, 15032.9395),
    ('CXCL10 CEBPb-/-', 7780.134454, 7940.588235, 7871.561345),
    ('CCL2 JunB-/-', 540.0372255, 712.9765413, 637.7068834),
]
ed9e_all = [
    ('WT', 11838.994, 11757.67, 11809.532),
    ('CEBPb-/-', 11193.18, 11657.67, 11436.625),
    ('RelB-/-', 7475.43, 7244.14, 7370.985),
    ('Irf5-/-', 10375.43, 10098.2, 10248.015),
    ('JunB-/-', 1166.006, 1437.895, 1313.1505),
]
for lbl, r1, r2, r3 in fig6b_samples:
    off = r3 - 0.5 * (r1 + r2)
    assert abs(off - 11.2) < 1e-5
    print(f'Fig 6b {lbl}: Rep3 - mid = {off:.6f}')
for lbl, r1, r2, r3 in ed9e_all:
    off = r3 - 0.5 * (r1 + r2)
    assert abs(off - 11.2) < 1e-9
    print(f'ED 9e {lbl}: Rep3 - mid = {off:.9f}')
ss3 = sum(sum((x - sum(g[1:]) / 3.0) ** 2 for x in g[1:]) for g in ed9e_all)
ss2 = sum(sum((x - sum(g[1:3]) / 2.0) ** 2 for x in g[1:3]) for g in ed9e_all)
se3 = math.sqrt(2.0 * (ss3 / 10.0) / 3.0)
se2 = math.sqrt(2.0 * (ss2 / 5.0) / 2.0)
print(f'ED 9e SE_diff: n=3 -> {se3:.3f}, n=2 -> {se2:.3f}, ratio={se2 / se3:.4f}x (sqrt(3)={math.sqrt(3):.4f})')
assert abs(se2 / se3 - math.sqrt(3.0)) < 0.01
qpcr_mids = [
    ('Fig6a Ccl2 1h Irf5-/-', 2.2971, 2.9677, 2.6324),
    ('Fig6a Tnf 2h Irf5-/-', 17.519, 18.393, 17.956),
    ('ED9c Il1a 1h JunB-/-', 1.6761, 1.8075, 1.7418),
]
for lbl, r1, r2, r3 in qpcr_mids:
    assert abs(r3 - 0.5 * (r1 + r2)) < 1e-4
    print(f'qPCR exact midpoint verified: {lbl} -> {r3}')
