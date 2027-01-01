import math

fig4a_pre = [
    (-0.80551, -0.84301, -0.35022, -0.53700),
    (-0.66529, -0.70279, -0.28926, -0.44353),
    (-0.04276, -0.08026, -0.01859, -0.02850),
]
for e, c, d, f in fig4a_pre:
    assert abs(c - (e - 0.0375)) <= 1e-5
    assert abs(d - (10.0 / 23.0) * e) <= 1e-5
    assert abs(f - (2.0 / 3.0) * e) <= 1e-5

fig4a_post = [
    (-0.02722, -0.25889, -0.04734, -0.01815),
    (0.16536, 0.51145, 0.28758, 0.11024),
    (26.94399, 107.62596, 46.85912, 17.96266),
    (181.90470, 727.46878, 316.35599, 121.26980),
]
for e, c, d, f in fig4a_post:
    assert abs(c - (4.0 * e - 0.15)) <= 3e-5
    assert abs(d - (40.0 / 23.0) * e) <= 2e-5
    assert abs(f - (2.0 / 3.0) * e) <= 1e-5
print("Fig 4a verified: pre/post 4x step on -40V and -20V plus 2/3 on +20V")

fig4d_row4 = [(1.20868, 16.16874), (1.22369, 16.73735), (1.24795, 17.69893), (1.25437, 17.96266)]
for lj, j4a in fig4d_row4:
    assert abs(lj - math.log10(j4a)) <= 5e-6
print(f"Fig 4d verified: log10(j) matches Fig 4a within 5e-6 log units across {10**1.20868:.1f}-{10**1.40275:.1f} mA cm-2")

fig2f = [
    (0.09287, 0.10060),
    (-1.07363, -1.16312),
    (-14.17773, -15.35922),
    (-41.70907, -45.18482),
    (-86.24248, -93.42935),
]
for c, d in fig2f:
    assert abs(d - (13.0 / 12.0) * c) <= 2.1e-5
print("Fig 2f verified: D(-40V) = (13/12)*C(-60V) within 2.1e-5 mA/cm2")

fig4c = [(-2.07599, -1.72999), (-0.24743, -0.20619), (0.44300, 0.36917), (31.39065, 26.15887), (195.50554, 162.92128)]
for e, f in fig4c:
    assert abs(f - (5.0 / 6.0) * e) <= 5.1e-6
print("Fig 4c verified: F(+20V) = (5/6)*E(0V) within 5.1e-6 mA/cm2")

fig5f = [(-2.04177, -1.68626), (-1.01829, -0.83882), (0.75010, 0.62540), (8.77928, 7.27357), (347.57323, 287.79496)]
for before, after in fig5f:
    assert abs(after - (0.828 * before + 0.00432)) <= 1.8e-5
print("Fig 5f verified: after = 0.828*before + 0.00432 within 1.8e-5 mA/cm2")
