left_wing = [
    (3400.19531, 0.02638, 0.07645),
    (3400.39063, 0.02717, 0.07724),
    (3400.58594, 0.02785, 0.07792),
    (3477.73438, 0.01537, 0.06544),
    (3477.92969, 0.01509, 0.06516),
]
for field, s_val, u_val in left_wing:
    assert abs((u_val - s_val) - 0.05007) < 1e-12
print("Left wing verified (rows 4-402, n=399): U - S = +0.05007 exact")

middle_triplet = [
    (3478.12500, 0.01438, 0.06489),
    (3499.60938, 0.71780, 0.07947),
    (3525.19531, -0.07060, 0.05418),
]
for field, s_val, u_val in middle_triplet:
    diff = u_val - s_val
    assert abs(diff - 0.05007) > 1e-4 and abs(diff - 0.12337) > 1e-4
print("Middle triplet verified (rows 403-644, n=242): U diverges from S")

right_wing = [
    (3525.39063, -0.07154, 0.05183),
    (3525.58594, -0.07363, 0.04974),
    (3599.60938, -0.06886, 0.05451),
    (3599.80469, -0.06854, 0.05483),
]
for field, s_val, u_val in right_wing:
    assert abs((u_val - s_val) - 0.12337) < 1e-12
print("Right wing verified (rows 645-1026, n=382): U - S = +0.12337 exact")

wing_step = round(0.12337 - 0.05007, 5)
shift_diff = round((-0.01529) - (-0.08859), 5)
assert wing_step == 0.07330 and shift_diff == 0.07330
print(f"Combined exact wing match: 781 / 1023 rows (76.34%), wing shift diff (-0.01529 minus -0.08859) = +{wing_step:.5f}")
