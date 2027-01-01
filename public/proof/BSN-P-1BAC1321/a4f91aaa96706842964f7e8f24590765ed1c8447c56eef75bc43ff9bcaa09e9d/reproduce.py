import math
pairs = [
    ('Magohb WT_1', 24766.67773, 24206.67773, 560),
    ('Magohb WT_2', 60050.59766, 59490.59766, 560),
    ('S100a9 WT_1', 56430.45703, 55570.45703, 860),
    ('S100a9 WT_2', 40942.57422, 40082.57422, 860),
    ('Cask WT_1', 53365.73828, 52597.73828, 768),
]
for name, r1, r2, exp in pairs:
    d = r1 - r2
    assert abs(d - exp) < 1e-6 and exp % 2 == 0
    cv = 100.0 * abs(d) / math.sqrt(2.0) / ((r1 + r2) / 2.0)
    print(f'{name}: diff=+{d:.5f} (even), CV%={cv:.6f}')
assert abs((0.578829179 - 0.558829179) - 0.02) < 1e-12
sym_triplets = [
    ('Fig 2l S100a8 MT', 2.420046, 2.500046, 2.580046),
    ('Fig 2l S100a9 MT', 2.043363, 2.103363, 2.163363),
    ('Fig 3a S100a8 MT', 5.210773, 5.250773, 5.290773),
    ('Fig 1b WTMG T', 52.93, 54.56, 56.19),
]
for name, a, b, c in sym_triplets:
    err = abs(b - (a + c) / 2.0)
    assert err < 1e-9
    print(f'{name}: mid_err={err:.1e}, step=+/-{b - a:.6f}')
ctrl = (7.98, 8.16, 8.23)
assert abs(ctrl[1] - (ctrl[0] + ctrl[2]) / 2.0) > 0.05
print('Fig 1b WTBT control asymmetric:', ctrl)
