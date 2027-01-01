import hashlib
import math
import os
import re
import sys
import xml.etree.ElementTree as ET

OFFICIAL_XML = "PMC6938518.xml"
EXPECTED_XML_SHA256 = "ef56c4493af79a68e542eaed94203a53443c2310f3def59fc219e5bbee163d5a"
OFFICIAL_PDF = "s41598-019-50977-5.pdf"
EXPECTED_PDF_SHA256 = "756c58f7fc7a9ff48ff5156be407a64a8cbb76eeab08d6f15a6d53b5aa30950a"

TRAITS = [
    "Chl a", "Chl b", "Chl ab", "Beta-cyanins", "Beta-xanthins", "Betalains",
    "Carotenoids", "Beta-carotene", "Vitamin C", "TPC", "TFC", "TAC (DPPH)", "TAC (ABTS+)",
]

GENOTYPES = ["WAV4", "WAV7", "WAV9", "WAS11", "WAS13", "WAS15"]

TABLE45_MEANS_FALLBACK = [
    [288.33, 135.26, 423.59, 276.34, 255.78, 532.12, 86.48, 62.56, 104.55, 40.26, 174.58, 23.78, 45.84],
    [302.56, 142.66, 445.22, 285.33, 246.87, 532.24, 92.87, 64.22, 106.64, 43.24, 175.64, 21.96, 48.23],
    [295.47, 138.55, 434.02, 287.56, 252.37, 539.93, 88.29, 61.87, 107.45, 46.72, 182.46, 24.65, 51.23],
    [267.85, 145.76, 413.61, 282.84, 268.47, 551.31, 68.52, 46.76, 44.62, 25.45, 176.46, 26.45, 49.67],
    [282.36, 152.42, 434.78, 278.49, 275.86, 554.35, 69.82, 48.28, 48.72, 24.98, 182.36, 27.56, 52.35],
    [284.58, 146.88, 431.46, 286.46, 274.96, 561.42, 71.25, 52.16, 46.98, 26.72, 178.34, 25.87, 47.87],
]

TABLE6_UPPER_FALLBACK = [
    [0.87, 0.96, 0.86, 0.88, 0.88, -0.82, -0.71, -0.017, 0.88, 0.87, 0.89, 0.95],
    [0.93, 0.72, 0.86, 0.85, -0.76, -0.64, -0.028, 0.74, 0.74, 0.88, 0.89],
    [0.72, 0.75, 0.84, -0.87, -0.76, -0.023, 0.77, 0.79, 0.77, 0.88],
    [0.89, 0.95, -0.86, -0.77, -0.112, 0.76, 0.786, 0.94, 0.89],
    [0.98, -0.88, -0.87, -0.132, 0.72, 0.73, 0.76, 0.96],
    [-0.92, -0.92, -0.125, 0.94, 0.77, 0.75, 0.98],
    [0.86, -0.232, 0.95, 0.89, 0.96, 0.95],
    [0.76, 0.82, 0.95, 0.87, 0.88],
    [0.75, 0.92, 0.89, 0.98],
    [0.88, 0.88, 0.97],
    [0.86, 0.96],
    [0.95],
]

SISTERS = [
    ("10.1038/s41598-020-60252-7", 13, [
        [0.75, 0.82, 0.76, 0.78, 0.77, -0.56, -0.48, -0.02, 0.75, 0.64, 0.58, 0.83],
        [0.86, 0.80, 0.75, 0.72, -0.72, -0.67, -0.04, 0.74, 0.65, 0.63, 0.67],
        [0.82, 0.74, 0.84, -0.77, -0.66, -0.04, 0.77, 0.46, 0.77, 0.83],
        [0.88, 0.89, -0.79, -0.69, -0.13, 0.73, 0.65, 0.71, 0.78],
        [0.87, -0.76, -0.72, -0.14, 0.71, 0.64, 0.70, 0.78],
        [-0.87, -0.73, -0.16, 0.72, 0.74, 0.71, 0.85],
        [0.88, -0.16, 0.84, 0.68, 0.78, 0.95],
        [-0.15, 0.69, 0.74, 0.67, 0.64],
        [0.68, 0.65, 0.69, 0.76],
        [0.78, 0.76, 0.96],
        [0.84, 0.89],
        [0.95],
    ]),
    ("10.1371/journal.pone.0222517", 13, [
        [0.93, 0.88, 0.73, 0.74, 0.72, -0.58, -0.48, -0.001, 0.48, 0.48, 0.65, 0.67],
        [0.89, 0.68, 0.68, 0.69, -0.57, -0.54, -0.011, 0.47, 0.55, 0.63, 0.61],
        [0.76, 0.76, 0.66, -0.66, -0.56, -0.007, 0.52, 0.54, 0.61, 0.68],
        [0.87, 0.88, -0.76, -0.58, -0.10, 0.58, 0.58, 0.71, 0.74],
        [0.92, -0.69, -0.59, -0.12, 0.62, 0.56, 0.64, 0.75],
        [-0.72, -0.63, -0.11, 0.64, 0.62, 0.75, 0.79],
        [0.88, -0.18, 0.58, 0.55, 0.73, 0.88],
        [-0.17, 0.39, 0.48, 0.64, 0.68],
        [0.05, 0.02, 0.06, 0.08],
        [0.77, 0.68, 0.98],
        [0.79, 0.86],
        [0.99],
    ]),
    ("10.1038/s41598-020-57687-3", 12, [
        [0.95, 0.87, 0.76, 0.78, 0.78, -0.56, -0.002, 0.47, 0.47, 0.68, 0.66],
        [0.88, 0.66, 0.65, 0.66, -0.58, -0.014, 0.49, 0.58, 0.68, 0.64],
        [0.78, 0.74, 0.68, -0.62, -0.005, 0.58, 0.55, 0.65, 0.63],
        [0.89, 0.85, -0.79, -0.106, 0.55, 0.56, 0.73, 0.75],
        [0.98, -0.65, -0.123, 0.68, 0.59, 0.69, 0.78],
        [-0.78, -0.141, 0.68, 0.68, 0.78, 0.73],
        [-0.183, 0.54, 0.55, 0.75, 0.85],
        [0.08, 0.08, 0.08, 0.009],
        [0.75, 0.66, 0.96],
        [0.75, 0.88],
        [0.94],
    ]),
    ("10.1038/s41598-019-52033-8", 9, [
        [0.95, 0.98, 0.34, 0.16, 0.85, -0.67, 0.85, 0.76],
        [0.79, 0.33, 0.18, 0.86, -0.48, 0.89, 0.75],
        [0.25, 0.14, 0.84, -0.44, 0.84, 0.83],
        [0.94, 0.55, 0.66, 0.82, 0.95],
        [0.52, 0.36, 0.86, 0.96],
        [0.72, 0.96, 0.94],
        [0.89, 0.95],
        [0.98],
    ]),
    ("10.1038/s41598-020-59848-w", 13, [
        [0.88, 0.78, 0.62, 0.61, 0.61, -0.53, -0.44, -0.001, 0.45, 0.44, 0.55, 0.63],
        [0.83, 0.60, 0.58, 0.59, -0.55, -0.49, -0.011, 0.44, 0.45, 0.53, 0.57],
        [0.64, 0.62, 0.63, -0.62, -0.48, -0.007, 0.47, 0.47, 0.57, 0.53],
        [0.85, 0.87, -0.71, -0.54, -0.10, 0.53, 0.55, 0.61, 0.68],
        [0.85, -0.66, -0.52, -0.12, 0.51, 0.54, 0.60, 0.68],
        [-0.67, -0.53, -0.11, 0.52, 0.54, 0.61, 0.75],
        [0.84, -0.18, 0.54, 0.48, 0.68, 0.85],
        [-0.17, 0.29, 0.44, 0.57, 0.54],
        [0.05, 0.02, 0.06, 0.08],
        [0.74, 0.66, 0.95],
        [0.74, 0.79],
        [0.98],
    ]),
]


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def build_sym(upper):
    n = len(upper) + 1
    m = [[1.0 if i == j else 0.0 for j in range(n)] for i in range(n)]
    for i, row in enumerate(upper):
        for k, val in enumerate(row):
            j = i + 1 + k
            m[i][j] = m[j][i] = val
    return m


def jacobi_eigenvalues(mat):
    n = len(mat)
    a = [row[:] for row in mat]
    for _ in range(200 * n * n):
        p, q, mx = 0, 1, 0.0
        for i in range(n):
            for j in range(i + 1, n):
                v = abs(a[i][j])
                if v > mx:
                    mx, p, q = v, i, j
        if mx < 1e-13:
            break
        diff = a[q][q] - a[p][p]
        if abs(diff) < 1e-15:
            theta = math.pi / 4.0
        else:
            theta = 0.5 * math.atan2(2.0 * a[p][q], diff)
        c, s = math.cos(theta), math.sin(theta)
        app, aqq, apq = a[p][p], a[q][q], a[p][q]
        a[p][p] = c * c * app - 2.0 * s * c * apq + s * s * aqq
        a[q][q] = s * s * app + 2.0 * s * c * apq + c * c * aqq
        a[p][q] = a[q][p] = 0.0
        for k in range(n):
            if k != p and k != q:
                akp, akq = a[k][p], a[k][q]
                a[k][p] = a[p][k] = c * akp - s * akq
                a[k][q] = a[q][k] = s * akp + c * akq
    return sorted(a[i][i] for i in range(n))


def pearson(xs, ys):
    mx = sum(xs) / len(xs)
    my = sum(ys) / len(ys)
    num = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
    dx = math.sqrt(sum((x - mx) ** 2 for x in xs))
    dy = math.sqrt(sum((y - my) ** 2 for y in ys))
    return num / (dx * dy)


def load_from_xml(path):
    root = ET.parse(path).getroot()
    tws = {}
    for tw in root.findall(".//table-wrap"):
        lbl = "".join(tw.find("label").itertext()).strip()
        tws[lbl] = tw

    def mean_val(cell):
        m = re.match(r"([\d.]+)\s*±", cell.replace("−", "-"))
        return float(m.group(1))

    t4 = {}
    for tr in tws["Table 4"].findall(".//tbody/tr"):
        cells = [" ".join("".join(td.itertext()).split()) for td in tr]
        if cells and cells[0] in GENOTYPES:
            t4[cells[0]] = [mean_val(c) for c in cells[1:8]]
    t5 = {}
    for tr in tws["Table 5"].findall(".//tbody/tr"):
        cells = [" ".join("".join(td.itertext()).split()) for td in tr]
        if cells and cells[0] in GENOTYPES:
            t5[cells[0]] = [mean_val(c) for c in cells[1:7]]
    means = [t4[g] + t5[g] for g in GENOTYPES]

    upper = []
    for i, tr in enumerate(tws["Table 6"].findall(".//tbody/tr")):
        cells = [" ".join("".join(td.itertext()).split()) for td in tr]
        upper.append([float(cells[j].replace("−", "-").replace("*", "").strip()) for j in range(i + 1, 13)])
    return means, upper


def worst_3x3(mat, names):
    n = len(mat)
    neg_count = 0
    best = (10.0, None)
    for i in range(n):
        for j in range(i + 1, n):
            for k in range(j + 1, n):
                a, b, c = mat[i][j], mat[i][k], mat[j][k]
                det = 1.0 + 2.0 * a * b * c - a * a - b * b - c * c
                if det < -1e-9:
                    neg_count += 1
                if det < best[0]:
                    best = (det, (names[i], names[j], names[k], a, b, c))
    return neg_count, best


def main():
    xml_path = sys.argv[1] if len(sys.argv) > 1 else OFFICIAL_XML
    if os.path.exists(xml_path):
        actual = sha256_file(xml_path)
        assert actual == EXPECTED_XML_SHA256, f"XML SHA-256 mismatch: {actual}"
        print(f"SHA-256 VERIFIED PMC6938518.xml: {actual}")
        means, upper = load_from_xml(xml_path)
    else:
        print("SHA-256 SKIPPED (file not local): PMC6938518.xml")
        means, upper = TABLE45_MEANS_FALLBACK, TABLE6_UPPER_FALLBACK

    if os.path.exists(OFFICIAL_PDF):
        pdf_hash = sha256_file(OFFICIAL_PDF)
        assert pdf_hash == EXPECTED_PDF_SHA256, f"PDF SHA-256 mismatch: {pdf_hash}"
        print(f"SHA-256 VERIFIED s41598-019-50977-5.pdf: {pdf_hash}")

    r_pub = build_sym(upper)
    eigs = jacobi_eigenvalues(r_pub)
    neg_eigs = [e for e in eigs if e < -1e-9]
    neg_3x3, (w_det, w_info) = worst_3x3(r_pub, TRAITS)

    print("\n1. Table 6 (13x13) Euclidean positive-semidefinite check:")
    print(f"  Minimum eigenvalue: {eigs[0]:.4f} ({len(neg_eigs)} negative eigenvalues: {[round(e, 4) for e in neg_eigs]})")
    print(f"  Negative 3x3 principal minors: {neg_3x3} / 286")
    print(
        f"  Worst 3x3 minor: ({w_info[0]}, {w_info[1]}, {w_info[2]}) "
        f"r = ({w_info[3]:+.2f}, {w_info[4]:+.2f}, {w_info[5]:+.2f}) -> det = {w_det:.4f}"
    )
    lo_bound = w_info[4] * w_info[5] - math.sqrt((1.0 - w_info[4] ** 2) * (1.0 - w_info[5] ** 2))
    print(f"  Triangle inequality requires r({w_info[0]}, {w_info[1]}) >= {lo_bound:+.4f} vs printed {w_info[3]:+.2f}")

    print("\n2. Recomputing all 78 pairwise Pearson correlations from Tables 4 and 5 (n = 6 genotypes):")
    cols = [[means[g][j] for g in range(6)] for j in range(13)]
    diffs = []
    strong_total = 0
    strong_flips = []
    for i in range(13):
        for j in range(i + 1, 13):
            rep = r_pub[i][j]
            act = pearson(cols[i], cols[j])
            diffs.append(abs(rep - act))
            if abs(rep) >= 0.50:
                strong_total += 1
                if rep * act < 0.0:
                    strong_flips.append((abs(rep - act), TRAITS[i], TRAITS[j], rep, act))
    strong_flips.sort(reverse=True)
    print(f"  Mean |delta r| = {sum(diffs)/len(diffs):.4f}, Max |delta r| = {max(diffs):.4f}")
    print(f"  Strong claims (|r| >= 0.50) flipping to opposite sign: {len(strong_flips)} / {strong_total}")
    for d, a, b, rep, act in strong_flips[:6]:
        print(f"    {a:14s} vs {b:12s}: Table 6 = {rep:+.3f}, Tables 4-5 actual = {act:+.3f} (diff = {d:.3f})")

    print("\n3. Clean internal sum controls in Table 4:")
    chl_exact = sum(1 for row in means if abs((row[0] + row[1]) - row[2]) < 1e-6)
    bet_exact = sum(1 for row in means if abs((row[3] + row[4]) - row[5]) < 1e-6)
    print(f"  Chl a + Chl b == Chl ab exact (0.00 diff): {chl_exact}/6 genotypes")
    print(f"  Beta-cyanins + Beta-xanthins == Betalains exact (0.00 diff): {bet_exact}/6 genotypes (WAV7 diff = -0.04)")

    print("\n4. Five sister papers by the same authors (independent non-PSD check):")
    for doi, dim, s_upper in SISTERS:
        sm = build_sym(s_upper)
        se = jacobi_eigenvalues(sm)
        sn = sum(1 for x in se if x < -1e-9)
        _, (sd, _) = worst_3x3(sm, [f"V{k+1}" for k in range(dim)])
        print(f"  {doi:30s} ({dim:2d}x{dim:2d}): min_eig = {se[0]:+.4f} ({sn} neg), worst 3x3 det = {sd:+.4f}")


if __name__ == "__main__":
    main()
