import math
def dl(ys, ses):
    vs = [s * s for s in ses]
    ws = [1.0 / v for v in vs]
    sw = sum(ws)
    mfe = sum(w * y for w, y in zip(ws, ys)) / sw
    q = sum(w * (y - mfe) ** 2 for w, y in zip(ws, ys))
    df = len(ys) - 1
    c = sw - sum(w * w for w in ws) / sw
    t2 = max(0.0, (q - df) / c)
    i2 = max(0.0, (q - df) / q) * 100.0 if q > 0 else 0.0
    wre = [1.0 / (v + t2) for v in vs]
    mu = sum(w * y for w, y in zip(wre, ys)) / sum(wre)
    var = 1.0 / sum(wre)
    se = math.sqrt(var)
    z = mu / se
    p = math.erfc(abs(z) / math.sqrt(2.0))
    return mu, se, var, mu - 1.959964 * se, mu + 1.959964 * se, z, p, q, i2
F2_Y = [4.270, 3.300, 7.950, 5.330, 1.530, 3.840]
F2_SE = [5.505, 0.732, 0.449, 0.442, 1.549, 0.379]
F2_K = [3.033, 4.867, 7.950, 8.117, 3.417, 9.950]
F3_Y = [0.420, 2.940, 0.640, 4.090]
F3_SE = [0.964, 0.705, 0.629, 0.426]
F3_K = [4.077, 5.012, 5.530, 8.513]
print('Fig2 replay: SMD=%.3f SE=%.3f Var=%.3f CI=[%.3f,%.3f] Z=%.3f Q=%.3f I2=%.3f%%' % (dl(F2_Y, F2_SE)[:6] + dl(F2_Y, F2_SE)[7:]))
print('Fig3 replay: SMD=%.3f SE=%.3f Var=%.3f CI=[%.3f,%.3f] Z=%.3f p=%.3f Q=%.3f I2=%.3f%%' % dl(F3_Y, F3_SE))
max_v = max(abs(1.0 / (k - 3.0) - s * s) for k, s in zip(F2_K + F3_K, F2_SE + F3_SE))
print(f'10/10 Var vs 1/(k_adj-3) max diff: {max_v:.4f}')
r2_smd = dl([0.21, 1.53], [(0.33 - 0.08) / 3.919928, (2.54 - 0.51) / 3.919928])
print('Fig2 true SMDs only (k=2): SMD=%.3f [%.3f, %.3f] p=%.4f' % (r2_smd[0], r2_smd[3], r2_smd[4], r2_smd[6]))
r3_fix = dl([0.420, 0.506, 0.640, 4.090], F3_SE)
print('Fig3 fix Iruthayarajah (Wu SEs): SMD=%.3f [%.3f, %.3f] Z=%.3f p=%.4f' % (r3_fix[0], r3_fix[3], r3_fix[4], r3_fix[5], r3_fix[6]))
r3_smd = dl([0.420, 0.506, 0.640], [(0.73 - 0.11) / 3.919928, (0.753 - 0.259) / 3.919928, (0.92 - 0.36) / 3.919928])
print('Fig3 true SMDs (Table 2 CIs): SMD=%.3f [%.3f, %.3f] I2=%.1f%%' % (r3_smd[0], r3_smd[3], r3_smd[4], r3_smd[8]))
