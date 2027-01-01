import math, statistics
pbs_3d = [48.035898, 52.744796, 44.550673, 29.949843, 44.307935, 50.211109, 33.805862, 27.822303, 43.413975, 36.42573]
ang_3d = [58.035898, 47.744796, 27.550673, 28.949843, 51.307935, 47.211109, 42.805862, 20.822303, 45.413975, 37.42573]
diffs = [b - a for a, b in zip(pbs_3d, ang_3d)]
assert all(abs(d - round(d)) < 1e-9 for d in diffs)
print('Fig 3D 10/10 exact integer shifts:', [int(round(d)) for d in diffs])
assert abs(9.49152542 - 10.0 * (5.949152542 - 5.0)) < 1e-8
assert abs((8.48083624 - 6.480836237) - 2.0) < 1e-7
assert abs((7.8484848 - 7.0) - 10.0 * (6.584848485 - 6.5)) < 1e-6
wt_ang = [9.49152542, 8.48083624, 7.9590551, 7.6422764, 7.8484848, 7.5633738, 8.0427842]
ko_ang = [7.46938776, 6.6, 6.8220339, 7.6635514, 7.6444444, 6.5474235, 6.2217467]
wt_clean = [wt_ang[2], wt_ang[3], wt_ang[5], wt_ang[6]]
def t_stat(a, b):
    sp2 = ((len(a) - 1) * statistics.variance(a) + (len(b) - 1) * statistics.variance(b)) / (len(a) + len(b) - 2)
    return (statistics.mean(a) - statistics.mean(b)) / math.sqrt(sp2 * (1 / len(a) + 1 / len(b)))
print(f'Fig 3B WT Ang II mean: {statistics.mean(wt_ang):.2f} -> {statistics.mean(wt_clean):.2f}, t: {t_stat(wt_ang, ko_ang):.2f} -> {t_stat(wt_clean, ko_ang):.2f}')
assert abs((69.35331 - 62.35331) - 7.0) < 1e-9
print('Fig 6C IL11 OE vs KO exact shift: -7.00000 verified')
