import hashlib
import math
import os
import re
import sys
import xml.etree.ElementTree as ET

OFFICIAL_XML = "PMC9101823.xml"
EXPECTED_XML_SHA256 = "43bf0473f72743f69b8be833206df607bade119d28083ec5b37e9b77835f8b2c"

N_TOTAL = 3176
N_AKI = 2397
N_NON_AKI = 779
PI = N_AKI / N_TOTAL

TABLE2_FALLBACK = [
    ("LR", 0.737, 0.796, 0.765, 0.858, 0.834, 0.878),
    ("KNN", 0.664, 0.798, 0.742, 0.840, 0.886, 0.857),
    ("SVM", 0.735, 0.797, 0.788, 0.874, 0.833, 0.926),
    ("Decision tree", 0.749, 0.834, 0.793, 0.870, 0.910, 0.882),
    ("Random forest", 0.779, 0.809, 0.794, 0.876, 0.935, 0.923),
    ("XGBoost", 0.817, 0.852, 0.832, 0.895, 0.943, 0.913),
    ("ANN", 0.755, 0.778, 0.783, 0.875, 0.824, 0.899),
    ("SOFA", 0.646, 0.755, 0.723, 0.781, 0.633, 0.712),
    ("SAPS II", 0.702, 0.774, 0.762, 0.814, 0.811, 0.845),
]

TABLE1_CONTROLS_FALLBACK = [
    ("Male", 1756, 55.3, 465, 59.7, 1291, 53.9),
    ("White", 2391, 75.3, 566, 72.7, 1825, 76.1),
    ("Black", 260, 8.2, 71, 9.1, 189, 7.9),
    ("Other ethnicity", 525, 16.5, 142, 18.2, 383, 16.0),
    ("Congestive heart failure", 1034, 32.6, 193, 24.8, 841, 35.1),
    ("Cardiac arrhythmias", 1256, 39.5, 222, 28.5, 1034, 43.1),
    ("Hypertension", 1422, 44.8, 317, 40.7, 1105, 46.1),
    ("Paralysis", 125, 3.9, 45, 5.8, 80, 3.3),
    ("Chronic pulmonary", 766, 24.1, 163, 20.9, 603, 25.2),
    ("Diabetes", 865, 27.2, 187, 24.0, 678, 28.3),
    ("Liver disease", 626, 19.7, 110, 14.1, 516, 21.5),
    ("Coagulopathy", 830, 26.1, 173, 22.2, 657, 27.4),
    ("Mechanical ventilation", 1840, 57.9, 262, 33.6, 1578, 65.8),
    ("Vasopressor", 1990, 62.7, 352, 45.2, 1638, 68.3),
]


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def load_table2_from_xml(path):
    root = ET.parse(path).getroot()
    t2 = root.findall(".//table-wrap")[1]
    rows = []
    for tr in t2.findall(".//tbody/tr"):
        cells = [" ".join("".join(td.itertext()).split()) for td in tr]
        if len(cells) == 7:
            rows.append((cells[0], *[float(x) for x in cells[1:]]))
    return rows


def load_table1_controls_from_xml(path):
    root = ET.parse(path).getroot()
    t1 = root.findall(".//table-wrap")[0]
    rows = []
    for tr in t1.findall(".//tbody/tr"):
        cells = [" ".join("".join(td.itertext()).split()) for td in tr]
        if len(cells) >= 4 and "(" in cells[1] and "%" in cells[1]:
            parsed = []
            for idx in (1, 2, 3):
                m = re.match(r"(\d+)\s*\(([\d.]+)%\)", cells[idx])
                if not m:
                    parsed = []
                    break
                parsed.extend([int(m.group(1)), float(m.group(2))])
            if parsed:
                rows.append((cells[0], *parsed))
    return rows


def main():
    xml_path = sys.argv[1] if len(sys.argv) > 1 else OFFICIAL_XML
    if os.path.exists(xml_path):
        actual = sha256_file(xml_path)
        assert actual == EXPECTED_XML_SHA256, f"XML SHA-256 mismatch: {actual}"
        print(f"SHA-256 VERIFIED PMC9101823.xml: {actual}")
        table2 = load_table2_from_xml(xml_path)
        table1_controls = load_table1_controls_from_xml(xml_path)
    else:
        print("SHA-256 SKIPPED (file not local): PMC9101823.xml")
        table2 = TABLE2_FALLBACK
        table1_controls = TABLE1_CONTROLS_FALLBACK

    assert len(table2) == 9
    print(f"\nCohort: N = {N_TOTAL} (AKI = {N_AKI} [{PI*100:.2f}%], Non-AKI = {N_NON_AKI} [{(1-PI)*100:.2f}%])")

    print("\n1. Unconditional ROC AUC lower bounds (threshold- and concavity-immune):")
    n_rect_fail = 0
    n_avg_fail = 0
    for name, auc, rec, acc, f1, se, sp in table2:
        se_sp = se * sp
        avg_ss = (se + sp) / 2.0
        rect_fail = (auc + 0.0005) < (se - 0.0005) * (sp - 0.0005)
        avg_fail = (auc + 0.0005) < ((se - 0.0005) + (sp - 0.0005)) / 2.0
        n_rect_fail += int(rect_fail)
        n_avg_fail += int(avg_fail)
        print(
            f"  {name:14s}: AUC={auc:.3f} | Se*Sp={se_sp:.4f} (gap={auc-se_sp:+.4f}, fail={rect_fail})"
            f" | (Se+Sp)/2={avg_ss:.4f} (gap={auc-avg_ss:+.4f}, fail={avg_fail})"
        )
    print(f"  Summary: {n_rect_fail}/9 fail unconditional AUC >= Se*Sp; {n_avg_fail}/9 fail AUC >= (Se+Sp)/2")

    print("\n2. Recall-as-PPV reconstruction across all 7 ML models at pi = 2397/3176:")
    for name, auc, ppv, acc, f1, se, sp in table2[:7]:
        tpr = (f1 * ppv) / (2.0 * ppv - f1)
        fpr = (PI * tpr * (1.0 - ppv)) / ((1.0 - PI) * ppv)
        tnr = 1.0 - fpr
        acc_imp = PI * tpr + (1.0 - PI) * tnr
        print(
            f"  {name:14s}: implied TPR={tpr:.4f} (pub Se={se:.3f}, d={tpr-se:+.4f})"
            f" | implied Acc={acc_imp:.4f} (pub={acc:.3f}, d={acc_imp-acc:+.4f})"
            f" | true Sp={tnr*100:5.1f}% vs pub Sp={sp*100:5.1f}% (gap={(sp-tnr)*100:+.1f} pp)"
        )

    sofa = [r for r in table2 if r[0] == "SOFA"][0]
    print(
        f"\n3. Fixed clinical score SOFA F1 bracket check: F1={sofa[4]:.3f} > max(Recall={sofa[2]:.3f}, Se={sofa[5]:.3f})"
        f" (gap={sofa[4] - max(sofa[2], sofa[5]):+.3f})"
    )

    print("\n4. Clean internal controls in Table 1 (exact integer percentages):")
    matched = 0
    total_cells = 0
    for name, kt, pt, kn, pn, ka, pa in table1_controls:
        for k, d, p in ((kt, N_TOTAL, pt), (kn, N_NON_AKI, pn), (ka, N_AKI, pa)):
            total_cells += 1
            if abs(round(k / d * 100.0, 1) - p) <= 0.1001:
                matched += 1
    print(f"  Table 1 categorical percentage controls matching exact ratios: {matched}/{total_cells} across {len(table1_controls)} rows")
    print(f"  Cohort subtraction check: 6138 - 2961 = {6138 - 2961} vs reported {N_TOTAL}")


if __name__ == "__main__":
    main()
