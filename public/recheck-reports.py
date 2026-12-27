import hashlib
import io
import xml.etree.ElementTree as ET
from urllib.request import urlopen

import numpy as np
from openpyxl import load_workbook


def source(path, digest):
    url = "https://pmc-oa-opendata.s3.amazonaws.com/" + path
    data = urlopen(url, timeout=60).read()
    if hashlib.sha256(data).hexdigest() != digest:
        raise ValueError(f"Source changed: {url}")
    print(url, digest)
    if path.endswith(".xml"):
        return ET.fromstring(data)
    return load_workbook(io.BytesIO(data), data_only=True)


def report(name, actual, expected, tolerance, floor=None):
    if actual.shape != expected.shape or not np.isfinite(actual).all():
        raise ValueError(name)
    hits = abs(actual - expected) <= tolerance
    control = abs(actual - np.roll(expected, 1, axis=0)) <= tolerance
    print(name, int(hits.sum()), "/", hits.size, "rotated one row", int(control.sum()))
    if not hits.all() or (
        control.any() and (floor is None or not np.all(actual[control] == floor))
    ):
        raise ValueError(name)


def wood():
    sheet = source(
        "PMC11718251.1/41467_2024_55782_MOESM3_ESM.xlsx",
        "71508eb01d32d5dd943f83c8938ccbef78bc94917753e47176106b287dbfd57f",
    )["Fig.6"]
    z = np.random.RandomState(834).normal(size=40)
    for col, offset, center, spread in [
        ("B", 20, 19, 5),
        ("G", 0, 402, 30),
        ("H", 0, 289, 60),
        ("I", 0, 67, 13),
    ]:
        actual = np.array([sheet[f"{col}{i}"].value for i in range(3, 23)])
        report(col, actual, center + spread * z[offset : offset + 20], 5.01e-9)


def flies():
    sheet = source(
        "PMC11116528.1/41467_2024_48851_MOESM9_ESM.xlsx",
        "2dc585ac3da4982914cbbbf6a20d8dc1282bc33abd82afeef11432e54f059e1f",
    )["Fig 4b"]
    for col in "BCDEFGHI":
        y = np.array(
            [c.value for c in sheet[col][7:] if isinstance(c.value, (float, int))]
        )
        print(col, "count", len(y), "distinct", len(set(y)))
        if col == "B":
            report("B18:B29 vs B30:B41", y[10:22], y[22:34], 0)
            print("medians", np.median(y), np.median(np.delete(y, np.s_[22:34])))


def physiotherapy():
    sheet = source(
        "PMC11416960.1/Table_1.XLSX",
        "0b08ccc7be8905764cc0283ca80468dae2257b2c727e74b19e7c7dab646dd0d1",
    ).active
    actual = np.array(
        list(sheet.iter_rows(min_row=2, max_row=385, max_col=7, values_only=True))
    )
    z = np.random.RandomState(0).normal(size=(7, 384)).T
    predicted = [72.5, 27.8, 3.2, 4.5, 3.8, 5.4, 4.1] + z * [
        6.3,
        4.2,
        1.1,
        2.3,
        1.2,
        3.2,
        1,
    ]
    print("ages below 65 before clipping", sum(predicted[:, 0] < 65))
    predicted[:, 0] = np.maximum(65, predicted[:, 0])
    report("A2:G385", actual, predicted, 1e-12, floor=65)
    root = source(
        "PMC11416960.1/PMC11416960.1.xml",
        "0779e70aeb8e6d5438c280a8efeebdead3277807cfefdcba6a03527b1072afc3",
    )
    table = next(t for t in root.iter("table-wrap") if t.findtext("label") == "Table 2")
    for row in table.iter("tr"):
        print(["".join(td.itertext()) for td in row.iter("td")])
    for n, p in [(284, 739), (58, 220), (65, 248)]:
        print(
            n,
            p / 10,
            "denominators",
            [d for d in range(1, 1001) if abs(2000 * n - 2 * p * d) <= d],
        )
    print("Other", 100 * 284 / 384, "Monthly", 100 * 65 / 264)


def music():
    root = source(
        "PMC11188925.1/PMC11188925.1.xml",
        "5896bd1a96fa9aaefa4e335ab0336c4501f7af2f5d95a24f6e2c2f63196b8b37",
    )
    table = next(root.iter("table-wrap"))
    for row in table.iter("tr"):
        text = " ".join(row.itertext())
        if "20 (4.44%)" in text or "93.5%" in text:
            print(text, 100 * 20 / 45, 100 * 45 / 48)
    correlations = []
    shifted = []
    for file, first, last, digest in [
        (1, 3, 8, "5a422c1fd0ac39c313f630c7bf3d3d3a64709dcd54a4cc5aa65d2d7525f48c41"),
        (3, 25, 34, "0f057ad6594e2302e66d2f6d5f1d21cdf6662adb549de11742d6c5644a3ee248"),
    ]:
        sheet = source(f"PMC11188925.1/Data_Sheet_{file}.XLSX", digest)["Sheet1"]
        for lo, hi in [(2, 46), (47, 94)]:
            scores = np.array(
                list(
                    sheet.iter_rows(
                        min_row=lo,
                        max_row=hi,
                        min_col=first,
                        max_col=last,
                        values_only=True,
                    )
                ),
                float,
            )
            z = np.random.RandomState(0).normal(size=len(scores))
            for y in scores.T:
                correlations.append(float(np.corrcoef(y, z)[0, 1]))
                shifted.append(float(np.corrcoef(y, np.roll(z, 1))[0, 1]))
            if file == 1:
                print(
                    "Totals matching sum",
                    sum(scores[:, :5].sum(axis=1) == scores[:, 5]),
                    len(scores),
                )
    print(sorted(correlations), max(map(abs, shifted)))


def engineering():
    grades = source(
        "PMC13385652.1/41598_2026_56297_MOESM3_ESM.xlsx",
        "97b1ef7a1a579ae79bf499cd7cb69f6010769536fd6f3e0d5d923787fd76867a",
    )["Sheet1"]
    survey = source(
        "PMC13385652.1/41598_2026_56297_MOESM2_ESM.xlsx",
        "cfca5bccfe5599b52c23236117d338c9cae2e7e0bb310e90bffce65dd06d5da7",
    )["Sheet1"]
    actual = np.array([c.value for c in grades["E"][1:]], float)
    answers = np.array(
        list(survey.iter_rows(min_row=2, max_col=14, min_col=2, values_only=True)),
        float,
    )
    article = source(
        "PMC13385652.1/PMC13385652.1.xml",
        "d26bc1db97df75e4308011e8789a17c34df0a75af45d95bc7b126fd80f361670",
    )
    print("Table 3", " ".join(list(article.iter("table-wrap"))[2].itertext()))
    print("Item means", answers.mean(axis=0))
    print("Group means", [part.mean() for part in np.split(answers, [4, 8], axis=1)])
    for seed in range(40, 45):
        stream = np.random.RandomState(seed)
        stream.random_sample(1538)
        gpa = np.clip(np.round(3.2 + 0.4 * stream.standard_normal(1538), 2), 2, 4)
        u = np.random.RandomState(seed).random_sample(4056).reshape(312, 13, order="F")
        ratings = np.digitize(u, [0.05, 0.15, 0.4, 0.75]) + 1
        print(
            seed,
            "grades",
            int((actual == gpa).sum()),
            "answers",
            int((answers == ratings).sum()),
        )
        if seed == 42 and (
            not np.array_equal(actual, gpa) or not np.array_equal(answers, ratings)
        ):
            raise ValueError("engineering")


if __name__ == "__main__":
    wood()
    flies()
    physiotherapy()
    music()
    engineering()
