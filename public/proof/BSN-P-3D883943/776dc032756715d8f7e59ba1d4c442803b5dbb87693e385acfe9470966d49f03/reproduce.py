import hashlib
import math
import os
import random
import re
import sys
import urllib.request
import xml.etree.ElementTree as ET
import zipfile

EXPECTED_SHA256 = "caaa7f2cc3ce57e69101af96b6cd2e917432cacf01c4bc3a046a75516d703984"
FIGSHARE_URL = "https://ndownloader.figshare.com/files/55457390"
FORMULA_ROWS = (23, 25, 77, 133, 143, 157, 181, 186, 189, 221)
EXPECTED_G_CACHED = {
    23: 5, 25: 3, 77: 4, 133: 1, 143: 1,
    157: 4, 181: 2, 186: 4, 189: 1, 221: 4,
}


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def parse_sheet(xlsx_path):
    with zipfile.ZipFile(xlsx_path) as zf:
        root = ET.fromstring(zf.read("xl/worksheets/sheet1.xml"))
    ns = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
    all_formulas = []
    rand_formulas = []
    grid = {}
    for cell in root.findall(".//m:c", ns):
        ref = cell.attrib.get("r", "")
        m = re.match(r"([A-Z]+)(\d+)$", ref)
        if not m:
            continue
        col, row = m.group(1), int(m.group(2))
        f_el = cell.find("m:f", ns)
        v_el = cell.find("m:v", ns)
        v_txt = v_el.text.strip() if v_el is not None and v_el.text else ""
        if f_el is not None:
            f_txt = (f_el.text or "").strip()
            all_formulas.append((ref, col, row, f_txt, v_txt))
            if "RANDBETWEEN" in f_txt.upper():
                rand_formulas.append((ref, col, row, f_txt, v_txt))
        if v_txt:
            try:
                grid.setdefault(row, {})[col] = float(v_txt)
            except ValueError:
                pass
    return all_formulas, rand_formulas, grid


def mean_sd(vals):
    n = len(vals)
    mu = sum(vals) / n
    var = sum((x - mu) ** 2 for x in vals) / (n - 1)
    return mu, math.sqrt(var)


def solve_ols_t(X, y):
    n = len(y)
    p = len(X[0])
    xtx = [[sum(X[i][a] * X[i][b] for i in range(n)) for b in range(p)] for a in range(p)]
    xty = [sum(X[i][a] * y[i] for i in range(n)) for a in range(p)]
    aug = [xtx[a][:] + [1.0 if a == b else 0.0 for b in range(p)] + [xty[a]] for a in range(p)]
    for col in range(p):
        piv = max(range(col, p), key=lambda r: abs(aug[r][col]))
        aug[col], aug[piv] = aug[piv], aug[col]
        d = aug[col][col]
        aug[col] = [v / d for v in aug[col]]
        for r in range(p):
            if r != col:
                fac = aug[r][col]
                aug[r] = [aug[r][c] - fac * aug[col][c] for c in range(2 * p + 1)]
    beta = [aug[a][2 * p] for a in range(p)]
    inv = [[aug[a][p + b] for b in range(p)] for a in range(p)]
    rss = sum((y[i] - sum(X[i][a] * beta[a] for a in range(p))) ** 2 for i in range(n))
    df = n - p
    s2 = rss / df
    se_last = math.sqrt(s2 * inv[p - 1][p - 1])
    t_last = beta[p - 1] / se_last
    return beta[p - 1], se_last, t_last, df


def two_sided_t_p(t_val, df):
    t = abs(t_val)
    x = df / (df + t * t)
    a = df / 2.0
    b = 0.5
    steps = 400
    h = x / steps
    total = 0.0
    for k in range(steps + 1):
        u = k * h
        if u == 0.0 or u == 1.0:
            fx = 0.0
        else:
            fx = (u ** (a - 1.0)) * ((1.0 - u) ** (b - 1.0))
        w = 1.0 if k in (0, steps) else (4.0 if k % 2 == 1 else 2.0)
        total += w * fx
    log_beta = math.lgamma(a) + math.lgamma(b) - math.lgamma(a + b)
    return min(1.0, (h / 3.0) * total / math.exp(log_beta))


def run_m4(rows_data, e_override=None):
    n = len(rows_data)
    gs = [r["G"] for r in rows_data]
    es = [e_override[i] if e_override is not None else r["E"] for i, r in enumerate(rows_data)]
    gm = sum(gs) / n
    em = sum(es) / n
    X = []
    y = []
    for i, r in enumerate(rows_data):
        gc = gs[i] - gm
        ec = es[i] - em
        X.append([1.0, r["gender"], r["age"], r["tenure"], r["edu"], gc, ec, gc * ec])
        y.append(r["M"])
    b, se, t_val, df = solve_ols_t(X, y)
    return b, se, t_val, two_sided_t_p(t_val, df)


def main():
    if len(sys.argv) > 1:
        xlsx_path = sys.argv[1]
    else:
        default_local = "/Users/donncha/Library/CloudStorage/GoogleDrive-dnncha@gmail.com/My Drive/colab-storage/bunsen-forensics/dec31-neon-swarm/hostile-13-open-data-repos/data/c1_PMC12213701/Table 1_Achieving sustainable development in China: a moderated mediation model of guanxi HRM practices.xlsx"
        if os.path.exists(default_local):
            xlsx_path = default_local
        else:
            xlsx_path = "zhang_2025_figshare_55457390.xlsx"
            if not os.path.exists(xlsx_path):
                urllib.request.urlretrieve(FIGSHARE_URL, xlsx_path)

    digest = sha256_file(xlsx_path)
    assert digest == EXPECTED_SHA256, f"SHA-256 mismatch: {digest}"
    print(f"SHA-256 verified: {digest}")

    all_f, rand_f, grid = parse_sheet(xlsx_path)
    g_rand = [x for x in rand_f if x[1] == "G" and x[3] == "RANDBETWEEN(1,5)"]
    hp_rand = [
        x for x in rand_f
        if x[1] in ("H", "I", "J", "K", "L", "M", "N", "O", "P")
        and x[3] == f"INT(RANDBETWEEN(1,5)*0.4+G{x[2]}*0.6)"
    ]
    rows_found = tuple(sorted({x[2] for x in rand_f}))
    assert len(all_f) == 1315
    assert len(rand_f) == 100
    assert len(g_rand) == 10
    assert len(hp_rand) == 90
    assert rows_found == FORMULA_ROWS
    for _, _, r_idx, _, v_txt in g_rand:
        assert int(float(v_txt)) == EXPECTED_G_CACHED[r_idx]
    print(f"XML formulas verified: {len(all_f)} total, {len(rand_f)} RANDBETWEEN ({len(g_rand)} G + {len(hp_rand)} H-P) across 10 rows {rows_found}")

    data_rows = []
    for r_idx in range(2, 245):
        row = grid[r_idx]
        g_val = sum(row[c] for c in ("B", "C", "D", "E", "F")) / 5.0
        e_val = sum(row[c] for c in ("G", "H", "I", "J", "K", "L", "M", "N", "O", "P")) / 10.0
        m_val = sum(row[c] for c in ("U", "V", "W")) / 3.0
        t_val = sum(row[c] for c in ("X", "Y", "Z", "AA")) / 4.0
        v_val = sum(row[c] for c in ("AB", "AC", "AD", "AE", "AF", "AG", "AH", "AI", "AJ", "AK")) / 10.0
        data_rows.append({
            "excel_row": r_idx,
            "gender": row["Q"],
            "age": row["R"],
            "tenure": row["S"],
            "edu": row["T"],
            "G": g_val,
            "E": e_val,
            "M": m_val,
            "T": t_val,
            "V": v_val,
        })

    assert len(data_rows) == 243
    for key, pub_m, pub_sd in [("G", 2.752, 1.084), ("M", 4.037, 0.922), ("T", 2.151, 1.086), ("V", 3.850, 0.885)]:
        mu, sd = mean_sd([r[key] for r in data_rows])
        assert abs(round(mu, 3) - pub_m) < 1e-9 and abs(round(sd, 3) - pub_sd) < 1e-9
        print(f"Static scale {key}: M={mu:.3f} SD={sd:.3f} (exact Table 1 match)")

    e_mu, e_sd = mean_sd([r["E"] for r in data_rows])
    print(f"Volatile scale E (cached): M={e_mu:.3f} SD={e_sd:.3f} (Table 1 prints 3.884 / 0.754)")

    b_c, se_c, t_c, p_c = run_m4(data_rows)
    print(f"Cached N=243 Model 4 GxE: b={b_c:.4f}, SE={se_c:.4f}, t={t_c:.3f}, p={p_c:.4f}")

    clean_rows = [r for r in data_rows if r["excel_row"] not in FORMULA_ROWS]
    b_cl, se_cl, t_cl, p_cl = run_m4(clean_rows)
    print(f"Clean N=233 Model 4 GxE (excluding 10 formula rows): b={b_cl:.4f}, SE={se_cl:.4f}, t={t_cl:.3f}, p={p_cl:.4f}")

    rng = random.Random(20270101)
    f_positions = [r - 2 for r in FORMULA_ROWS]
    base_e = [r["E"] for r in data_rows]
    n_draws = 500
    ns_count = 0
    for _ in range(n_draws):
        e_sim = base_e[:]
        for idx in f_positions:
            g1 = rng.randint(1, 5)
            rest = [int(rng.randint(1, 5) * 0.4 + g1 * 0.6) for _ in range(9)]
            e_sim[idx] = (g1 + sum(rest)) / 10.0
        _, _, _, p_sim = run_m4(data_rows, e_sim)
        if p_sim >= 0.05:
            ns_count += 1
    print(f"F9 recalculation check ({n_draws} draws): {ns_count}/{n_draws} ({100.0 * ns_count / n_draws:.1f}%) lose significance (p >= 0.05)")


if __name__ == "__main__":
    main()
